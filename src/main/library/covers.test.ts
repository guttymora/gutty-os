import {
    mkdir,
    mkdtemp,
    readdir,
    readFile,
    rm,
    writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
    checkCoverFile,
    copyCover,
    listCovers,
    MAX_COVER_BYTES,
    moveCovers,
    removeCovers,
} from './covers';

const PNG = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d,
]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0, 0, 0, 0, 0, 0]);
const WEBP = Buffer.concat([
    Buffer.from('RIFF'),
    Buffer.from([0x24, 0, 0, 0]),
    Buffer.from('WEBP'),
]);

describe('covers', () => {
    let dir: string;
    let covers: string;

    const file = async (name: string, contents: Buffer | string) => {
        const filePath = path.join(dir, name);
        await writeFile(filePath, contents);
        return filePath;
    };

    beforeEach(async () => {
        dir = await mkdtemp(path.join(tmpdir(), 'gutty-os-test-'));
        covers = path.join(dir, 'covers', 'gba');
        await mkdir(covers, { recursive: true });
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    });

    afterEach(async () => {
        await rm(dir, { recursive: true, force: true });
        vi.restoreAllMocks();
    });

    describe('checkCoverFile', () => {
        it.each([
            ['cover.png', PNG],
            ['cover.JPG', JPEG],
            ['cover.jpeg', JPEG],
            ['cover.webp', WEBP],
        ])('accepts %s', async (name, contents) => {
            expect(await checkCoverFile(await file(name, contents))).toBe(
                undefined
            );
        });

        it('rejects other file types and images that are not what they say', async () => {
            expect(await checkCoverFile(await file('cover.gif', PNG))).toBe(
                'unsupported'
            );
            expect(
                await checkCoverFile(await file('cover.png', 'not an image'))
            ).toBe('unsupported');
            expect(await checkCoverFile(await file('cover.webp', PNG))).toBe(
                'unsupported'
            );
        });

        it('rejects images over 10 MB', async () => {
            const big = Buffer.concat([PNG, Buffer.alloc(MAX_COVER_BYTES)]);

            expect(await checkCoverFile(await file('big.png', big))).toBe(
                'too-large'
            );
        });

        it('rejects folders, missing files and relative paths', async () => {
            await mkdir(path.join(dir, 'folder.png'));

            expect(await checkCoverFile(path.join(dir, 'folder.png'))).toBe(
                'not-a-file'
            );
            expect(await checkCoverFile(path.join(dir, 'gone.png'))).toBe(
                'not-a-file'
            );
            expect(await checkCoverFile('cover.png')).toBe('not-a-file');
        });
    });

    it('copies an image in, named after the game, and keeps the original', async () => {
        const source = await file('My Scan.PNG', PNG);

        const name = await copyCover(source, covers, 'Golden Sun');

        expect(name).toBe('Golden Sun.png');
        expect(await readFile(path.join(covers, name))).toEqual(PNG);
        expect(await readFile(source)).toEqual(PNG);
    });

    it('replaces the cover a game had, whatever its type', async () => {
        await writeFile(path.join(covers, 'Golden Sun.png'), PNG);
        await writeFile(path.join(covers, 'Golden Sun II.png'), PNG);

        await copyCover(await file('new.jpg', JPEG), covers, 'Golden Sun');

        expect((await readdir(covers)).sort()).toEqual([
            'Golden Sun II.png',
            'Golden Sun.jpg',
        ]);
    });

    it('keeps the old cover and no temp file when the copy fails', async () => {
        // A folder where the new cover should go makes the rename fail
        await mkdir(path.join(covers, 'Golden Sun.png', 'inside'), {
            recursive: true,
        });

        await expect(
            copyCover(await file('box.png', PNG), covers, 'Golden Sun')
        ).rejects.toThrow();
        expect(await readdir(covers)).toEqual(['Golden Sun.png']);
    });

    it('copes with a covers folder that is gone', async () => {
        await expect(
            removeCovers(path.join(dir, 'gone'), 'Golden Sun')
        ).resolves.toBeUndefined();
        await expect(
            listCovers(await file('not-a-folder', 'x'))
        ).rejects.toThrow();
    });

    it("removes a game's covers only", async () => {
        await writeFile(path.join(covers, 'Golden Sun.png'), PNG);
        await writeFile(path.join(covers, 'Golden Sun.webp'), WEBP);
        await writeFile(path.join(covers, 'Advance Wars.png'), PNG);

        await removeCovers(covers, 'Golden Sun');

        expect(await readdir(covers)).toEqual(['Advance Wars.png']);
    });

    it('lists covers by game name, skipping other files', async () => {
        await writeFile(path.join(covers, 'Golden Sun.png'), PNG);
        await writeFile(path.join(covers, 'Golden Sun.webp'), WEBP);
        await writeFile(path.join(covers, 'notes.txt'), 'x');
        await writeFile(path.join(covers, '.DS_Store'), 'x');

        expect([...(await listCovers(covers))]).toEqual([
            ['Golden Sun', 'Golden Sun.png'],
        ]);
        expect((await listCovers(path.join(dir, 'gone'))).size).toBe(0);
    });

    it("moves a renamed game's cover unless the new name has one", async () => {
        await writeFile(path.join(covers, 'Emerald.png'), PNG);
        await writeFile(path.join(covers, 'Tetris.png'), PNG);
        await writeFile(path.join(covers, 'Tetris DX.jpg'), JPEG);

        expect(
            await moveCovers(
                { dir: covers, name: 'Emerald' },
                { dir: covers, name: 'Pokemon Emerald' }
            )
        ).toEqual([]);
        expect(
            await moveCovers(
                { dir: covers, name: 'Tetris' },
                { dir: covers, name: 'Tetris DX' }
            )
        ).toEqual([path.join(covers, 'Tetris.png')]);
        expect(
            await moveCovers(
                { dir: covers, name: 'Tetris' },
                { dir: covers, name: 'Tetris' }
            )
        ).toEqual([]);
        expect((await readdir(covers)).sort()).toEqual([
            'Pokemon Emerald.png',
            'Tetris DX.jpg',
            'Tetris.png',
        ]);
    });
});
