import { stat } from 'node:fs/promises';
import path from 'node:path';

import {
    type DeleteResult,
    type EditResult,
    MAX_RATING,
    parseTitle,
} from '@shared/edit';
import type { Game } from '@shared/game';
import type { ImportResult } from '@shared/import';

import { checkCoverFile, copyCover, coversOf, removeCovers } from './covers';
import { listGameFiles, saveFileName, STATE_SUFFIXES } from './game-files';
import { importGame } from './import-game';
import type { StagedEntry } from './import-staging';
import {
    type LibraryData,
    type LibraryRecord,
    loadLibrary,
    saveLibrary,
    toGame,
    toGames,
} from './library-file';
import type { LibraryFolders } from './library-folders';
import { hasChanges, type RescanReport, rescanLibrary } from './rescan-library';

const REPORT_LABELS: Record<keyof RescanReport, string> = {
    added: 'Added from the library folder',
    renamed: 'Renamed',
    missing: 'Missing (file not found)',
    restored: 'Back in the library',
    savesMoved: 'Saves moved into saves/',
    saveConflicts: 'Saves left in place (one already exists)',
    misplaced: 'In the wrong platform folder (ignored)',
    duplicates: 'Duplicate copies (ignored)',
};

/** Does an edit's file work, then returns the change to the record */
type PrepareEdit = (
    record: LibraryRecord
) => Promise<(record: LibraryRecord) => LibraryRecord>;

/** Moves a file to the system's Trash */
export type TrashFile = (filePath: string) => Promise<void>;

/** The ROM's file name without its extension; saves and covers use it */
const gameName = (record: LibraryRecord) =>
    path.basename(record.file, path.extname(record.file));

/** A file already gone (e.g. removed in Finder) needs no trashing */
const trashIfExists = async (filePath: string, trash: TrashFile) => {
    try {
        await stat(filePath);
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
            return;
        }
        throw error;
    }
    await trash(filePath);
};

const logReport = (report: RescanReport) => {
    for (const [key, files] of Object.entries(report)) {
        if (files.length > 0) {
            console.info(
                `Library rescan — ${REPORT_LABELS[key as keyof RescanReport]}: ${files.join(', ')}`
            );
        }
    }
};

/**
 * Holds the library in memory; the main process is the only writer of
 * library.json. Imports and deletions run one at a time.
 */
export class LibraryService {
    private importing = false;
    private deleting = false;
    /** Edits still running; a deletion waits for them */
    private readonly edits = new Set<Promise<EditResult>>();
    /** library.json writes, one at a time */
    private saving: Promise<unknown> = Promise.resolve();

    private constructor(
        private readonly folders: LibraryFolders,
        private library: LibraryData
    ) {}

    /** Loads library.json and brings it in line with the files on disk */
    static async open(folders: LibraryFolders) {
        const service = new LibraryService(
            folders,
            await loadLibrary(folders.root)
        );
        await service.rescan();
        return service;
    }

    /** Re-reads roms/ and saves library.json if anything changed */
    async rescan(): Promise<RescanReport> {
        const { library, report } = await rescanLibrary({
            folders: this.folders,
            library: this.library,
        });
        if (library !== this.library) {
            this.library = library;
            await this.save();
        }
        if (hasChanges(report)) {
            logReport(report);
        }
        return report;
    }

    get isImporting() {
        return this.importing;
    }

    get isDeleting() {
        return this.deleting;
    }

    getGames(): Game[] {
        return toGames(this.library);
    }

    /** Where a game's ROM and its saves are; undefined if it can't be played */
    getPlayFiles(id: string) {
        const record = this.library.games[id];
        if (!record || record.missing) {
            return undefined;
        }

        return {
            platform: record.platform,
            romPath: path.join(this.folders.root, ...record.file.split('/')),
            savesDir: this.folders.saves[record.platform],
            statesDir: this.folders.states[record.platform],
        };
    }

    /** Adds a finished session to the game's stats and saves library.json */
    async recordPlay(
        id: string,
        startedAt: Date,
        endedAt: Date
    ): Promise<Game | undefined> {
        const minutes = Math.round(
            Math.max(0, endedAt.getTime() - startedAt.getTime()) / 60_000
        );
        return this.updateRecord(id, (current) => ({
            ...current,
            lastPlayedAt: endedAt.toISOString(),
            playTimeMinutes: current.playTimeMinutes + minutes,
        }));
    }

    /** Sets a game's rating, 0 (not rated) to 5 stars */
    async setRating(id: string, rating: unknown): Promise<EditResult> {
        if (
            typeof rating !== 'number' ||
            !Number.isInteger(rating) ||
            rating < 0 ||
            rating > MAX_RATING
        ) {
            return { ok: false, reason: 'invalid-rating' };
        }
        return this.edit(id, async () => (record) => ({ ...record, rating }));
    }

    /**
     * Changes the name shown for a game; an empty one goes back to its file's
     * name. The files keep theirs, so saves, states and covers still match.
     */
    async setTitle(id: string, value: unknown): Promise<EditResult> {
        const title = parseTitle(value);
        if (title === undefined) {
            return { ok: false, reason: 'invalid-title' };
        }
        return this.edit(id, async () => (record) => ({
            ...record,
            title: title || gameName(record),
        }));
    }

    /** Copies an image in as the game's cover, replacing the one it had */
    async setCover(id: string, imagePath: string): Promise<EditResult> {
        const problem = await checkCoverFile(imagePath);
        if (problem) {
            return { ok: false, reason: problem };
        }
        return this.edit(id, async (record) => {
            const dir = this.folders.covers[record.platform];
            const file = await copyCover(imagePath, dir, gameName(record));
            const { mtime } = await stat(path.join(dir, file));
            const cover = {
                file: `covers/${record.platform}/${file}`,
                modifiedAt: mtime.toISOString(),
            };
            return (current) => ({ ...current, cover });
        });
    }

    /** Deletes the game's cover; its pixel art cover shows again */
    async removeCover(id: string): Promise<EditResult> {
        return this.edit(id, async (record) => {
            await removeCovers(
                this.folders.covers[record.platform],
                gameName(record)
            );
            return (current) => ({ ...current, cover: undefined });
        });
    }

    /**
     * Moves a game's ROM (or its .cue and tracks) to the Trash. Its save,
     * states, cover and stats stay for when the same game is added again,
     * unless `deleteData` is set: then they go too.
     *
     * The ROM or .cue goes first: if it can't be moved, nothing changed.
     */
    async deleteGame(
        id: string,
        deleteData: boolean,
        trash: TrashFile
    ): Promise<DeleteResult> {
        if (this.importing || this.deleting) {
            return { ok: false, reason: 'busy' };
        }
        const record = this.library.games[id];
        if (!record || record.missing) {
            return { ok: false, reason: 'game-not-found' };
        }

        this.deleting = true;
        try {
            // E.g. a cover still being copied, which would stay behind
            await Promise.allSettled(this.edits);
            const [rom, ...others] = await listGameFiles(
                path.join(this.folders.root, ...record.file.split('/'))
            );
            if (deleteData) {
                others.push(...(await this.listDataFiles(record)));
            }
            await trashIfExists(rom, trash);

            let incomplete = false;
            for (const file of others) {
                try {
                    await trashIfExists(file, trash);
                } catch (error) {
                    console.error(
                        `Could not move ${file} to the Trash:`,
                        error
                    );
                    incomplete = true;
                }
            }

            const games = { ...this.library.games };
            if (deleteData) {
                delete games[id];
            } else {
                games[id] = { ...games[id], missing: true };
            }
            this.library = { ...this.library, games };
            try {
                await this.save();
            } catch (error) {
                // The next rescan notices the ROM is gone
                console.error('Could not save the deletion:', error);
                incomplete = true;
            }
            return { ok: true, incomplete };
        } catch (error) {
            console.error(`Could not delete ${record.file}:`, error);
            return { ok: false, reason: 'failed' };
        } finally {
            this.deleting = false;
        }
    }

    /** A game's save, states and cover, whether or not they exist */
    private async listDataFiles(record: LibraryRecord) {
        const { platform } = record;
        const name = gameName(record);
        const coversDir = this.folders.covers[platform];
        return [
            path.join(
                this.folders.saves[platform],
                saveFileName(platform, name)
            ),
            ...STATE_SUFFIXES[platform].map((suffix) =>
                path.join(this.folders.states[platform], `${name}${suffix}`)
            ),
            ...(await coversOf(coversDir, name)).map((cover) =>
                path.join(coversDir, cover)
            ),
        ];
    }

    /** Where a game's cover image is, for the gutty-cover:// protocol */
    getCoverPath(id: string) {
        const record = this.library.games[id];
        return record?.cover && !record.missing
            ? path.join(this.folders.root, ...record.cover.file.split('/'))
            : undefined;
    }

    /**
     * Runs a change to one game, unless one is being added or deleted.
     * `prepare` does the file work, then returns the change to the record.
     */
    private async edit(id: string, prepare: PrepareEdit): Promise<EditResult> {
        if (this.importing || this.deleting) {
            return { ok: false, reason: 'busy' };
        }
        const record = this.library.games[id];
        if (!record || record.missing) {
            return { ok: false, reason: 'game-not-found' };
        }
        const editing = this.applyEdit(id, record, prepare);
        this.edits.add(editing);
        try {
            return await editing;
        } finally {
            this.edits.delete(editing);
        }
    }

    private async applyEdit(
        id: string,
        record: LibraryRecord,
        prepare: PrepareEdit
    ): Promise<EditResult> {
        try {
            const change = await prepare(record);
            const game = await this.updateRecord(id, change);
            return game
                ? { ok: true, game }
                : { ok: false, reason: 'game-not-found' };
        } catch (error) {
            console.error(`Could not edit ${record.file}:`, error);
            return { ok: false, reason: 'failed' };
        }
    }

    /**
     * Changes a game and saves library.json. The change applies to the latest
     * library, so changes that overlap don't undo each other. Undefined if
     * the game isn't in the library (e.g. deleted meanwhile).
     */
    private async updateRecord(
        id: string,
        change: (record: LibraryRecord) => LibraryRecord
    ): Promise<Game | undefined> {
        const current = this.library.games[id];
        if (!current) {
            return undefined;
        }
        const updated = change(current);
        const library = {
            ...this.library,
            games: { ...this.library.games, [id]: updated },
        };
        this.library = library;
        await this.save();

        return toGame(id, updated);
    }

    /**
     * Writes library.json, one write at a time. Each write takes the library
     * as it is by then, so it never puts back an older version.
     */
    private save() {
        const write = this.saving.then(() =>
            saveLibrary(this.folders.root, this.library)
        );
        this.saving = write.catch(() => undefined);
        return write;
    }

    async importGame(
        rom: StagedEntry,
        save?: StagedEntry,
        title?: string
    ): Promise<ImportResult> {
        if (this.importing || this.deleting) {
            return { status: 'error', reason: 'busy' };
        }
        if (rom.kind !== 'rom' || !rom.platform) {
            return { status: 'error', reason: 'file-not-found' };
        }

        this.importing = true;
        try {
            const before = this.library;
            const { library, result } = await importGame({
                folders: this.folders,
                library: before,
                rom: { path: rom.path, platform: rom.platform },
                save: save ? { path: save.path } : undefined,
                title,
            });
            // Only the imported game: a play that ended meanwhile is kept
            const imported = Object.entries(library.games).filter(
                ([id, record]) => before.games[id] !== record
            );
            if (imported.length > 0) {
                this.library = {
                    ...this.library,
                    games: {
                        ...this.library.games,
                        ...Object.fromEntries(imported),
                    },
                };
                await this.save();
            }
            return result;
        } catch (error) {
            console.error('Could not import the game:', error);
            return { status: 'error', reason: 'failed' };
        } finally {
            this.importing = false;
        }
    }
}
