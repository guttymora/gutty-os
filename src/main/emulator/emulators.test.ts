import { describe, expect, it } from 'vitest';

import { getDefaultSettings } from '../settings/settings';

import { getLaunchCommand } from './emulators';

const INPUT = {
    settings: getDefaultSettings('/Users/player'),
    romPath: '/Users/player/gutty-os/roms/gba/Golden Sun.gba',
    savesDir: '/Users/player/gutty-os/saves/gba',
    statesDir: '/Users/player/gutty-os/states/gba',
    baseEnv: { HOME: '/Users/player', PATH: '/usr/bin' },
    homeDir: '/Users/player',
};

describe('getLaunchCommand', () => {
    it.each(['gb', 'gbc', 'gba'] as const)(
        'starts the mGBA binary for %s games',
        (platform) => {
            expect(getLaunchCommand(platform, INPUT).command).toBe(
                '/Applications/mGBA.app/Contents/MacOS/mGBA'
            );
        }
    );

    it('points mGBA at the library saves and states, then the ROM', () => {
        expect(getLaunchCommand('gba', INPUT).args).toEqual([
            '-C',
            'savegamePath=/Users/player/gutty-os/saves/gba',
            '-C',
            'savestatePath=/Users/player/gutty-os/states/gba',
            '/Users/player/gutty-os/roms/gba/Golden Sun.gba',
        ]);
    });

    it('adds the configured env on top of the GuttyOS env', () => {
        expect(getLaunchCommand('gba', INPUT).env).toEqual({
            HOME: '/Users/player',
            PATH: '/usr/bin',
            SDL_JOYSTICK_MFI: '0',
        });
    });

    it('uses the configured app path and env', () => {
        const settings = {
            ...INPUT.settings,
            mgba: {
                appPath: '/Users/player/Apps/mGBA.app',
                env: { SDL_JOYSTICK_MFI: '1' },
            },
        };

        const command = getLaunchCommand('gb', { ...INPUT, settings });

        expect(command.command).toBe(
            '/Users/player/Apps/mGBA.app/Contents/MacOS/mGBA'
        );
        expect(command.env.SDL_JOYSTICK_MFI).toBe('1');
    });

    describe('PlayStation', () => {
        const PS1_INPUT = {
            ...INPUT,
            romPath: '/Users/player/gutty-os/roms/ps1/Vagrant Story.cue',
            savesDir: '/Users/player/gutty-os/saves/ps1',
            statesDir: '/Users/player/gutty-os/states/ps1',
        };

        it('starts DuckStation in batch mode with the game after --', () => {
            const command = getLaunchCommand('ps1', PS1_INPUT);

            expect(command.command).toBe(
                '/Applications/DuckStation.app/Contents/MacOS/DuckStation'
            );
            expect(command.args).toEqual([
                '-batch',
                '-fullscreen',
                '--',
                '/Users/player/gutty-os/roms/ps1/Vagrant Story.cue',
            ]);
        });

        it('uses the configured app path and env', () => {
            const settings = {
                ...INPUT.settings,
                duckstation: {
                    appPath: '/Volumes/SSD/duckstation/DuckStation.app',
                    env: { QT_SCALE_FACTOR: '1' },
                },
            };

            const command = getLaunchCommand('ps1', { ...PS1_INPUT, settings });

            expect(command.command).toBe(
                '/Volumes/SSD/duckstation/DuckStation.app/Contents/MacOS/DuckStation'
            );
            expect(command.env).toEqual({
                HOME: '/Users/player',
                PATH: '/usr/bin',
                QT_SCALE_FACTOR: '1',
            });
        });

        it('points DuckStation at the library before starting', () => {
            expect(getLaunchCommand('ps1', PS1_INPUT).prepare).toBeTypeOf(
                'function'
            );
            expect(getLaunchCommand('gba', INPUT).prepare).toBeUndefined();
        });
    });
});
