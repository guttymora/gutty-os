import { chmod, mkdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Writes text to a temporary file and renames it over the target, so a crash
 * mid-write never leaves a half-written (corrupted) file behind.
 *
 * Pass `mode` to give the new file a replaced file's permissions; without it
 * the file gets the default ones.
 */
export const writeTextAtomic = async (
    filePath: string,
    text: string,
    mode?: number
) => {
    await mkdir(path.dirname(filePath), { recursive: true });
    const tempPath = `${filePath}.${process.pid}.tmp`;
    await writeFile(tempPath, text, { encoding: 'utf8', mode });
    if (mode !== undefined) {
        // The umask can strip bits from the mode given at creation
        await chmod(tempPath, mode);
    }
    await rename(tempPath, filePath);
};

export const writeJsonAtomic = (filePath: string, data: unknown) =>
    writeTextAtomic(filePath, `${JSON.stringify(data, null, 4)}\n`);
