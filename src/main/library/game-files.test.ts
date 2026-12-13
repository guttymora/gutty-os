import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
    CueSheetError,
    hashGame,
    libraryTrackNames,
    parseCueFiles,
    readCueTracks,
    renameCueFiles,
    saveFileName,
    STATE_SUFFIXES,
    usesSavFiles,
} from './game-files';

const sha1 = (contents: string) =>
    createHash('sha1').update(contents).digest('hex');

const TWO_TRACKS = [
    'FILE "Vagrant Story (Track 01).bin" BINARY',
    '  TRACK 01 MODE2/2352',
    '    INDEX 01 00:00:00',
    'FILE Track02.bin BINARY',
    '  TRACK 02 AUDIO',
    '    INDEX 00 00:00:00',
    '    INDEX 01 00:02:00',
    '',
].join('\n');

describe('save and state names', () => {
    it('names mGBA saves <name>.sav and DuckStation cards <name>_1.mcd', () => {
        expect(saveFileName('gba', 'Golden Sun')).toBe('Golden Sun.sav');
        expect(saveFileName('ps1', 'Vagrant Story')).toBe(
            'Vagrant Story_1.mcd'
        );
    });

    it('only Game Boy platforms use .sav files and named states', () => {
        expect(usesSavFiles('gb')).toBe(true);
        expect(usesSavFiles('ps1')).toBe(false);
        expect(STATE_SUFFIXES.gbc).toContain('.ss9');
        expect(STATE_SUFFIXES.ps1).toEqual([]);
    });
});

describe('cue sheets', () => {
    it('lists quoted and unquoted track files in order', () => {
        expect(parseCueFiles(TWO_TRACKS)).toEqual([
            'Vagrant Story (Track 01).bin',
            'Track02.bin',
        ]);
    });

    it('reads Windows line endings', () => {
        expect(parseCueFiles('FILE "Game.bin" BINARY\r\n  TRACK 01')).toEqual([
            'Game.bin',
        ]);
    });

    it('rejects tracks outside the cue folder and empty sheets', () => {
        expect(() => parseCueFiles('FILE "../Game.bin" BINARY')).toThrow(
            CueSheetError
        );
        expect(() => parseCueFiles('FILE "discs/Game.bin" BINARY')).toThrow(
            CueSheetError
        );
        expect(() => parseCueFiles('REM nothing here')).toThrow(CueSheetError);
    });

    it('points FILE lines at new names and keeps the rest', () => {
        const renamed = renameCueFiles(TWO_TRACKS, [
            'Vagrant Story (Track 1).bin',
            'Vagrant Story (Track 2).bin',
        ]);

        expect(renamed).toBe(
            TWO_TRACKS.replace(
                '"Vagrant Story (Track 01).bin"',
                '"Vagrant Story (Track 1).bin"'
            ).replace('Track02.bin', '"Vagrant Story (Track 2).bin"')
        );
    });

    it('keeps Windows line endings when renaming', () => {
        expect(
            renameCueFiles('FILE "a.bin" BINARY\r\n  TRACK 01\r\n', ['b.bin'])
        ).toBe('FILE "b.bin" BINARY\r\n  TRACK 01\r\n');
    });

    it('refuses a name count that does not match the FILE lines', () => {
        expect(() => renameCueFiles(TWO_TRACKS, ['one.bin'])).toThrow(
            CueSheetError
        );
    });

    it('names one track after the game, several by track number', () => {
        expect(libraryTrackNames('Crash', ['crash.BIN'])).toEqual([
            'Crash.bin',
        ]);
        expect(libraryTrackNames('Crash', ['a.bin', 'b.bin'])).toEqual([
            'Crash (Track 1).bin',
            'Crash (Track 2).bin',
        ]);
    });
});

describe('reading games from disk', () => {
    let dir: string;

    beforeEach(async () => {
        dir = await mkdtemp(path.join(tmpdir(), 'gutty-os-test-'));
    });

    afterEach(async () => {
        await rm(dir, { recursive: true, force: true });
    });

    it('resolves cue tracks next to the cue sheet', async () => {
        const cue = path.join(dir, 'Game.cue');
        await writeFile(cue, TWO_TRACKS);

        expect(await readCueTracks(cue)).toEqual([
            path.join(dir, 'Vagrant Story (Track 01).bin'),
            path.join(dir, 'Track02.bin'),
        ]);
    });

    it('hashes a ROM, or the first track of a cue sheet', async () => {
        const rom = path.join(dir, 'Tetris.gb');
        const cue = path.join(dir, 'Game.cue');
        await writeFile(rom, 'tetris');
        await writeFile(cue, TWO_TRACKS);
        await writeFile(path.join(dir, 'Vagrant Story (Track 01).bin'), 'data');
        await writeFile(path.join(dir, 'Track02.bin'), 'audio');

        expect(await hashGame(rom)).toBe(sha1('tetris'));
        expect(await hashGame(cue)).toBe(sha1('data'));
    });
});
