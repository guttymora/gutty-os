export type LaunchErrorReason =
    | 'library-unavailable'
    | 'game-not-found'
    | 'emulator-not-found'
    /** The emulator has never been opened, so its first-run setup is pending */
    | 'emulator-setup-needed'
    | 'already-playing'
    /** The library is being moved */
    | 'busy'
    | 'failed';

export type LaunchResult =
    { ok: true } | { ok: false; reason: LaunchErrorReason };
