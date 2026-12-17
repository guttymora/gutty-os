import { type DragEvent, useId, useState } from 'react';

import { GameCover } from '@components/game-cover/game-cover';
import { RatingInput } from '@components/rating-input/rating-input';
import { PLATFORMS } from '@data/platforms';
import { useKeyPress } from '@hooks/use-key-press';
import {
    type EditErrorReason,
    type EditResult,
    MAX_RATING,
} from '@shared/edit';
import type { Game } from '@shared/game';
import { useLibraryStore } from '@stores/library-store';
import { useUiStore } from '@stores/ui-store';

import styles from './edit-game-dialog.module.css';

const CLOSE_KEYS = ['Escape'];
const RATE_KEYS = ['ArrowLeft', 'ArrowRight'];

const IMAGE_RULES = 'Use a .png, .jpg or .webp image up to 10 MB';

export const EDIT_ERROR_MESSAGES: Record<
    Exclude<EditErrorReason, 'cancelled'>,
    string
> = {
    unsupported: IMAGE_RULES,
    'too-large': IMAGE_RULES,
    'not-a-file': "That image can't be read",
    'game-not-found': "This game isn't in your library anymore",
    busy: 'Your library is busy. Try again in a moment',
    'invalid-rating': 'Pick 0 to 5 stars',
    failed: "Couldn't save the change",
};

type EditGameDialogProps = {
    game: Game;
};

/**
 * Cover and rating of one game. Changes are saved as they're made, so there
 * is no Save button.
 */
export const EditGameDialog = ({ game }: EditGameDialogProps) => {
    const closeEditGame = useUiStore((state) => state.closeEditGame);
    const updateGame = useLibraryStore((state) => state.updateGame);
    const [rating, setRating] = useState(game.rating);
    const [error, setError] = useState<string>();
    const [isDragOver, setIsDragOver] = useState(false);
    const titleId = useId();
    const ratingId = useId();

    useKeyPress(CLOSE_KEYS, closeEditGame);

    const apply = (result: EditResult) => {
        if (result.ok) {
            updateGame(result.game);
            setRating(result.game.rating);
        } else if (result.reason !== 'cancelled') {
            setError(EDIT_ERROR_MESSAGES[result.reason]);
        }
        return result.ok;
    };

    const run = async (edit: () => Promise<EditResult>) => {
        setError(undefined);
        try {
            return apply(await edit());
        } catch (cause) {
            console.error('Could not edit the game:', cause);
            return apply({ ok: false, reason: 'failed' });
        }
    };

    const rate = async (next: number) => {
        // Shown right away; put back if it couldn't be saved
        setRating(next);
        const saved = await run(() =>
            window.bridgeAPI.setRating(game.id, next)
        );
        if (!saved) {
            setRating(game.rating);
        }
    };

    // ← and → take a star away or add one
    useKeyPress(RATE_KEYS, ({ key }) => {
        const next = Math.min(
            MAX_RATING,
            Math.max(0, rating + (key === 'ArrowRight' ? 1 : -1))
        );
        if (next !== rating) {
            void rate(next);
        }
    });

    const handleDrop = (event: DragEvent) => {
        event.preventDefault();
        setIsDragOver(false);
        const files = Array.from(event.dataTransfer.files);
        if (files.length !== 1) {
            setError('Drop one image');
            return;
        }
        void run(() => window.bridgeAPI.setDroppedCover(game.id, files[0]));
    };

    return (
        <div className={styles.backdrop} onClick={closeEditGame}>
            <section
                className={styles.dialog}
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                onClick={(event) => event.stopPropagation()}
            >
                <header className={styles.header}>
                    <h2 id={titleId} className={styles.title}>
                        Edit game
                    </h2>
                    <button
                        type="button"
                        className={styles.close}
                        onClick={closeEditGame}
                    >
                        Close
                    </button>
                </header>
                <p className={styles.game}>
                    <span className={styles.gameTitle}>{game.title}</span>
                    <span className={styles.badge}>
                        {PLATFORMS[game.platform].label}
                    </span>
                </p>

                <div className={styles.section}>
                    <h3 className={styles.label}>Cover</h3>
                    <div className={styles.coverRow}>
                        <div className={styles.preview}>
                            <GameCover game={game} size="large" />
                        </div>
                        <div
                            className={styles.dropZone}
                            data-drag-over={isDragOver}
                            onDragOver={(event) => {
                                event.preventDefault();
                                setIsDragOver(true);
                            }}
                            onDragLeave={() => setIsDragOver(false)}
                            onDrop={handleDrop}
                        >
                            <p>Drop an image here</p>
                            <div className={styles.actions}>
                                <button
                                    type="button"
                                    className={styles.button}
                                    onClick={() =>
                                        void run(() =>
                                            window.bridgeAPI.chooseCover(
                                                game.id
                                            )
                                        )
                                    }
                                >
                                    Choose…
                                </button>
                                {game.coverUrl && (
                                    <button
                                        type="button"
                                        className={styles.button}
                                        onClick={() =>
                                            void run(() =>
                                                window.bridgeAPI.removeCover(
                                                    game.id
                                                )
                                            )
                                        }
                                    >
                                        Remove
                                    </button>
                                )}
                            </div>
                            <p className={styles.hint}>.png · .jpg · .webp</p>
                        </div>
                    </div>
                </div>

                <div className={styles.section}>
                    <h3 id={ratingId} className={styles.label}>
                        Rating
                    </h3>
                    <div className={styles.ratingRow}>
                        <RatingInput
                            rating={rating}
                            onChange={(next) => void rate(next)}
                            labelledBy={ratingId}
                        />
                        <span className={styles.ratingText}>
                            {rating === 0
                                ? 'Not rated'
                                : `${rating} of ${MAX_RATING}`}
                        </span>
                    </div>
                    <p className={styles.hint}>
                        ← → to rate · pick the same star again to clear it
                    </p>
                </div>

                {error && (
                    <p className={styles.error} role="alert">
                        {error}
                    </p>
                )}

                <p className={styles.note}>
                    Changes are saved right away. The image is copied into
                    covers/ in your library.
                </p>
            </section>
        </div>
    );
};
