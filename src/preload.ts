// See the Electron documentation for details on how to use preload scripts:
// https://www.electronjs.org/docs/latest/tutorial/process-model#preload-scripts
import {
    contextBridge,
    ipcRenderer,
    type IpcRendererEvent,
    webUtils,
} from 'electron';

import type { DeleteResult, EditResult } from '@shared/edit';
import type { Game, Platform } from '@shared/game';
import type { ImportFileKind, ImportResult, StageResult } from '@shared/import';
import { IpcChannels, IpcEvents } from '@shared/ipc-channels';
import type { LaunchResult } from '@shared/launch';
import type {
    ChooseFolderResult,
    LibraryLocation,
    MoveLibraryProgress,
    MoveLibraryResult,
} from '@shared/library-location';

const bridgeAPI = {
    platform: process.platform,
    minimizeWindow: () => ipcRenderer.send(IpcChannels.WINDOW_MINIMIZE),
    toggleMaximizeWindow: () =>
        ipcRenderer.send(IpcChannels.WINDOW_TOGGLE_MAXIMIZE),
    closeWindow: () => ipcRenderer.send(IpcChannels.WINDOW_CLOSE),
    getGames: (): Promise<Game[]> =>
        ipcRenderer.invoke(IpcChannels.LIBRARY_GET_GAMES),
    /**
     * Stages a file dropped on the window. The path is resolved here, in the
     * preload, so the renderer code never handles file paths.
     */
    stageDroppedFile: (file: File): Promise<StageResult> =>
        ipcRenderer.invoke(
            IpcChannels.IMPORT_STAGE_FILE,
            webUtils.getPathForFile(file)
        ),
    chooseImportFile: (
        kind: ImportFileKind,
        platform?: Platform
    ): Promise<StageResult> =>
        ipcRenderer.invoke(IpcChannels.IMPORT_CHOOSE_FILE, kind, platform),
    /** Without a title the game is named after its file */
    importGame: (
        romToken: string,
        saveToken?: string,
        title?: string
    ): Promise<ImportResult> =>
        ipcRenderer.invoke(IpcChannels.IMPORT_GAME, {
            romToken,
            saveToken,
            title,
        }),
    setRating: (id: string, rating: number): Promise<EditResult> =>
        ipcRenderer.invoke(IpcChannels.GAME_SET_RATING, id, rating),
    /** An empty title goes back to the file's name */
    setTitle: (id: string, title: string): Promise<EditResult> =>
        ipcRenderer.invoke(IpcChannels.GAME_SET_TITLE, id, title),
    chooseCover: (id: string): Promise<EditResult> =>
        ipcRenderer.invoke(IpcChannels.GAME_CHOOSE_COVER, id),
    /** Like stageDroppedFile, the image path is resolved here */
    setDroppedCover: (id: string, file: File): Promise<EditResult> =>
        ipcRenderer.invoke(
            IpcChannels.GAME_SET_DROPPED_COVER,
            id,
            webUtils.getPathForFile(file)
        ),
    removeCover: (id: string): Promise<EditResult> =>
        ipcRenderer.invoke(IpcChannels.GAME_REMOVE_COVER, id),
    /** Moves the game to the Trash, with its saves and stats if asked */
    deleteGame: (id: string, deleteData: boolean): Promise<DeleteResult> =>
        ipcRenderer.invoke(IpcChannels.GAME_DELETE, id, deleteData),
    launchGame: (id: string): Promise<LaunchResult> =>
        ipcRenderer.invoke(IpcChannels.GAME_LAUNCH, id),
    /**
     * Follows the emulator quitting; returns a function that stops listening.
     * The game is undefined when its stats couldn't be saved.
     */
    onGameExited: (callback: (game: Game | undefined) => void) => {
        const listener = (_event: IpcRendererEvent, game: Game | undefined) =>
            callback(game);
        ipcRenderer.on(IpcEvents.GAME_EXITED, listener);

        return () => {
            ipcRenderer.removeListener(IpcEvents.GAME_EXITED, listener);
        };
    },
    getLibraryLocation: (): Promise<LibraryLocation | undefined> =>
        ipcRenderer.invoke(IpcChannels.LIBRARY_GET_LOCATION),
    chooseLibraryFolder: (): Promise<ChooseFolderResult> =>
        ipcRenderer.invoke(IpcChannels.LIBRARY_CHOOSE_FOLDER),
    moveLibrary: (folderToken: string): Promise<MoveLibraryResult> =>
        ipcRenderer.invoke(IpcChannels.LIBRARY_MOVE, folderToken),
    /** Follows a library move; returns a function that stops listening */
    onLibraryMoveProgress: (
        callback: (progress: MoveLibraryProgress) => void
    ) => {
        const listener = (
            _event: IpcRendererEvent,
            progress: MoveLibraryProgress
        ) => callback(progress);
        ipcRenderer.on(IpcEvents.LIBRARY_MOVE_PROGRESS, listener);

        return () => {
            ipcRenderer.removeListener(
                IpcEvents.LIBRARY_MOVE_PROGRESS,
                listener
            );
        };
    },
};

export type BridgeAPI = typeof bridgeAPI;

declare global {
    interface Window {
        bridgeAPI: BridgeAPI;
    }
}

contextBridge.exposeInMainWorld('bridgeAPI', bridgeAPI);
