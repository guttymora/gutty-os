import { createHash } from 'node:crypto';
import {
    chmod,
    mkdir,
    mkdtemp,
    readdir,
    readFile,
    rename,
    rm,
    stat,
    writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import * as covers from './covers';
import { ensureLibraryFolders, type LibraryFolders } from './library-folders';
import { LibraryService } from './library-service';

describe('LibraryService', () => {
    let sandbox: string;
    let folders: LibraryFolders;
    let romPath: string;

    beforeEach(async () => {
        sandbox = await mkdtemp(path.join(tmpdir(), 'gutty-os-test-'));
        folders = await ensureLibraryFolders(path.join(sandbox, 'gutty-os'));
        await mkdir(path.join(sandbox, 'Downloads'));
        romPath = path.join(sandbox, 'Downloads', 'Tetris.gb');
        await writeFile(romPath, 'tetris');
    });

    afterEach(async () => {
        await rm(sandbox, { recursive: true, force: true });
        vi.restoreAllMocks();
    });

    it('starts with the games from library.json', async () => {
        const service = await LibraryService.open(folders);

        expect(service.getGames()).toEqual([]);
    });

    it('imports a game and saves library.json', async () => {
        const service = await LibraryService.open(folders);

        const result = await service.importGame({
            path: romPath,
            kind: 'rom',
            platform: 'gb',
        });

        const id = createHash('sha1').update('tetris').digest('hex');
        expect(result).toMatchObject({ status: 'added', game: { id } });
        expect(service.getGames().map((game) => game.id)).toEqual([id]);
        const saved = JSON.parse(
            await readFile(path.join(folders.root, 'library.json'), 'utf8')
        );
        expect(saved.games[id].file).toBe('roms/gb/Tetris.gb');
    });

    it('runs one import at a time', async () => {
        const service = await LibraryService.open(folders);
        const rom = {
            path: romPath,
            kind: 'rom' as const,
            platform: 'gb' as const,
        };

        const [first, second] = await Promise.all([
            service.importGame(rom),
            service.importGame(rom),
        ]);

        expect(first.status).toBe('added');
        expect(second).toEqual({ status: 'error', reason: 'busy' });
    });

    it('refuses a staged file that is not a ROM', async () => {
        const service = await LibraryService.open(folders);

        expect(
            await service.importGame({ path: romPath, kind: 'save' })
        ).toEqual({ status: 'error', reason: 'file-not-found' });
    });

    it('reports a failed import and keeps the library unchanged', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const service = await LibraryService.open(folders);

        const result = await service.importGame({
            path: path.join(sandbox, 'Downloads', 'gone.gb'),
            kind: 'rom',
            platform: 'gb',
        });

        expect(result).toEqual({ status: 'error', reason: 'failed' });
        expect(service.getGames()).toEqual([]);
    });

    it('does not rewrite library.json for a duplicate', async () => {
        const service = await LibraryService.open(folders);
        await service.importGame({
            path: romPath,
            kind: 'rom',
            platform: 'gb',
        });
        const libraryFile = path.join(folders.root, 'library.json');
        const before = (await stat(libraryFile)).mtimeMs;
        const copyPath = path.join(sandbox, 'Downloads', 'Tetris copy.gb');
        await writeFile(copyPath, 'tetris');

        const result = await service.importGame({
            path: copyPath,
            kind: 'rom',
            platform: 'gb',
        });

        expect(result.status).toBe('duplicate');
        expect((await stat(libraryFile)).mtimeMs).toBe(before);
    });

    it('picks up ROMs added to roms/ by hand when it opens', async () => {
        const info = vi
            .spyOn(console, 'info')
            .mockImplementation(() => undefined);
        await writeFile(path.join(folders.roms.gba, 'Golden Sun.gba'), 'gs');

        const service = await LibraryService.open(folders);

        expect(service.getGames().map((game) => game.title)).toEqual([
            'Golden Sun',
        ]);
        const saved = JSON.parse(
            await readFile(path.join(folders.root, 'library.json'), 'utf8')
        );
        expect(Object.keys(saved.games)).toHaveLength(1);
        expect(info).toHaveBeenCalledWith(
            expect.stringContaining('Added from the library folder')
        );
    });

    it('does not log or save when a rescan finds nothing new', async () => {
        const info = vi
            .spyOn(console, 'info')
            .mockImplementation(() => undefined);
        const service = await LibraryService.open(folders);
        const libraryFile = path.join(folders.root, 'library.json');
        const before = (await stat(libraryFile)).mtimeMs;

        await service.rescan();

        expect(info).not.toHaveBeenCalled();
        expect((await stat(libraryFile)).mtimeMs).toBe(before);
    });

    describe('editing a game', () => {
        const PNG = Buffer.from([
            0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d,
        ]);
        let service: LibraryService;
        let id: string;
        let imagePath: string;

        const saved = async () =>
            JSON.parse(
                await readFile(path.join(folders.root, 'library.json'), 'utf8')
            ).games[id];

        beforeEach(async () => {
            service = await LibraryService.open(folders);
            const result = await service.importGame({
                path: romPath,
                kind: 'rom',
                platform: 'gb',
            });
            if (result.status !== 'added') {
                throw new Error('expected Tetris to be added');
            }
            id = result.game.id;
            imagePath = path.join(sandbox, 'Downloads', 'box art.png');
            await writeFile(imagePath, PNG);
        });

        it('rates a game and clears its rating', async () => {
            expect(await service.setRating(id, 4)).toMatchObject({
                ok: true,
                game: { id, rating: 4 },
            });
            expect((await saved()).rating).toBe(4);

            await service.setRating(id, 0);

            expect(service.getGames()[0].rating).toBe(0);
            expect((await saved()).rating).toBe(0);
        });

        it.each([6, -1, 2.5, '3'])('refuses a rating of %s', async (rating) => {
            expect(await service.setRating(id, rating)).toEqual({
                ok: false,
                reason: 'invalid-rating',
            });
        });

        it('refuses a game that is not in the library', async () => {
            expect(await service.setRating('nope', 3)).toEqual({
                ok: false,
                reason: 'game-not-found',
            });
            expect(await service.removeCover('nope')).toEqual({
                ok: false,
                reason: 'game-not-found',
            });
        });

        it('copies a cover into covers/ and serves it by game id', async () => {
            const result = await service.setCover(id, imagePath);

            expect(result).toMatchObject({
                ok: true,
                game: {
                    coverUrl: expect.stringMatching(
                        new RegExp(`^gutty-cover://cover/${id}\\?v=`)
                    ),
                },
            });
            const coverPath = path.join(folders.covers.gb, 'Tetris.png');
            expect(await readFile(coverPath)).toEqual(PNG);
            expect(await readFile(imagePath)).toEqual(PNG);
            expect((await saved()).cover).toMatchObject({
                file: 'covers/gb/Tetris.png',
            });
            expect(service.getCoverPath(id)).toBe(coverPath);
        });

        it('refuses a file that is not an image', async () => {
            expect(await service.setCover(id, romPath)).toEqual({
                ok: false,
                reason: 'unsupported',
            });
            expect(service.getCoverPath(id)).toBeUndefined();
        });

        it('removes the cover and goes back to the pixel art', async () => {
            await service.setCover(id, imagePath);

            const result = await service.removeCover(id);

            expect(result).toMatchObject({ ok: true });
            expect(result.ok && result.game.coverUrl).toBeUndefined();
            expect((await saved()).cover).toBeUndefined();
            await expect(
                stat(path.join(folders.covers.gb, 'Tetris.png'))
            ).rejects.toThrow();
        });

        it('keeps the cover after reopening the library', async () => {
            await service.setCover(id, imagePath);

            const reopened = await LibraryService.open(folders);

            expect(reopened.getGames()[0].coverUrl).toBe(
                service.getGames()[0].coverUrl
            );
        });

        it('refuses edits while a game is being added', async () => {
            const other = path.join(sandbox, 'Downloads', 'Zelda.gb');
            await writeFile(other, 'zelda');

            const importing = service.importGame({
                path: other,
                kind: 'rom',
                platform: 'gb',
            });
            const result = await service.setRating(id, 3);
            await importing;

            expect(result).toEqual({ ok: false, reason: 'busy' });
        });

        it('keeps a play that ends while another game is added', async () => {
            const other = path.join(sandbox, 'Downloads', 'Zelda.gb');
            await writeFile(other, 'zelda');

            const importing = service.importGame({
                path: other,
                kind: 'rom',
                platform: 'gb',
            });
            await service.recordPlay(
                id,
                new Date('2026-12-17T10:00:00.000Z'),
                new Date('2026-12-17T10:30:00.000Z')
            );
            await importing;

            expect((await saved()).playTimeMinutes).toBe(30);
            expect(service.getGames()).toHaveLength(2);
            const reopened = await LibraryService.open(folders);
            expect(
                reopened.getGames().find((game) => game.id === id)
                    ?.playTimeMinutes
            ).toBe(30);
        });

        it('does not record a play for a game that is not in the library', async () => {
            expect(
                await service.recordPlay('nope', new Date(), new Date())
            ).toBeUndefined();
        });

        it('reports a change that could not be saved', async () => {
            vi.spyOn(console, 'error').mockImplementation(() => undefined);
            await chmod(folders.root, 0o500);

            const result = await service.setRating(id, 3);
            await chmod(folders.root, 0o700);

            expect(result).toEqual({ ok: false, reason: 'failed' });
            // The next change still saves
            expect(await service.setRating(id, 4)).toMatchObject({ ok: true });
            expect((await saved()).rating).toBe(4);
        });

        it('keeps every change when edits overlap', async () => {
            await Promise.all([
                service.setRating(id, 3),
                service.setCover(id, imagePath),
                service.recordPlay(id, new Date(), new Date()),
            ]);

            expect(await saved()).toMatchObject({
                rating: 3,
                cover: { file: 'covers/gb/Tetris.png' },
            });
        });

        it('renames a game without touching its files', async () => {
            expect(await service.setTitle(id, '  Tétris: DX  ')).toMatchObject({
                ok: true,
                game: { title: 'Tétris: DX' },
            });
            expect(await saved()).toMatchObject({
                title: 'Tétris: DX',
                file: 'roms/gb/Tetris.gb',
            });

            // Also after a rescan finds the file under another name
            vi.spyOn(console, 'info').mockImplementation(() => undefined);
            await rename(
                path.join(folders.roms.gb, 'Tetris.gb'),
                path.join(folders.roms.gb, 'tetris-usa.gb')
            );
            const reopened = await LibraryService.open(folders);
            expect(reopened.getGames()[0].title).toBe('Tétris: DX');

            expect(await reopened.setTitle(id, '   ')).toMatchObject({
                ok: true,
                game: { title: 'tetris-usa' },
            });
        });

        it.each([undefined, 7, 'x'.repeat(101)])(
            'refuses the name %s',
            async (title) => {
                expect(await service.setTitle(id, title)).toEqual({
                    ok: false,
                    reason: 'invalid-title',
                });
            }
        );

        it('accepts a name of 100 characters', async () => {
            expect(await service.setTitle(id, 'x'.repeat(100))).toMatchObject({
                ok: true,
            });
        });
    });

    describe('deleting a game', () => {
        let service: LibraryService;
        let trashed: string[];

        const exists = (filePath: string) =>
            stat(filePath).then(
                () => true,
                () => false
            );
        /** Stands in for the macOS Trash */
        const trash = async (filePath: string) => {
            await rm(filePath);
            trashed.push(path.relative(folders.root, filePath));
        };
        const add = async (filePath: string, platform: 'gb' | 'ps1' = 'gb') => {
            const result = await service.importGame({
                path: filePath,
                kind: 'rom',
                platform,
            });
            if (result.status !== 'added') {
                throw new Error('expected the game to be added');
            }
            return result.game.id;
        };
        const addDisc = async () => {
            const downloads = path.join(sandbox, 'Downloads');
            await writeFile(path.join(downloads, 'a.bin'), 'data');
            await writeFile(path.join(downloads, 'b.bin'), 'audio');
            await writeFile(
                path.join(downloads, 'Disc.cue'),
                'FILE "a.bin" BINARY\nFILE "b.bin" BINARY\n'
            );
            return add(path.join(downloads, 'Disc.cue'), 'ps1');
        };
        const savedGames = async () =>
            JSON.parse(
                await readFile(path.join(folders.root, 'library.json'), 'utf8')
            ).games;

        beforeEach(async () => {
            service = await LibraryService.open(folders);
            trashed = [];
        });

        const addTetrisWithData = async () => {
            const id = await add(romPath);
            await service.setRating(id, 4);
            await service.setTitle(id, 'My Tetris');
            await writeFile(path.join(folders.saves.gb, 'Tetris.sav'), 's');
            await writeFile(path.join(folders.states.gb, 'Tetris.ss1'), 's');
            await writeFile(path.join(folders.covers.gb, 'Tetris.png'), 'c');
            // Another game's save must never be touched
            await writeFile(path.join(folders.saves.gb, 'Tetris 2.sav'), 's');
            return id;
        };

        it('trashes only the ROM and gets everything back when re-added', async () => {
            const id = await addTetrisWithData();

            expect(await service.deleteGame(id, false, trash)).toEqual({
                ok: true,
                incomplete: false,
            });

            expect(trashed).toEqual(['roms/gb/Tetris.gb']);
            expect(service.getGames()).toEqual([]);
            expect(service.getPlayFiles(id)).toBeUndefined();
            expect((await LibraryService.open(folders)).getGames()).toEqual([]);

            await writeFile(romPath, 'tetris');
            await add(romPath);
            expect(service.getGames()).toMatchObject([
                { id, title: 'My Tetris', rating: 4 },
            ]);
            expect(
                await exists(path.join(folders.saves.gb, 'Tetris.sav'))
            ).toBe(true);
        });

        it('trashes its save, states and cover and forgets it when asked', async () => {
            const id = await addTetrisWithData();

            await service.deleteGame(id, true, trash);

            expect(trashed).toEqual([
                'roms/gb/Tetris.gb',
                'saves/gb/Tetris.sav',
                'states/gb/Tetris.ss1',
                'covers/gb/Tetris.png',
            ]);
            expect(await savedGames()).toEqual({});
            expect(
                await exists(path.join(folders.saves.gb, 'Tetris 2.sav'))
            ).toBe(true);
        });

        it('trashes a cue sheet with all its tracks', async () => {
            const id = await addDisc();

            await service.deleteGame(id, false, trash);

            expect(trashed).toEqual([
                'roms/ps1/Disc.cue',
                'roms/ps1/Disc (Track 1).bin',
                'roms/ps1/Disc (Track 2).bin',
            ]);
        });

        it('still deletes a cue sheet that broke', async () => {
            const id = await addDisc();
            await writeFile(path.join(folders.roms.ps1, 'Disc.cue'), 'broken');

            expect(await service.deleteGame(id, false, trash)).toMatchObject({
                ok: true,
            });
            expect(trashed).toEqual(['roms/ps1/Disc.cue']);
        });

        it('changes nothing when the Trash refuses the ROM', async () => {
            vi.spyOn(console, 'error').mockImplementation(() => undefined);
            const id = await addTetrisWithData();

            expect(
                await service.deleteGame(id, true, async () => {
                    throw new Error('no Trash here');
                })
            ).toEqual({ ok: false, reason: 'failed' });

            expect(service.getGames()).toHaveLength(1);
            expect((await savedGames())[id].missing).toBe(false);
            expect(await exists(path.join(folders.roms.gb, 'Tetris.gb'))).toBe(
                true
            );
        });

        it('says when a track stayed behind', async () => {
            vi.spyOn(console, 'error').mockImplementation(() => undefined);
            const id = await addDisc();

            expect(
                await service.deleteGame(id, false, async (filePath) => {
                    if (filePath.endsWith('(Track 2).bin')) {
                        throw new Error('locked');
                    }
                    await trash(filePath);
                })
            ).toEqual({ ok: true, incomplete: true });
            expect(service.getGames()).toEqual([]);
        });

        it('says when library.json could not be saved', async () => {
            vi.spyOn(console, 'error').mockImplementation(() => undefined);
            const id = await add(romPath);
            await chmod(folders.root, 0o500);

            const result = await service.deleteGame(id, false, trash);
            await chmod(folders.root, 0o700);

            expect(result).toEqual({ ok: true, incomplete: true });
            expect(service.getGames()).toEqual([]);
        });

        it('deletes a game whose file is already gone', async () => {
            const id = await add(romPath);
            await rm(path.join(folders.roms.gb, 'Tetris.gb'));

            expect(await service.deleteGame(id, false, trash)).toEqual({
                ok: true,
                incomplete: false,
            });
            expect(trashed).toEqual([]);
        });

        it('refuses an unknown or already deleted game', async () => {
            const id = await add(romPath);
            await service.deleteGame(id, false, trash);

            for (const gone of [id, 'nope']) {
                expect(await service.deleteGame(gone, false, trash)).toEqual({
                    ok: false,
                    reason: 'game-not-found',
                });
            }
        });

        it('runs alone: no import, edit or second deletion meanwhile', async () => {
            const id = await add(romPath);
            await writeFile(romPath, 'tetris');

            const deleting = service.deleteGame(id, false, trash);
            const busy = { ok: false, reason: 'busy' };
            expect(service.isDeleting).toBe(true);
            expect(await service.setTitle(id, 'x')).toEqual(busy);
            expect(await service.deleteGame(id, false, trash)).toEqual(busy);
            expect(
                await service.importGame({
                    path: romPath,
                    kind: 'rom',
                    platform: 'gb',
                })
            ).toEqual({ status: 'error', reason: 'busy' });
            await deleting;

            const importing = service.importGame({
                path: romPath,
                kind: 'rom',
                platform: 'gb',
            });
            expect(await service.deleteGame(id, false, trash)).toEqual(busy);
            await importing;
        });

        it('waits for a cover still being copied, and trashes it too', async () => {
            const id = await add(romPath);
            const imagePath = path.join(sandbox, 'Downloads', 'box.png');
            await writeFile(
                imagePath,
                Buffer.from([
                    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0,
                ])
            );
            const originalCopy = covers.copyCover;
            let deleting: Promise<unknown> | undefined;
            vi.spyOn(covers, 'copyCover').mockImplementation(
                async (...args) => {
                    // The user confirms while the copy is under way
                    await new Promise(setImmediate);
                    deleting = service.deleteGame(id, true, trash);
                    return originalCopy(...args);
                }
            );

            expect(await service.setCover(id, imagePath)).toMatchObject({
                ok: true,
            });
            expect(await deleting).toEqual({ ok: true, incomplete: false });

            expect(trashed).toContain('covers/gb/Tetris.png');
            expect(await readdir(folders.covers.gb)).toEqual([]);
            expect(await savedGames()).toEqual({});
        });

        it('leaves a track that another disc uses', async () => {
            vi.spyOn(console, 'info').mockImplementation(() => undefined);
            const dir = folders.roms.ps1;
            await writeFile(path.join(dir, 'one.bin'), 'one');
            await writeFile(path.join(dir, 'two.bin'), 'two');
            await writeFile(path.join(dir, 'silence.bin'), 'silence');
            for (const [disc, shared] of [
                ['one', 'silence.bin'],
                ['two', 'Silence.bin'],
            ]) {
                await writeFile(
                    path.join(dir, `${disc}.cue`),
                    `FILE "${disc}.bin" BINARY\nFILE "${shared}" BINARY\n`
                );
            }
            await writeFile(path.join(dir, 'broken.cue'), 'nothing');
            await mkdir(path.join(dir, 'folder.cue'));
            const id = createHash('sha1').update('one').digest('hex');
            vi.spyOn(console, 'warn').mockImplementation(() => undefined);
            service = await LibraryService.open(folders);

            await service.deleteGame(id, false, trash);

            expect(trashed).toEqual(['roms/ps1/one.cue', 'roms/ps1/one.bin']);
        });
    });
});
