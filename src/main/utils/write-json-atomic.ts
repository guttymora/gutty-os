import { mkdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Writes text to a temporary file and renames it over the target, so a crash
 * mid-write never leaves a half-written (corrupted) file behind.
 */
export const writeTextAtomic = async (filePath: string, text: string) => {
    await mkdir(path.dirname(filePath), { recursive: true });
    const tempPath = `${filePath}.${process.pid}.tmp`;
    await writeFile(tempPath, text, 'utf8');
    await rename(tempPath, filePath);
};

export const writeJsonAtomic = (filePath: string, data: unknown) =>
    writeTextAtomic(filePath, `${JSON.stringify(data, null, 4)}\n`);
