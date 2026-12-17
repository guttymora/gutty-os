import { stat } from 'node:fs/promises';
import path from 'node:path';

import { type EditResult, MAX_RATING } from '@shared/edit';
import type { Game } from '@shared/game';
import type { ImportResult } from '@shared/import';

import { checkCoverFile, copyCover, removeCovers } from './covers';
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

/** The ROM's file name without its extension; saves and covers use it */
const gameName = (record: LibraryRecord) =>
    path.basename(record.file, path.extname(record.file));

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
 * library.json. Imports run one at a time.
 */
export class LibraryService {
    private importing = false;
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
        const record = this.library.games[id];
        if (!record) {
            return undefined;
        }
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

    /** Where a game's cover image is, for the gutty-cover:// protocol */
    getCoverPath(id: string) {
        const record = this.library.games[id];
        return record?.cover && !record.missing
            ? path.join(this.folders.root, ...record.cover.file.split('/'))
            : undefined;
    }

    /**
     * Runs a change to one game, unless an import is writing library.json.
     * `prepare` does the file work, then returns the change to the record.
     */
    private async edit(
        id: string,
        prepare: (
            record: LibraryRecord
        ) => Promise<(record: LibraryRecord) => LibraryRecord>
    ): Promise<EditResult> {
        if (this.importing) {
            return { ok: false, reason: 'busy' };
        }
        const record = this.library.games[id];
        if (!record || record.missing) {
            return { ok: false, reason: 'game-not-found' };
        }
        try {
            const change = await prepare(record);
            return { ok: true, game: await this.updateRecord(id, change) };
        } catch (error) {
            console.error(`Could not edit ${record.file}:`, error);
            return { ok: false, reason: 'failed' };
        }
    }

    /**
     * Changes a game that is in the library (records are never removed) and
     * saves library.json. The change applies to the latest library, so
     * changes that overlap don't undo each other.
     */
    private async updateRecord(
        id: string,
        change: (record: LibraryRecord) => LibraryRecord
    ): Promise<Game> {
        const updated = change(this.library.games[id]);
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
        save?: StagedEntry
    ): Promise<ImportResult> {
        if (this.importing) {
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
