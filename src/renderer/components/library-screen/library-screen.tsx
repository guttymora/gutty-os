import { useMemo, useState } from 'react';

import { AddGameDialog } from '@components/add-game-dialog/add-game-dialog';
import { ButtonHints } from '@components/button-hints/button-hints';
import { DeleteGameDialog } from '@components/delete-game-dialog/delete-game-dialog';
import { EditGameDialog } from '@components/edit-game-dialog/edit-game-dialog';
import { GameDetails } from '@components/game-details/game-details';
import { GameList } from '@components/game-list/game-list';
import { PlatformSidebar } from '@components/platform-sidebar/platform-sidebar';
import { SearchDialog } from '@components/search-dialog/search-dialog';
import { CONTROLS } from '@data/controls';
import { getExtensions, type PlatformFilter, PLATFORMS } from '@data/platforms';
import { useKeyPress } from '@hooks/use-key-press';
import type { Game } from '@shared/game';
import { type LibraryStatus, useLibraryStore } from '@stores/library-store';
import { useUiStore } from '@stores/ui-store';
import { filterGames } from '@utils/games';

import { getLaunchErrorMessage } from './launch-messages';
import styles from './library-screen.module.css';

const EMPTY_MESSAGES: Record<LibraryStatus, string> = {
    loading: 'Loading games…',
    ready: 'No games yet',
    error: "Couldn't load your games",
};

/**
 * Enter on a focused control other than a game row (e.g. "Add a game")
 * presses that control instead of playing
 */
const isEnterOnOtherControl = ({ key, target }: KeyboardEvent) =>
    key === 'Enter' &&
    target instanceof Element &&
    target.closest('button, a, input, select, textarea') !== null &&
    target.closest('[data-game-id]') === null;

type LibraryScreenProps = {
    games: Game[];
    status?: LibraryStatus;
    /** False while something covers the library (splash, options) */
    isActive?: boolean;
};

export const LibraryScreen = ({
    games,
    status = 'ready',
    isActive = true,
}: LibraryScreenProps) => {
    const [platform, setPlatform] = useState<PlatformFilter>('all');
    const [selectedId, setSelectedId] = useState<string>();
    const openOptions = useUiStore((state) => state.openOptions);
    const isAddGameOpen = useUiStore((state) => state.isAddGameOpen);
    const openAddGame = useUiStore((state) => state.openAddGame);
    const isSearchOpen = useUiStore((state) => state.isSearchOpen);
    const openSearch = useUiStore((state) => state.openSearch);
    const isEditGameOpen = useUiStore((state) => state.isEditGameOpen);
    const openEditGame = useUiStore((state) => state.openEditGame);
    const isDeleteGameOpen = useUiStore((state) => state.isDeleteGameOpen);
    const playingId = useLibraryStore((state) => state.playingId);
    const launchGame = useLibraryStore((state) => state.launchGame);
    const [error, setError] = useState<string>();

    const visibleGames = useMemo(
        () => filterGames(games, platform),
        [games, platform]
    );
    // Fall back to the first game when the selection isn't in this platform
    const selectedGame =
        visibleGames.find((game) => game.id === selectedId) ?? visibleGames[0];

    const playingGame = games.find((game) => game.id === playingId);

    const play = async () => {
        if (!selectedGame) {
            return;
        }
        setError(undefined);
        const result = await launchGame(selectedGame.id);
        if (!result.ok) {
            setError(
                getLaunchErrorMessage(
                    result.reason,
                    PLATFORMS[selectedGame.platform].emulator
                )
            );
        }
    };

    // Library shortcuts are off while a dialog covers it or a game runs
    const acceptsInput =
        isActive &&
        !isAddGameOpen &&
        !isSearchOpen &&
        !isEditGameOpen &&
        !isDeleteGameOpen &&
        !playingId;

    // A plays the selected game
    useKeyPress(CONTROLS.a.keys, () => void play(), {
        enabled: acceptsInput && selectedGame !== undefined,
        skip: isEnterOnOtherControl,
    });

    // X searches every platform
    useKeyPress(CONTROLS.x.keys, openSearch, { enabled: acceptsInput });

    const edit = () => {
        // Keep it selected: a new name can move it in the list
        setSelectedId(selectedGame?.id);
        setError(undefined);
        openEditGame();
    };

    // E edits the selected game: name, cover and rating, or deletes it
    useKeyPress(CONTROLS.edit.keys, edit, {
        enabled: acceptsInput && selectedGame !== undefined,
    });

    const select = (id: string) => {
        setError(undefined);
        setSelectedId(id);
    };

    // Show a game, switching to "All Games" if it's filtered out
    const showGame = (game: Game) => {
        if (platform !== 'all' && platform !== game.platform) {
            setPlatform('all');
        }
        setSelectedId(game.id);
    };

    // Select the game that takes the deleted one's place in the list
    const handleDeleted = (deleted: Game, incomplete: boolean) => {
        const index = visibleGames.findIndex(({ id }) => id === deleted.id);
        setSelectedId((visibleGames[index + 1] ?? visibleGames[index - 1])?.id);
        if (incomplete) {
            setError(
                `${deleted.title} was deleted, but some of its files are still in your library folder`
            );
        }
    };

    return (
        <div className={styles.library}>
            <PlatformSidebar selected={platform} onSelect={setPlatform} />
            <GameList
                games={visibleGames}
                emptyMessage={EMPTY_MESSAGES[status]}
                selectedId={selectedGame?.id}
                onSelect={select}
                onAddGame={openAddGame}
                addGameHint={getExtensions(platform)}
            />
            {selectedGame ? (
                <GameDetails game={selectedGame} />
            ) : (
                <div aria-hidden="true" />
            )}
            <div className={styles.hints}>
                {error && (
                    <p className={styles.error} role="alert">
                        {error}
                    </p>
                )}
                <ButtonHints
                    onPress={{
                        a: selectedGame ? () => void play() : undefined,
                        x: openSearch,
                        edit: selectedGame ? edit : undefined,
                        options: openOptions,
                    }}
                />
            </div>
            {playingId && (
                <div className={styles.playing} role="status">
                    <p className={styles.playingTitle}>
                        Playing {playingGame?.title ?? 'a game'}
                    </p>
                    <p className={styles.playingHint}>Quit mGBA to come back</p>
                </div>
            )}
            {isAddGameOpen && (
                <AddGameDialog
                    platform={platform === 'all' ? undefined : platform}
                    onAdded={showGame}
                />
            )}
            {isSearchOpen && <SearchDialog games={games} onOpen={showGame} />}
            {isEditGameOpen && selectedGame && (
                <EditGameDialog key={selectedGame.id} game={selectedGame} />
            )}
            {isDeleteGameOpen && selectedGame && (
                <DeleteGameDialog
                    game={selectedGame}
                    onDeleted={(incomplete) =>
                        handleDeleted(selectedGame, incomplete)
                    }
                />
            )}
        </div>
    );
};
