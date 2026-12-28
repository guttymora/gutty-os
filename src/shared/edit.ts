import type { Game } from './game';

export const MAX_RATING = 5;

export const MAX_TITLE_LENGTH = 100;

/**
 * A game name typed by the user, trimmed. Undefined when it can't be used;
 * an empty one is valid and means "use the file's name".
 */
export const parseTitle = (value: unknown): string | undefined => {
    if (typeof value !== 'string') {
        return undefined;
    }
    const title = value.trim();
    return title.length <= MAX_TITLE_LENGTH ? title : undefined;
};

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
    | 'invalid-title'
    | 'failed';

/** A change to one game; the renderer gets the game as it is now */
export type EditResult =
    { ok: true; game: Game } | { ok: false; reason: EditErrorReason };

export type DeleteErrorReason =
    | 'game-not-found'
    /** A game is running or being added, or the library is moving */
    | 'busy'
    /** The game's file couldn't be moved to the Trash; nothing changed */
    | 'failed';

export type DeleteResult =
    | {
          ok: true;
          /** Something of the game stayed in the library folder */
          incomplete: boolean;
      }
    | { ok: false; reason: DeleteErrorReason };
