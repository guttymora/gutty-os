/** Game Boy platforms run on mGBA, PlayStation on DuckStation */
export const PLATFORM_IDS = ['gb', 'gbc', 'gba', 'ps1'] as const;

export type Platform = (typeof PLATFORM_IDS)[number];

/**
 * A game as the renderer sees it. File paths never leave the main process:
 * the renderer identifies games by `id` only.
 */
export type Game = {
    /** SHA-1 of the ROM file */
    id: string;
    title: string;
    platform: Platform;
    /** The user's cover image (a gutty-cover:// URL), if it has one */
    coverUrl?: string;
    releaseYear?: number;
    publisher?: string;
    description?: string;
    /** 0 to 5 stars */
    rating: number;
    playTimeMinutes: number;
    isFavorite: boolean;
    /** ISO 8601 timestamp */
    addedAt: string;
    /** ISO 8601 timestamp */
    lastPlayedAt?: string;
};
