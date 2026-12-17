import type { IconName } from '@components/pixel-icon/icons';
import type { Platform } from '@shared/game';

export type PlatformFilter = Platform | 'all';

type PlatformInfo = {
    /** Sidebar label */
    label: string;
    /** Compact label for badges and details */
    shortLabel: string;
    icon: IconName;
    /** Emulator the platform's games run on, for messages */
    emulator: string;
    /** Game file types, for hints */
    extensions: string[];
    /** Whether a .sav file can be added with a game */
    takesSaveFile: boolean;
};

export const PLATFORMS: Record<Platform, PlatformInfo> = {
    gb: {
        label: 'Game Boy',
        shortLabel: 'GB',
        icon: 'gameBoy',
        emulator: 'mGBA',
        extensions: ['.gb'],
        takesSaveFile: true,
    },
    gbc: {
        label: 'GB Color',
        shortLabel: 'GBC',
        icon: 'gameBoyColor',
        emulator: 'mGBA',
        extensions: ['.gbc'],
        takesSaveFile: true,
    },
    gba: {
        label: 'GB Advance',
        shortLabel: 'GBA',
        icon: 'gameBoyAdvance',
        emulator: 'mGBA',
        extensions: ['.gba'],
        takesSaveFile: true,
    },
    ps1: {
        label: 'PlayStation',
        shortLabel: 'PS1',
        icon: 'playStation',
        emulator: 'DuckStation',
        extensions: ['.chd', '.pbp', '.cue'],
        takesSaveFile: false,
    },
};

/** Game file types for a platform, or for all of them */
export const getExtensions = (filter: PlatformFilter) =>
    (filter === 'all' ? (Object.keys(PLATFORMS) as Platform[]) : [filter])
        .flatMap((id) => PLATFORMS[id].extensions)
        .join(' · ');

export const PLATFORM_FILTERS: {
    id: PlatformFilter;
    label: string;
    icon: IconName;
}[] = [
    { id: 'all', label: 'All Games', icon: 'star' },
    ...(Object.keys(PLATFORMS) as Platform[]).map((id) => ({
        id,
        label: PLATFORMS[id].label,
        icon: PLATFORMS[id].icon,
    })),
];
