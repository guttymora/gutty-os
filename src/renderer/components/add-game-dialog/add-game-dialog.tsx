import { type DragEvent, type KeyboardEvent, useId, useState } from 'react';

import { getExtensions, PLATFORMS } from '@data/platforms';
import { useKeyPress } from '@hooks/use-key-press';
import { MAX_TITLE_LENGTH } from '@shared/edit';
import type { Game, Platform } from '@shared/game';
import type { ImportFileKind, StagedFile, StageResult } from '@shared/import';
import { useLibraryStore } from '@stores/library-store';
import { useUiStore } from '@stores/ui-store';

import styles from './add-game-dialog.module.css';
import {
    IMPORT_ERROR_MESSAGES,
    IMPORT_WARNING_MESSAGES,
    MULTIPLE_GAMES_MESSAGE,
    STAGE_ERROR_MESSAGES,
} from './import-messages';

type Message = { tone: 'info' | 'error'; text: string };

type StagedResult = Extract<StageResult, { ok: true }>;

type FileSlotProps = {
    label: string;
    placeholder: string;
    file?: StagedFile;
    onChoose: () => void;
    onClear: () => void;
};

const FileSlot = ({
    label,
    placeholder,
    file,
    onChoose,
    onClear,
}: FileSlotProps) => (
    <div className={styles.slot} data-filled={Boolean(file)}>
        <span className={styles.slotLabel}>{label}</span>
        {file ? (
            <div className={styles.file}>
                <span className={styles.fileName}>{file.name}</span>
                {file.platform && (
                    <span className={styles.badge}>
                        {PLATFORMS[file.platform].shortLabel}
                    </span>
                )}
                <button
                    type="button"
                    className={styles.clear}
                    aria-label={`Remove ${label}`}
                    onClick={onClear}
                >
                    ×
                </button>
            </div>
        ) : (
            <div className={styles.file}>
                <span className={styles.placeholder}>{placeholder}</span>
                <button
                    type="button"
                    className={styles.choose}
                    aria-label={`Choose ${label}`}
                    onClick={onChoose}
                >
                    Choose…
                </button>
            </div>
        )}
    </div>
);

const CLOSE_KEYS = ['Escape'];

/** "Tetris.gb" -> "Tetris", the name a game gets by default */
const withoutExtension = (fileName: string) => fileName.replace(/\.[^.]+$/, '');

type AddGameDialogProps = {
    /** Limits the ROM file dialog to one platform */
    platform?: Platform;
    /** Called after a game was added cleanly (the dialog closes) */
    onAdded?: (game: Game) => void;
};

/**
 * A .cue dropped with its .bin tracks: the tracks only come along so macOS
 * lets GuttyOS read them, the .cue is the game.
 */
const withoutDiscTracks = (files: File[]) =>
    files.some((file) => file.name.toLowerCase().endsWith('.cue'))
        ? files.filter((file) => !file.name.toLowerCase().endsWith('.bin'))
        : files;

export const AddGameDialog = ({ platform, onAdded }: AddGameDialogProps) => {
    const addGame = useLibraryStore((state) => state.addGame);
    const closeAddGame = useUiStore((state) => state.closeAddGame);
    const [rom, setRom] = useState<StagedFile>();
    const [save, setSave] = useState<StagedFile>();
    const [title, setTitle] = useState('');
    const titleInputId = useId();
    const [message, setMessage] = useState<Message>();
    const [isDragOver, setIsDragOver] = useState(false);
    const [isImporting, setIsImporting] = useState(false);

    // Registered while the dialog is open, removed when it closes
    useKeyPress(CLOSE_KEYS, closeAddGame, { allowWhileTyping: true });

    // PlayStation games keep their saves on memory cards, not .sav files
    const takesSaveFile = rom?.platform
        ? PLATFORMS[rom.platform].takesSaveFile
        : true;

    const showStageError = (result: StageResult) => {
        if (!result.ok && result.reason !== 'cancelled') {
            setMessage({
                tone: 'error',
                text: STAGE_ERROR_MESSAGES[result.reason],
            });
        }
    };

    // A typed name belongs to the ROM it was typed for
    const chooseRom = (file?: StagedFile) => {
        setRom(file);
        setTitle('');
    };

    const applyStagedRom = (result: StagedResult, keepSave: boolean) => {
        chooseRom(result.file);
        // Pick up the save found next to the ROM, unless one was given
        if (!keepSave && result.suggestedSave) {
            setSave(result.suggestedSave);
        }
    };

    const choose = async (kind: ImportFileKind) => {
        setMessage(undefined);
        const result = await window.bridgeAPI.chooseImportFile(
            kind,
            kind === 'rom' ? platform : undefined
        );
        showStageError(result);
        if (result.ok && kind === 'rom') {
            applyStagedRom(result, Boolean(save));
        } else if (result.ok) {
            setSave(result.file);
        }
    };

    const handleDragOver = (event: DragEvent) => {
        event.preventDefault();
        setIsDragOver(true);
    };

    const handleDrop = async (event: DragEvent) => {
        event.preventDefault();
        setIsDragOver(false);
        setMessage(undefined);
        const files = withoutDiscTracks(Array.from(event.dataTransfer.files));
        if (files.length === 0) {
            return;
        }
        if (files.length > 2) {
            setMessage({ tone: 'error', text: MULTIPLE_GAMES_MESSAGE });
            return;
        }

        const results = await Promise.all(
            files.map((file) => window.bridgeAPI.stageDroppedFile(file))
        );
        const failed = results.find((result) => !result.ok);
        if (failed) {
            showStageError(failed);
            return;
        }
        const staged = results.filter(
            (result): result is StagedResult => result.ok
        );
        const roms = staged.filter((result) => result.file.kind === 'rom');
        const saves = staged.filter((result) => result.file.kind === 'save');
        if (roms.length > 1 || saves.length > 1) {
            setMessage({ tone: 'error', text: MULTIPLE_GAMES_MESSAGE });
            return;
        }

        if (saves[0]) {
            setSave(saves[0].file);
        }
        if (roms[0]) {
            applyStagedRom(roms[0], Boolean(saves[0] ?? save));
        }
    };

    const importGame = async () => {
        if (!rom || isImporting) {
            return;
        }
        setIsImporting(true);
        setMessage(undefined);
        const result = await window.bridgeAPI.importGame(
            rom.token,
            takesSaveFile ? save?.token : undefined,
            title
        );
        setIsImporting(false);

        if (result.status === 'error') {
            setMessage({
                tone: 'error',
                text: IMPORT_ERROR_MESSAGES[result.reason],
            });
            return;
        }

        chooseRom(undefined);
        setSave(undefined);
        if (result.status === 'duplicate') {
            setMessage({
                tone: 'info',
                text: `${result.game.title} is already in your library`,
            });
            return;
        }

        addGame(result.game);
        if (result.warnings.length === 0) {
            closeAddGame();
            onAdded?.(result.game);
            return;
        }
        // Stay open so the user can read what went wrong
        setMessage({
            tone: 'info',
            text: [
                `Added ${result.game.title}`,
                ...result.warnings.map(
                    (warning) => IMPORT_WARNING_MESSAGES[warning]
                ),
            ].join('. '),
        });
    };

    // The name field handles its own Enter; shortcuts ignore typed keys
    const handleTitleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
            event.preventDefault();
            void importGame();
        }
    };

    return (
        <div className={styles.backdrop} onClick={closeAddGame}>
            <section
                className={styles.dialog}
                role="dialog"
                aria-modal="true"
                aria-labelledby="add-game-title"
                data-drag-over={isDragOver}
                onClick={(event) => event.stopPropagation()}
                onDragOver={handleDragOver}
                onDragLeave={() => setIsDragOver(false)}
                onDrop={handleDrop}
            >
                <header className={styles.header}>
                    <h2 id="add-game-title" className={styles.title}>
                        Add a game
                    </h2>
                    <button
                        type="button"
                        className={styles.close}
                        onClick={closeAddGame}
                    >
                        Close
                    </button>
                </header>
                <p className={styles.hint}>
                    Drop a ROM here, and its save file if you have one.
                </p>

                <FileSlot
                    label="ROM"
                    placeholder={getExtensions(platform ?? 'all')}
                    file={rom}
                    onChoose={() => choose('rom')}
                    onClear={() => chooseRom(undefined)}
                />
                {takesSaveFile && (
                    <FileSlot
                        label="Save (optional)"
                        placeholder=".sav"
                        file={save}
                        onChoose={() => choose('save')}
                        onClear={() => setSave(undefined)}
                    />
                )}

                {rom && (
                    <div className={styles.nameField}>
                        <label
                            htmlFor={titleInputId}
                            className={styles.slotLabel}
                        >
                            Name (optional)
                        </label>
                        <input
                            id={titleInputId}
                            className={styles.name}
                            type="text"
                            placeholder={withoutExtension(rom.name)}
                            maxLength={MAX_TITLE_LENGTH}
                            autoComplete="off"
                            spellCheck={false}
                            value={title}
                            onChange={(event) => setTitle(event.target.value)}
                            onKeyDown={handleTitleKeyDown}
                        />
                    </div>
                )}

                <button
                    type="button"
                    className={styles.add}
                    disabled={!rom || isImporting}
                    onClick={importGame}
                >
                    {isImporting ? 'Adding…' : 'Add game'}
                </button>

                {message?.text && (
                    <p
                        className={styles.message}
                        data-tone={message.tone}
                        role="status"
                    >
                        {message.text}
                    </p>
                )}

                <p className={styles.note}>
                    Files are moved into your GuttyOS library.
                </p>
            </section>
        </div>
    );
};
