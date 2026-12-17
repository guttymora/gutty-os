import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ImportStaging, MAX_ROM_BYTES, MAX_SAVE_BYTES } from './import-staging';

describe('ImportStaging', () => {
    let dir: string;
    let staging: ImportStaging;

    const file = async (name: string, contents: string | Buffer = 'bytes') => {
        const filePath = path.join(dir, name);
        await writeFile(filePath, contents);
        return filePath;
    };

    beforeEach(async () => {
        dir = await mkdtemp(path.join(tmpdir(), 'gutty-os-test-'));
        staging = new ImportStaging();
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    });

    afterEach(async () => {
        await rm(dir, { recursive: true, force: true });
        vi.restoreAllMocks();
    });

    it.each([
        ['Tetris.gb', 'gb'],
        ['Wario Land 3.gbc', 'gbc'],
        ['Golden Sun.GBA', 'gba'],
        ['Crash Bandicoot.chd', 'ps1'],
        ['Final Fantasy VII.PBP', 'ps1'],
    ])('stages %s as a %s ROM', async (name, platform) => {
        const result = await staging.stage(await file(name));

        expect(result).toMatchObject({
            ok: true,
            file: { name, kind: 'rom', platform },
        });
    });

    it('stages a .sav file as a save', async () => {
        const result = await staging.stage(await file('Tetris.sav'));

        expect(result).toMatchObject({ ok: true, file: { kind: 'save' } });
    });

    it('suggests the save that sits next to the ROM', async () => {
        await file('Pokemon Emerald.sav', 'save-bytes');

        const result = await staging.stage(await file('Pokemon Emerald.gba'));

        expect(result).toMatchObject({
            ok: true,
            suggestedSave: { name: 'Pokemon Emerald.sav', kind: 'save' },
        });
    });

    it('rejects unsupported file types', async () => {
        expect(await staging.stage(await file('game.zip'))).toEqual({
            ok: false,
            reason: 'unsupported',
        });
    });

    it('rejects a file of the wrong kind for the dialog', async () => {
        expect(await staging.stage(await file('Tetris.gb'), 'save')).toEqual({
            ok: false,
            reason: 'unsupported',
        });
    });

    it('rejects empty and oversized files', async () => {
        expect(await staging.stage(await file('Empty.gb', ''))).toEqual({
            ok: false,
            reason: 'empty',
        });
        expect(
            await staging.stage(
                await file('Huge.gba', Buffer.alloc(MAX_ROM_BYTES.gba + 1))
            )
        ).toEqual({ ok: false, reason: 'too-large' });
        expect(
            await staging.stage(
                await file('Huge.sav', Buffer.alloc(MAX_SAVE_BYTES + 1))
            )
        ).toEqual({ ok: false, reason: 'too-large' });
    });

    it('rejects folders, missing files and relative paths', async () => {
        await mkdir(path.join(dir, 'Folder.gba'));

        for (const filePath of [
            path.join(dir, 'Folder.gba'),
            path.join(dir, 'Missing.gba'),
            'relative/Tetris.gb',
        ]) {
            expect(await staging.stage(filePath)).toEqual({
                ok: false,
                reason: 'not-a-file',
            });
        }
        // The system error is logged to help diagnose access problems
        expect(console.warn).toHaveBeenCalledWith(
            expect.stringContaining('Missing.gba: ENOENT')
        );
    });

    it('resolves tokens by kind until they are released', async () => {
        const romPath = await file('Tetris.gb');
        const result = await staging.stage(romPath);
        if (!result.ok) {
            throw new Error('expected the ROM to be staged');
        }
        const { token } = result.file;

        expect(staging.get(token, 'rom')).toEqual({
            path: romPath,
            kind: 'rom',
            platform: 'gb',
        });
        expect(staging.get(token, 'save')).toBeUndefined();
        expect(staging.get(42, 'rom')).toBeUndefined();

        staging.release(token, undefined);
        expect(staging.get(token, 'rom')).toBeUndefined();
    });

    describe('PlayStation', () => {
        it('stages a cue sheet whose tracks sit next to it', async () => {
            await file('Track 1.bin', 'data');
            await file('Track 2.bin', 'audio');
            const cue = await file(
                'Vagrant Story.cue',
                'FILE "Track 1.bin" BINARY\nFILE "Track 2.bin" BINARY\n'
            );

            expect(await staging.stage(cue)).toMatchObject({
                ok: true,
                file: {
                    name: 'Vagrant Story.cue',
                    kind: 'rom',
                    platform: 'ps1',
                },
            });
        });

        it('rejects a cue sheet with missing or empty tracks', async () => {
            await file('Track 1.bin', 'data');
            await file('Empty.bin', '');
            const missing = await file(
                'Missing.cue',
                'FILE "Track 1.bin" BINARY\nFILE "Track 2.bin" BINARY\n'
            );
            const empty = await file('Empty.cue', 'FILE "Empty.bin" BINARY\n');

            expect(await staging.stage(missing)).toEqual({
                ok: false,
                reason: 'missing-tracks',
            });
            expect(await staging.stage(empty)).toEqual({
                ok: false,
                reason: 'missing-tracks',
            });
        });

        it("says so when macOS doesn't let GuttyOS read the tracks", async () => {
            // Like a .bin in Downloads: it shows up but can't be opened
            const track = await file('Track 1.bin', 'data');
            await chmod(track, 0o000);
            const cue = await file(
                'Digimon.cue',
                'FILE "Track 1.bin" BINARY\n'
            );

            expect(await staging.stage(cue)).toEqual({
                ok: false,
                reason: 'tracks-blocked',
            });
        });

        it('rejects a cue sheet with tracks in other folders', async () => {
            await mkdir(path.join(dir, 'disc'));
            await file('disc/Track 1.bin', 'data');
            const cue = await file(
                'Game.cue',
                'FILE "disc/Track 1.bin" BINARY\n'
            );

            expect(await staging.stage(cue)).toEqual({
                ok: false,
                reason: 'unsupported',
            });
        });

        it('allows discs much larger than a cartridge', async () => {
            const disc = await file(
                'Big.chd',
                Buffer.alloc(MAX_ROM_BYTES.gba + 1)
            );

            expect(await staging.stage(disc)).toMatchObject({ ok: true });
        });

        it('suggests no .sav for a disc', async () => {
            await file('Crash Bandicoot.sav', 'save-bytes');

            const result = await staging.stage(
                await file('Crash Bandicoot.chd')
            );

            expect(result).toMatchObject({ ok: true });
            expect(result).not.toHaveProperty('suggestedSave');
        });
    });
});
