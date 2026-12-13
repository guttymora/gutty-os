import {
    chmod,
    mkdtemp,
    readFile,
    rm,
    stat,
    writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
    getDuckStationSettingsPath,
    getLibraryValues,
    updateIni,
    writeDuckStationSettings,
} from './duckstation-settings';
import { EmulatorSetupNeededError } from './errors';

const VALUES = getLibraryValues(
    '/Users/player/gutty-os/saves/ps1',
    '/Users/player/gutty-os/states/ps1'
);

describe('getDuckStationSettingsPath', () => {
    it('is in DuckStation’s Application Support folder', () => {
        expect(getDuckStationSettingsPath('/Users/player')).toBe(
            '/Users/player/Library/Application Support/DuckStation/settings.ini'
        );
    });
});

describe('getLibraryValues', () => {
    it('uses one memory card per game file and the library folders', () => {
        expect(VALUES).toEqual({
            MemoryCards: {
                Directory: '/Users/player/gutty-os/saves/ps1',
                Card1Type: 'PerGameFileTitle',
                Card2Type: 'None',
            },
            Folders: { SaveStates: '/Users/player/gutty-os/states/ps1' },
        });
    });
});

describe('updateIni', () => {
    it('replaces existing keys and keeps everything else', () => {
        const ini = [
            '[Main]',
            'SettingsVersion = 3',
            '',
            '[MemoryCards]',
            'Card1Type = PerGameTitle',
            'Directory = memcards',
            'UsePlaylistTitle = true',
            '',
        ].join('\n');

        expect(
            updateIni(ini, {
                MemoryCards: { Directory: '/lib/saves', Card1Type: 'Shared' },
            })
        ).toBe(
            [
                '[Main]',
                'SettingsVersion = 3',
                '',
                '[MemoryCards]',
                'Card1Type = Shared',
                'Directory = /lib/saves',
                'UsePlaylistTitle = true',
                '',
            ].join('\n')
        );
    });

    it('adds missing keys after the last line of their section', () => {
        const ini = '[Folders]\nCovers = covers\n\n[Main]\nTheme = dark\n';

        expect(updateIni(ini, { Folders: { SaveStates: '/lib/states' } })).toBe(
            '[Folders]\nCovers = covers\nSaveStates = /lib/states\n\n[Main]\nTheme = dark\n'
        );
    });

    it('adds missing sections at the end', () => {
        expect(updateIni('[Main]\nTheme = dark\n', VALUES)).toBe(
            [
                '[Main]',
                'Theme = dark',
                '',
                '[MemoryCards]',
                'Directory = /Users/player/gutty-os/saves/ps1',
                'Card1Type = PerGameFileTitle',
                'Card2Type = None',
                '',
                '[Folders]',
                'SaveStates = /Users/player/gutty-os/states/ps1',
                '',
            ].join('\n')
        );
    });

    it('matches sections and keys regardless of case and spacing', () => {
        expect(
            updateIni('[memorycards]\n  directory=memcards\n', {
                MemoryCards: { Directory: '/lib' },
            })
        ).toBe('[memorycards]\nDirectory = /lib\n');
    });

    it('keeps Windows line endings and comments', () => {
        expect(
            updateIni('; comment\r\n[Folders]\r\nSaveStates = x\r\n', {
                Folders: { SaveStates: '/lib' },
            })
        ).toBe('; comment\r\n[Folders]\r\nSaveStates = /lib\r\n');
    });
});

describe('writeDuckStationSettings', () => {
    let dir: string;
    let settingsPath: string;

    beforeEach(async () => {
        dir = await mkdtemp(path.join(tmpdir(), 'gutty-os-test-'));
        settingsPath = path.join(dir, 'settings.ini');
    });

    afterEach(async () => {
        await rm(dir, { recursive: true, force: true });
    });

    it('asks for DuckStation’s first-run setup when it has no settings', async () => {
        await expect(
            writeDuckStationSettings(settingsPath, VALUES)
        ).rejects.toBeInstanceOf(EmulatorSetupNeededError);
        await expect(stat(settingsPath)).rejects.toThrow();
    });

    it('writes the library folders into the existing settings', async () => {
        await writeFile(settingsPath, '[Main]\nSettingsVersion = 3\n');

        await writeDuckStationSettings(settingsPath, VALUES);

        expect(await readFile(settingsPath, 'utf8')).toBe(
            updateIni('[Main]\nSettingsVersion = 3\n', VALUES)
        );
    });

    it('keeps the settings file private', async () => {
        await writeFile(settingsPath, '[Main]\n');
        await chmod(settingsPath, 0o600);

        await writeDuckStationSettings(settingsPath, VALUES);

        expect((await stat(settingsPath)).mode & 0o777).toBe(0o600);
    });

    it('leaves the file alone when it already points at the library', async () => {
        const ini = updateIni('[Main]\n', VALUES);
        await writeFile(settingsPath, ini);
        const before = await stat(settingsPath);

        await writeDuckStationSettings(settingsPath, VALUES);

        expect((await stat(settingsPath)).mtimeMs).toBe(before.mtimeMs);
        expect(await readFile(settingsPath, 'utf8')).toBe(ini);
    });
});
