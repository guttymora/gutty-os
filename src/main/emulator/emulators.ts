import path from 'node:path';

import type { Platform } from '@shared/game';

import type { Settings } from '../settings/settings';

import {
    getDuckStationSettingsPath,
    getLibraryValues,
    writeDuckStationSettings,
} from './duckstation-settings';

export type EmulatorId = 'mgba' | 'duckstation';

/** The emulator each platform runs on */
export const EMULATOR_BY_PLATFORM: Record<Platform, EmulatorId> = {
    gb: 'mgba',
    gbc: 'mgba',
    gba: 'mgba',
    ps1: 'duckstation',
};

export type LaunchCommand = {
    /** Executable inside the .app bundle, started directly (not via `open`) */
    command: string;
    args: string[];
    env: NodeJS.ProcessEnv;
    /** Runs right before the emulator starts (e.g. to update its config) */
    prepare?: () => Promise<void>;
};

type CommandInput = {
    settings: Settings;
    romPath: string;
    /** Folders for this game's platform */
    savesDir: string;
    statesDir: string;
    /** Environment GuttyOS runs with */
    baseEnv: NodeJS.ProcessEnv;
    homeDir: string;
};

/**
 * mGBA looks for saves next to the ROM by default; the library keeps them in
 * saves/ and states/, so point it there. `-C` overrides aren't written to
 * mGBA's own config.
 */
const mgbaCommand = ({
    settings,
    romPath,
    savesDir,
    statesDir,
    baseEnv,
}: CommandInput): LaunchCommand => ({
    command: path.join(settings.mgba.appPath, 'Contents', 'MacOS', 'mGBA'),
    args: [
        '-C',
        `savegamePath=${savesDir}`,
        '-C',
        `savestatePath=${statesDir}`,
        romPath,
    ],
    env: { ...baseEnv, ...settings.mgba.env },
});

/**
 * DuckStation has no command line options for its folders, so its
 * settings.ini is pointed at the library before each game. `-batch` makes it
 * quit when the game is closed, so the session can end.
 */
const duckstationCommand = ({
    settings,
    romPath,
    savesDir,
    statesDir,
    baseEnv,
    homeDir,
}: CommandInput): LaunchCommand => ({
    command: path.join(
        settings.duckstation.appPath,
        'Contents',
        'MacOS',
        'DuckStation'
    ),
    // Everything after `--` is the game file
    args: ['-batch', '-fullscreen', '--', romPath],
    env: { ...baseEnv, ...settings.duckstation.env },
    prepare: () =>
        writeDuckStationSettings(
            getDuckStationSettingsPath(homeDir),
            getLibraryValues(savesDir, statesDir)
        ),
});

const COMMANDS: Record<EmulatorId, (input: CommandInput) => LaunchCommand> = {
    mgba: mgbaCommand,
    duckstation: duckstationCommand,
};

/** How to start the right emulator for a game */
export const getLaunchCommand = (platform: Platform, input: CommandInput) =>
    COMMANDS[EMULATOR_BY_PLATFORM[platform]](input);
