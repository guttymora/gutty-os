import type { Game } from './game';

export const MAX_RATING = 5;

/** Image types accepted as a game's cover */
export const COVER_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp'];

export type EditErrorReason =
    | 'cancelled'
    | 'game-not-found'
    /** The library is moving or unavailable */
    | 'busy'
    /** Not a .png, .jpg or .webp image */
    | 'unsupported'
    | 'too-large'
    | 'not-a-file'
    | 'invalid-rating'
    | 'failed';

/** A change to one game; the renderer gets the game as it is now */
export type EditResult =
    { ok: true; game: Game } | { ok: false; reason: EditErrorReason };
