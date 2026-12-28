import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

import type { Platform } from '@shared/game';

import { hashFile } from './hash-file';

/** mGBA battery saves */
const MGBA_SAVE_SUFFIX = '.sav';
/** mGBA save states, named <rom>.ss0 to <rom>.ss9 */
const MGBA_STATE_SUFFIXES = Array.from(
    { length: 10 },
    (_, slot) => `.ss${slot}`
);

/**
 * What follows the game's name in its save file. DuckStation names
 * per-game memory cards `<game file title>_<slot>.mcd`, and GuttyOS only
 * uses the first slot.
 */
const SAVE_SUFFIX: Record<Platform, string> = {
    gb: MGBA_SAVE_SUFFIX,
    gbc: MGBA_SAVE_SUFFIX,
    gba: MGBA_SAVE_SUFFIX,
    ps1: '_1.mcd',
};

/**
 * Save states named after the game. DuckStation names its states after the
 * disc serial, so they don't follow a renamed game.
 */
export const STATE_SUFFIXES: Record<Platform, readonly string[]> = {
    gb: MGBA_STATE_SUFFIXES,
    gbc: MGBA_STATE_SUFFIXES,
    gba: MGBA_STATE_SUFFIXES,
    ps1: [],
};

/**
 * Platforms whose saves are .sav files: they can be imported with the game,
 * and mGBA may leave one next to the ROM
 */
export const usesSavFiles = (platform: Platform) =>
    SAVE_SUFFIX[platform] === MGBA_SAVE_SUFFIX;

export const saveFileName = (platform: Platform, name: string) =>
    `${name}${SAVE_SUFFIX[platform]}`;

export const CUE_EXTENSION = '.cue';
/** Disc tracks a cue sheet points to; never a game on their own */
export const TRACK_EXTENSION = '.bin';

const isCue = (filePath: string) =>
    path.extname(filePath).toLowerCase() === CUE_EXTENSION;

/** `FILE "Track 01.bin" BINARY` or `FILE track.bin BINARY` */
const FILE_LINE = /^(\s*FILE\s+)("([^"]*)"|(\S+))(\s+\S+\s*)$/i;

export class CueSheetError extends Error {}

/**
 * The track files a cue sheet lists, in order. Only plain file names are
 * accepted: tracks must sit next to the cue sheet.
 */
export const parseCueFiles = (text: string): string[] => {
    const files: string[] = [];
    for (const line of text.split(/\r?\n/)) {
        const match = FILE_LINE.exec(line);
        if (!match) {
            continue;
        }
        const name = match[3] ?? match[4];
        if (!name || name !== path.basename(name) || name === '..') {
            throw new CueSheetError(`Unsupported track path: ${name}`);
        }
        files.push(name);
    }
    if (files.length === 0) {
        throw new CueSheetError('The cue sheet lists no files');
    }
    return files;
};

/** Points each FILE line to a new name, keeping everything else */
export const renameCueFiles = (text: string, newNames: string[]) => {
    let index = 0;
    const lines = text.split(/(\r?\n)/).map((line) => {
        const match = FILE_LINE.exec(line);
        if (!match) {
            return line;
        }
        const newName = newNames[index++];
        if (newName === undefined) {
            throw new CueSheetError('More FILE lines than new names');
        }
        return `${match[1]}"${newName}"${match[5]}`;
    });
    if (index !== newNames.length) {
        throw new CueSheetError('Fewer FILE lines than new names');
    }
    return lines.join('');
};

/** Absolute paths of the tracks a cue sheet lists */
export const readCueTracks = async (cuePath: string) =>
    parseCueFiles(await readFile(cuePath, 'utf8')).map((name) =>
        path.join(path.dirname(cuePath), name)
    );

/**
 * Lowercase names of the tracks that other cue sheets in the folder list.
 * Two discs copied in by hand can share one (e.g. the same silent track).
 */
const listOtherCuesTracks = async (cuePath: string) => {
    const dir = path.dirname(cuePath);
    const tracks = new Set<string>();
    for (const entry of await readdir(dir, { withFileTypes: true })) {
        const { name } = entry;
        if (
            !entry.isFile() ||
            !isCue(name) ||
            name === path.basename(cuePath)
        ) {
            continue;
        }
        try {
            const cue = await readFile(path.join(dir, name), 'utf8');
            parseCueFiles(cue).forEach((track) =>
                tracks.add(track.toLowerCase())
            );
        } catch (error) {
            // A broken cue sheet uses no tracks
            if (!(error instanceof CueSheetError)) {
                throw error;
            }
        }
    }
    return tracks;
};

/**
 * The files of a game in the library: its ROM, or its cue sheet and then its
 * tracks, except those another cue sheet uses. A cue sheet that is gone or can't be parsed counts on its own, so
 * a broken game can still be deleted.
 */
export const listGameFiles = async (romPath: string) => {
    if (!isCue(romPath)) {
        return [romPath];
    }
    try {
        const tracks = new Set(await readCueTracks(romPath));
        const usedByOthers = await listOtherCuesTracks(romPath);
        return [
            romPath,
            ...[...tracks].filter(
                (track) => !usedByOthers.has(path.basename(track).toLowerCase())
            ),
        ];
    } catch (error) {
        if (
            error instanceof CueSheetError ||
            (error as NodeJS.ErrnoException).code === 'ENOENT'
        ) {
            return [romPath];
        }
        throw error;
    }
};

/**
 * Track names in the library: `<name>.bin` for one track, and
 * `<name> (Track 1).bin`, `<name> (Track 2).bin`... for several.
 */
export const libraryTrackNames = (name: string, tracks: string[]) =>
    tracks.map((track, index) => {
        const extension = path.extname(track).toLowerCase();
        return tracks.length === 1
            ? `${name}${extension}`
            : `${name} (Track ${index + 1})${extension}`;
    });

/**
 * A game's id: the SHA-1 of its ROM, or of the first track of a cue sheet
 * (the data track), so renaming or editing the cue keeps the same id.
 */
export const hashGame = async (romPath: string) =>
    hashFile(isCue(romPath) ? (await readCueTracks(romPath))[0] : romPath);
