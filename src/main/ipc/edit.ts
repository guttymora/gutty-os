import { BrowserWindow, dialog, ipcMain } from 'electron';

import { COVER_EXTENSIONS, type EditResult } from '@shared/edit';
import { IpcChannels } from '@shared/ipc-channels';

import type { LibraryManager } from '../library/library-manager';

/** Undefined when the library couldn't be prepared at startup */
type GetManager = () =>
    Pick<LibraryManager, 'setRating' | 'setCover' | 'removeCover'> | undefined;

const COVER_FILTERS = [
    {
        name: 'Images',
        extensions: COVER_EXTENSIONS.map((extension) => extension.slice(1)),
    },
];

/** Changes to one game from the "Edit game" dialog, by game id */
export const registerEditIpc = (getManager: GetManager) => {
    const withGame =
        <Args extends unknown[]>(
            run: (
                manager: NonNullable<ReturnType<GetManager>>,
                id: string,
                event: Electron.IpcMainInvokeEvent,
                ...args: Args
            ) => Promise<EditResult>
        ) =>
        (
            event: Electron.IpcMainInvokeEvent,
            id: unknown,
            ...args: Args
        ): Promise<EditResult> => {
            const manager = getManager();
            if (!manager) {
                return Promise.resolve({ ok: false, reason: 'busy' });
            }
            if (typeof id !== 'string') {
                return Promise.resolve({ ok: false, reason: 'game-not-found' });
            }
            return run(manager, id, event, ...args);
        };

    ipcMain.handle(
        IpcChannels.GAME_SET_RATING,
        withGame((manager, id, _event, rating: unknown) =>
            manager.setRating(id, rating)
        )
    );

    ipcMain.handle(
        IpcChannels.GAME_CHOOSE_COVER,
        withGame(async (manager, id, event) => {
            const options = {
                title: 'Choose a cover image',
                properties: ['openFile'] as Array<'openFile'>,
                filters: COVER_FILTERS,
            };
            const window = BrowserWindow.fromWebContents(event.sender);
            const { canceled, filePaths } = window
                ? await dialog.showOpenDialog(window, options)
                : await dialog.showOpenDialog(options);
            if (canceled || !filePaths[0]) {
                return { ok: false, reason: 'cancelled' };
            }
            return manager.setCover(id, filePaths[0]);
        })
    );

    // An image dropped on the dialog (its path comes from the preload)
    ipcMain.handle(
        IpcChannels.GAME_SET_DROPPED_COVER,
        withGame((manager, id, _event, imagePath: unknown) =>
            typeof imagePath === 'string' && imagePath.length > 0
                ? manager.setCover(id, imagePath)
                : Promise.resolve({ ok: false, reason: 'not-a-file' })
        )
    );

    ipcMain.handle(
        IpcChannels.GAME_REMOVE_COVER,
        withGame((manager, id) => manager.removeCover(id))
    );
};
