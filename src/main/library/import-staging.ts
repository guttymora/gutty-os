import { randomUUID } from 'node:crypto';
import { open, stat } from 'node:fs/promises';
import path from 'node:path';

import type { Platform } from '@shared/game';
import type {
    ImportFileKind,
    StagedFile,
    StageErrorReason,
    StageResult,
} from '@shared/import';

import { CUE_EXTENSION, readCueTracks, usesSavFiles } from './game-files';

/**
 * PlayStation discs DuckStation opens from a single file (.chd, .pbp) or
 * from a cue sheet with its tracks next to it (.cue + .bin)
 */
export const ROM_EXTENSIONS: Record<string, Platform> = {
    '.gb': 'gb',
    '.gbc': 'gbc',
    '.gba': 'gba',
    '.chd': 'ps1',
    '.pbp': 'ps1',
    [CUE_EXTENSION]: 'ps1',
};
export const SAVE_EXTENSION = '.sav';

const MIB = 1024 * 1024;
/**
 * The largest GBA cartridge is 32 MiB. A CD holds about 700 MiB, and one
 * .pbp can hold several discs.
 */
export const MAX_ROM_BYTES: Record<Platform, number> = {
    gb: 32 * MIB,
    gbc: 32 * MIB,
    gba: 32 * MIB,
    ps1: 4096 * MIB,
};
/** GBA saves top out at 128 KiB; leave room for extra emulator data */
export const MAX_SAVE_BYTES = 1024 * 1024;

export type StagedEntry = {
    path: string;
    kind: ImportFileKind;
    platform?: Platform;
};

const kindOf = (filePath: string) => {
    const extension = path.extname(filePath).toLowerCase();
    if (extension in ROM_EXTENSIONS) {
        return { kind: 'rom' as const, platform: ROM_EXTENSIONS[extension] };
    }
    if (extension === SAVE_EXTENSION) {
        return { kind: 'save' as const };
    }
    return null;
};

const statFile = async (filePath: string) => {
    try {
        const stats = await stat(filePath);
        return stats.isFile() ? stats : null;
    } catch (error) {
        // e.g. EPERM when macOS hasn't granted access to an external drive
        console.warn(
            `Can't read ${filePath}: ${(error as NodeJS.ErrnoException).code}`
        );
        return null;
    }
};

/**
 * Whether GuttyOS may read a file. Picking a .cue only grants access to the
 * .cue: in folders macOS protects (Downloads, Desktop, Documents) its tracks
 * can't be opened, even though they show up.
 */
const canRead = async (filePath: string) => {
    try {
        await (await open(filePath, 'r')).close();
        return true;
    } catch (error) {
        console.warn(
            `Can't open ${filePath}: ${(error as NodeJS.ErrnoException).code}`
        );
        return false;
    }
};

/** Every track a cue sheet lists must sit next to it and fit on a disc */
const checkCueTracks = async (
    cuePath: string
): Promise<StageErrorReason | undefined> => {
    let tracks: string[];
    try {
        tracks = await readCueTracks(cuePath);
    } catch (error) {
        console.warn(`Unreadable cue sheet ${cuePath}:`, error);
        return 'unsupported';
    }
    for (const track of tracks) {
        const stats = await statFile(track);
        if (!stats || stats.size === 0) {
            return 'missing-tracks';
        }
        if (stats.size > MAX_ROM_BYTES.ps1) {
            return 'too-large';
        }
        if (!(await canRead(track))) {
            return 'tracks-blocked';
        }
    }
    return undefined;
};

/**
 * Validates files the user picked or dropped and hands out opaque tokens, so
 * the renderer never sends file paths when importing.
 */
export class ImportStaging {
    private readonly entries = new Map<string, StagedEntry>();

    /** Validates a file; optionally requires a given kind (rom or save) */
    async stage(
        filePath: string,
        expectedKind?: ImportFileKind
    ): Promise<StageResult> {
        if (!path.isAbsolute(filePath)) {
            return { ok: false, reason: 'not-a-file' };
        }
        const type = kindOf(filePath);
        if (!type || (expectedKind && type.kind !== expectedKind)) {
            console.warn(`Not a ${expectedKind ?? 'ROM or save'}: ${filePath}`);
            return { ok: false, reason: 'unsupported' };
        }
        const stats = await statFile(filePath);
        if (!stats) {
            return { ok: false, reason: 'not-a-file' };
        }
        if (stats.size === 0) {
            return { ok: false, reason: 'empty' };
        }
        const maxBytes =
            type.kind === 'rom' ? MAX_ROM_BYTES[type.platform] : MAX_SAVE_BYTES;
        if (stats.size > maxBytes) {
            return { ok: false, reason: 'too-large' };
        }
        if (path.extname(filePath).toLowerCase() === CUE_EXTENSION) {
            const problem = await checkCueTracks(filePath);
            if (problem) {
                return { ok: false, reason: problem };
            }
        }

        const file = this.add({ path: filePath, ...type });
        if (type.kind !== 'rom' || !usesSavFiles(type.platform)) {
            return { ok: true, file };
        }

        // Offer the save that sits next to the ROM, as mGBA would use it
        const siblingSave = path.join(
            path.dirname(filePath),
            `${path.basename(filePath, path.extname(filePath))}${SAVE_EXTENSION}`
        );
        const saveStats = await statFile(siblingSave);
        const suggestedSave =
            saveStats && saveStats.size > 0 && saveStats.size <= MAX_SAVE_BYTES
                ? this.add({ path: siblingSave, kind: 'save' })
                : undefined;

        return { ok: true, file, suggestedSave };
    }

    /** Returns the staged file for a token if it has the right kind */
    get(token: unknown, kind: ImportFileKind): StagedEntry | undefined {
        if (typeof token !== 'string') {
            return undefined;
        }
        const entry = this.entries.get(token);

        return entry?.kind === kind ? entry : undefined;
    }

    /** Forgets tokens once their files have been imported */
    release(...tokens: unknown[]) {
        for (const token of tokens) {
            if (typeof token === 'string') {
                this.entries.delete(token);
            }
        }
    }

    private add(entry: StagedEntry): StagedFile {
        const token = randomUUID();
        this.entries.set(token, entry);

        return {
            token,
            name: path.basename(entry.path),
            kind: entry.kind,
            platform: entry.platform,
        };
    }
}
