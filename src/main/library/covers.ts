import { constants } from 'node:fs';
import { copyFile, open, readdir, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';

import { COVER_EXTENSIONS, type EditErrorReason } from '@shared/edit';

/** Covers reach the renderer as gutty-cover://cover/<game id> */
export const COVER_SCHEME = 'gutty-cover';

/** The cover's date busts the cache when the image changes */
export const getCoverUrl = (id: string, modifiedAt: string) =>
    `${COVER_SCHEME}://cover/${id}?v=${encodeURIComponent(modifiedAt)}`;

const MIB = 1024 * 1024;
export const MAX_COVER_BYTES = 10 * MIB;

// The first bytes of each accepted image type
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG = [0xff, 0xd8, 0xff];
// WebP: "RIFF", the size, then "WEBP"
const RIFF = [0x52, 0x49, 0x46, 0x46];
const WEBP = [0x57, 0x45, 0x42, 0x50];

const isCoverExtension = (extension: string) =>
    COVER_EXTENSIONS.includes(extension.toLowerCase());

const startsWith = (header: Buffer, bytes: number[], offset = 0) =>
    bytes.every((byte, index) => header[offset + index] === byte);

const MATCHES_EXTENSION: Record<string, (header: Buffer) => boolean> = {
    '.png': (header) => startsWith(header, PNG),
    '.jpg': (header) => startsWith(header, JPEG),
    '.jpeg': (header) => startsWith(header, JPEG),
    '.webp': (header) =>
        startsWith(header, RIFF) && startsWith(header, WEBP, 8),
};

/** Whether a file's contents are the image type its extension says */
const isImage = async (filePath: string) => {
    const file = await open(filePath, 'r');
    try {
        const header = Buffer.alloc(12);
        const { bytesRead } = await file.read(header, 0, 12, 0);
        const extension = path.extname(filePath).toLowerCase();
        return bytesRead === 12 && MATCHES_EXTENSION[extension](header);
    } finally {
        await file.close();
    }
};

/**
 * Checks an image picked or dropped as a cover: a .png, .jpg or .webp file
 * whose contents match, up to 10 MiB.
 */
export const checkCoverFile = async (
    filePath: string
): Promise<EditErrorReason | undefined> => {
    if (!path.isAbsolute(filePath)) {
        return 'not-a-file';
    }
    if (!isCoverExtension(path.extname(filePath))) {
        return 'unsupported';
    }
    try {
        const stats = await stat(filePath);
        if (!stats.isFile()) {
            return 'not-a-file';
        }
        if (stats.size > MAX_COVER_BYTES) {
            return 'too-large';
        }
        return (await isImage(filePath)) ? undefined : 'unsupported';
    } catch (error) {
        console.warn(
            `Can't read ${filePath}: ${(error as NodeJS.ErrnoException).code}`
        );
        return 'not-a-file';
    }
};

/** Cover images in a covers/<platform> folder, by game name */
export const listCovers = async (dir: string) => {
    const covers = new Map<string, string>();
    let names: string[];
    try {
        names = await readdir(dir);
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
            return covers;
        }
        throw error;
    }
    for (const name of names.sort()) {
        const extension = path.extname(name);
        if (!name.startsWith('.') && isCoverExtension(extension)) {
            const gameName = path.basename(name, extension);
            // Keep the first one if a game has several (e.g. .png and .jpg)
            if (!covers.has(gameName)) {
                covers.set(gameName, name);
            }
        }
    }
    return covers;
};

/** Every cover file a game has (normally one) */
export const coversOf = async (dir: string, gameName: string) =>
    (await readdir(dir).catch(() => [] as string[])).filter(
        (name) =>
            isCoverExtension(path.extname(name)) &&
            path.basename(name, path.extname(name)) === gameName
    );

/**
 * Copies an image in as a game's cover, `<dir>/<gameName><ext>`, replacing
 * the one it had. The original image stays where it was.
 */
export const copyCover = async (
    source: string,
    dir: string,
    gameName: string
) => {
    const file = `${gameName}${path.extname(source).toLowerCase()}`;
    const destination = path.join(dir, file);
    const tempPath = `${destination}.importing`;
    await rm(tempPath, { force: true });
    await copyFile(source, tempPath, constants.COPYFILE_EXCL);
    try {
        for (const old of await coversOf(dir, gameName)) {
            if (old !== file) {
                await rm(path.join(dir, old), { force: true });
            }
        }
        await rename(tempPath, destination);
    } catch (error) {
        await rm(tempPath, { force: true });
        throw error;
    }
    return file;
};

/** Deletes a game's cover images */
export const removeCovers = async (dir: string, gameName: string) => {
    for (const name of await coversOf(dir, gameName)) {
        await rm(path.join(dir, name), { force: true });
    }
};

/**
 * Moves a renamed game's covers along. Returns the ones that stayed behind
 * because the new name already has a cover.
 */
export const moveCovers = async (
    from: { dir: string; name: string },
    to: { dir: string; name: string }
) => {
    const leftBehind: string[] = [];
    if (from.dir === to.dir && from.name === to.name) {
        return leftBehind;
    }
    const taken = (await coversOf(to.dir, to.name)).length > 0;
    for (const name of await coversOf(from.dir, from.name)) {
        if (taken) {
            leftBehind.push(path.join(from.dir, name));
            continue;
        }
        await rename(
            path.join(from.dir, name),
            path.join(to.dir, `${to.name}${path.extname(name)}`)
        );
    }
    return leftBehind;
};
