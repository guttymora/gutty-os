import type { LaunchErrorReason } from '@shared/launch';

/** `emulator` is the name of the emulator the game runs on */
export const getLaunchErrorMessage = (
    reason: LaunchErrorReason,
    emulator: string
) =>
    ({
        'library-unavailable': "Your game library isn't available",
        'game-not-found': "This game's ROM wasn't found in your library",
        'emulator-not-found': `${emulator} was not found. Move it to Applications or check its path in settings.json`,
        'emulator-setup-needed': `Open ${emulator} once to finish its setup, then try again`,
        'already-playing': 'A game is already running',
        busy: 'Your library is being moved. Try again when it is done',
        failed: "Couldn't start the game",
    })[reason];
