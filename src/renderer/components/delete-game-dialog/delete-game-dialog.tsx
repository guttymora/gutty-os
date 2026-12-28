import { useId, useState } from 'react';

import { PLATFORMS } from '@data/platforms';
import { useKeyPress } from '@hooks/use-key-press';
import type { DeleteErrorReason, DeleteResult } from '@shared/edit';
import type { Game } from '@shared/game';
import { useLibraryStore } from '@stores/library-store';
import { useUiStore } from '@stores/ui-store';

import styles from './delete-game-dialog.module.css';

const CANCEL_KEYS = ['Escape'];

const DELETE_ERROR_MESSAGES: Record<DeleteErrorReason, string> = {
    'game-not-found': "This game isn't in your library anymore",
    busy: 'Your library is busy. Try again in a moment',
    failed: "Couldn't move the game to the Trash. Nothing was deleted",
};

type DeleteGameDialogProps = {
    game: Game;
    /** `incomplete`: some of its files stayed in the library folder */
    onDeleted: (incomplete: boolean) => void;
};

/** Confirms moving a game to the Trash; saves and stats stay by default */
export const DeleteGameDialog = ({
    game,
    onDeleted,
}: DeleteGameDialogProps) => {
    const cancelDeleteGame = useUiStore((state) => state.cancelDeleteGame);
    const closeDeleteGame = useUiStore((state) => state.closeDeleteGame);
    const removeGame = useLibraryStore((state) => state.removeGame);
    const [deleteData, setDeleteData] = useState(false);
    const [isDeleting, setIsDeleting] = useState(false);
    const [error, setError] = useState<string>();
    const titleId = useId();
    const noteId = useId();

    const cancel = () => {
        if (!isDeleting) {
            cancelDeleteGame();
        }
    };

    useKeyPress(CANCEL_KEYS, cancel);

    const deleteGame = async () => {
        setError(undefined);
        setIsDeleting(true);
        let result: DeleteResult;
        try {
            result = await window.bridgeAPI.deleteGame(game.id, deleteData);
        } catch (cause) {
            console.error('Could not delete the game:', cause);
            result = { ok: false, reason: 'failed' };
        }
        setIsDeleting(false);
        if (!result.ok) {
            setError(DELETE_ERROR_MESSAGES[result.reason]);
            return;
        }
        // Close first, so the dialog never shows the next game
        closeDeleteGame();
        onDeleted(result.incomplete);
        removeGame(game.id);
    };

    return (
        <div className={styles.backdrop} onClick={cancel}>
            <section
                className={styles.dialog}
                role="alertdialog"
                aria-modal="true"
                aria-labelledby={titleId}
                aria-describedby={noteId}
                onClick={(event) => event.stopPropagation()}
            >
                <h2 id={titleId} className={styles.title}>
                    Delete game?
                </h2>
                <p className={styles.game}>
                    <span className={styles.gameTitle}>{game.title}</span>
                    <span className={styles.badge}>
                        {PLATFORMS[game.platform].label}
                    </span>
                </p>
                <p className={styles.text}>
                    The game&apos;s file goes to the Trash.
                </p>
                <label className={styles.option}>
                    <input
                        type="checkbox"
                        className={styles.checkbox}
                        checked={deleteData}
                        disabled={isDeleting}
                        onChange={(event) =>
                            setDeleteData(event.target.checked)
                        }
                    />
                    Also delete saves and progress
                </label>
                <p id={noteId} className={styles.note}>
                    {deleteData
                        ? 'Its save, save states, cover, rating and play time are deleted too.'
                        : 'Its save, cover, rating and play time are kept. They come back if you add the game again.'}
                </p>

                {error && (
                    <p className={styles.error} role="alert">
                        {error}
                    </p>
                )}

                <div className={styles.actions}>
                    <button
                        type="button"
                        className={styles.button}
                        // The safe choice, so Enter never deletes by accident
                        autoFocus
                        disabled={isDeleting}
                        onClick={cancel}
                    >
                        Cancel
                    </button>
                    <button
                        type="button"
                        className={`${styles.button} ${styles.danger}`}
                        disabled={isDeleting}
                        onClick={() => void deleteGame()}
                    >
                        {isDeleting ? 'Deleting…' : 'Delete game'}
                    </button>
                </div>
            </section>
        </div>
    );
};
