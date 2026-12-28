import { constants } from 'node:fs';
import {
    copyFile,
    readFile,
    rename,
    rm,
    stat,
    unlink,
    writeFile,
} from 'node:fs/promises';
import path from 'node:path';

import type { Platform } from '@shared/game';
import type { ImportResult, ImportWarning } from '@shared/import';

import {
    CUE_EXTENSION,
    hashGame,
    libraryTrackNames,
    parseCueFiles,
    renameCueFiles,
    saveFileName,
    usesSavFiles,
} from './game-files';
import { hashFile } from './hash-file';
import { type LibraryData, type LibraryRecord, toGame } from './library-file';
import type { LibraryFolders } from './library-folders';

type ImportGameInput = {
    folders: LibraryFolders;
    library: LibraryData;
    rom: { path: string; platform: Platform };
    save?: { path: string };
    /** The name to show; the file's name when empty */
    title?: string;
    now?: Date;
};

type ImportGameOutput = {
    /** A new object when the library changed, the same one otherwise */
    library: LibraryData;
    result: ImportResult;
};

const exists = async (filePath: string) =>
    stat(filePath).then(
        () => true,
        () => false
    );

/** library.json stores paths relative to the library, with "/" separators */
const toLibraryPath = (root: string, filePath: string) =>
    path.relative(root, filePath).split(path.sep).join('/');

/** The files a game is made of, and where each goes in the library */
type GameFile = {
    source: string;
    destination: string;
    /** SHA-1 of the source, when already known */
    hash?: string;
    /** New contents to write instead of copying (a cue sheet with new names) */
    contents?: string;
};

/**
 * The ROM, or a cue sheet and its tracks. A cue's tracks are renamed after
 * the game so tracks of different games never clash, and the cue is
 * rewritten to point at them.
 */
const planGameFiles = async (
    romPath: string,
    romsDir: string,
    name: string
): Promise<GameFile[]> => {
    const extension = path.extname(romPath).toLowerCase();
    const romDestination = path.join(romsDir, `${name}${extension}`);
    if (extension !== CUE_EXTENSION) {
        return [{ source: romPath, destination: romDestination }];
    }

    const cue = await readFile(romPath, 'utf8');
    const tracks = parseCueFiles(cue);
    const newNames = libraryTrackNames(name, tracks);

    return [
        ...tracks.map((track, index) => ({
            source: path.join(path.dirname(romPath), track),
            destination: path.join(romsDir, newNames[index]),
        })),
        {
            source: romPath,
            destination: romDestination,
            contents: renameCueFiles(cue, newNames),
        },
    ];
};

/** Whether writing a planned file would lose nothing: no file, or the same */
const isSafeToWrite = async ({ source, destination, contents }: GameFile) => {
    if (!(await exists(destination))) {
        return true;
    }
    return contents === undefined
        ? (await hashFile(destination)) === (await hashFile(source))
        : (await readFile(destination, 'utf8')) === contents;
};

/** Lowercase, since macOS file names ignore case */
const fileBaseName = (file: string) =>
    path.basename(file, path.extname(file)).toLowerCase();

/** File names (without extension) of a platform's games */
const getUsedNames = (
    games: LibraryRecord[],
    platform: Platform
): ReadonlySet<string> =>
    new Set(
        games
            .filter((game) => game.platform === platform)
            .map((game) => fileBaseName(game.file))
    );

/**
 * Picks a name not used by another game or by files already on that
 * platform: "Tetris", then "Tetris (2)", "Tetris (3)"... The names of deleted
 * games stay theirs, so a new game never gets their save, states or cover.
 */
const findFreeName = async (
    folders: LibraryFolders,
    platform: Platform,
    romPath: string,
    usedNames: ReadonlySet<string>
) => {
    const baseName = path.basename(romPath, path.extname(romPath));
    for (let copy = 1; ; copy++) {
        const name = copy === 1 ? baseName : `${baseName} (${copy})`;
        if (usedNames.has(name.toLowerCase())) {
            continue;
        }
        const files = await planGameFiles(
            romPath,
            folders.roms[platform],
            name
        );
        const paths = [
            ...files.map((file) => file.destination),
            path.join(folders.saves[platform], saveFileName(platform, name)),
        ];
        const taken = await Promise.all(paths.map(exists));
        if (!taken.includes(true)) {
            return name;
        }
    }
};

/**
 * Moves files safely, even across drives: copy each next to its
 * destination and check the copy's hash, then rename them all into place
 * and delete the originals. If any copy fails, the originals stay as they
 * were. Returns whether every original could be deleted.
 */
const moveVerified = async (files: GameFile[]) => {
    const copied: { tempPath: string; destination: string }[] = [];
    try {
        for (const { source, destination, hash, contents } of files) {
            const tempPath = `${destination}.importing`;
            if (contents === undefined) {
                await copyFile(source, tempPath, constants.COPYFILE_EXCL);
                copied.push({ tempPath, destination });
                const expected = hash ?? (await hashFile(source));
                if ((await hashFile(tempPath)) !== expected) {
                    throw new Error(
                        `Copy of ${source} does not match the original`
                    );
                }
            } else {
                await writeFile(tempPath, contents, { flag: 'wx' });
                copied.push({ tempPath, destination });
            }
        }
        for (const { tempPath, destination } of copied) {
            await rename(tempPath, destination);
        }
    } catch (error) {
        await Promise.all(
            copied.map(({ tempPath }) => rm(tempPath, { force: true }))
        );
        throw error;
    }

    const removed = await Promise.all(
        files.map(({ source }) =>
            unlink(source).then(
                () => true,
                () => false
            )
        )
    );
    return !removed.includes(false);
};

/**
 * Adds one game (and optionally its save) to the library:
 * 1. Hash the ROM; if it's already in the library, stop (nothing is moved).
 * 2. Move the ROM (or a cue sheet and its tracks) to roms/<platform>/ and
 *    the save to saves/<platform>/, named after the ROM so the emulator
 *    finds it.
 * 3. Return the library with the new (or restored) entry.
 */
export const importGame = async ({
    folders,
    library,
    rom,
    save,
    title,
    now = new Date(),
}: ImportGameInput): Promise<ImportGameOutput> => {
    const id = await hashGame(rom.path);
    const existing = library.games[id];

    if (existing && !existing.missing) {
        return {
            library,
            result: { status: 'duplicate', game: toGame(id, existing) },
        };
    }

    const games = Object.values(library.games);
    // A game coming back keeps its old name, so its save still matches,
    // unless another game took it (e.g. a file copied into roms/ by hand)
    const canReuseName = async (name: string) => {
        const activeNames = getUsedNames(
            games.filter((game) => !game.missing),
            rom.platform
        );
        if (activeNames.has(name.toLowerCase())) {
            return false;
        }
        const planned = await planGameFiles(
            rom.path,
            folders.roms[rom.platform],
            name
        );
        const safe = await Promise.all(planned.map(isSafeToWrite));
        return !safe.includes(false);
    };
    const previousName =
        existing && path.basename(existing.file, path.extname(existing.file));
    const oldName =
        previousName && (await canReuseName(previousName))
            ? previousName
            : undefined;
    const name =
        oldName ??
        (await findFreeName(
            folders,
            rom.platform,
            rom.path,
            getUsedNames(games, rom.platform)
        ));
    const files = await planGameFiles(
        rom.path,
        folders.roms[rom.platform],
        name
    );
    // The id is the hash of the ROM, or of the cue's first track
    files[0].hash = id;
    // The ROM itself, or the cue sheet (planned last)
    const romDestination = files[files.length - 1].destination;
    const saveDestination = path.join(
        folders.saves[rom.platform],
        saveFileName(rom.platform, name)
    );

    const warnings: ImportWarning[] = [];
    if (!(await moveVerified(files))) {
        warnings.push('original-not-removed');
    }

    if (save && !usesSavFiles(rom.platform)) {
        // DuckStation memory cards aren't .sav files
        warnings.push('save-not-imported');
    } else if (save) {
        if (await exists(saveDestination)) {
            // Never overwrite a save that is already in the library
            warnings.push('existing-save-kept');
        } else {
            try {
                if (
                    !(await moveVerified([
                        { source: save.path, destination: saveDestination },
                    ]))
                ) {
                    warnings.push('save-original-not-removed');
                }
            } catch (error) {
                console.error('Could not import the save file:', error);
                warnings.push('save-not-imported');
            }
        }
    }

    const romStats = await stat(romDestination);
    const record: LibraryRecord = {
        ...(existing ?? {
            title: name,
            addedAt: now.toISOString(),
            playTimeMinutes: 0,
            isFavorite: false,
            rating: 0,
        }),
        platform: rom.platform,
        file: toLibraryPath(folders.root, romDestination),
        size: romStats.size,
        modifiedAt: romStats.mtime.toISOString(),
        missing: false,
    };
    if (title) {
        record.title = title;
    }
    if (!oldName) {
        // Under a new name, the old cover file isn't this game's anymore
        delete record.cover;
    }

    return {
        library: { ...library, games: { ...library.games, [id]: record } },
        result: { status: 'added', game: toGame(id, record), warnings },
    };
};
