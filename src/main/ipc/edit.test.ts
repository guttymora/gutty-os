import { beforeEach, describe, expect, it, vi } from 'vitest';

import { IpcChannels } from '@shared/ipc-channels';

import type { LibraryManager } from '../library/library-manager';

import { registerEditIpc } from './edit';

type Handler = (event: unknown, ...args: unknown[]) => unknown;

const electron = vi.hoisted(() => ({
    handlers: new Map<string, Handler>(),
    showOpenDialog: vi.fn(),
    window: {} as object | null,
}));

vi.mock('electron', () => ({
    ipcMain: {
        handle: (channel: string, handler: Handler) =>
            electron.handlers.set(channel, handler),
    },
    dialog: { showOpenDialog: electron.showOpenDialog },
    BrowserWindow: { fromWebContents: () => electron.window },
}));

const invoke = (channel: IpcChannels, ...args: unknown[]) =>
    electron.handlers.get(channel)?.({ sender: {} }, ...args);

const OK = { ok: true, game: { id: 'abc' } };

describe('edit IPC', () => {
    const manager = {
        setRating: vi.fn(async () => OK),
        setCover: vi.fn(async () => OK),
        removeCover: vi.fn(async () => OK),
    };
    let available: boolean;

    beforeEach(() => {
        vi.clearAllMocks();
        electron.handlers.clear();
        available = true;
        registerEditIpc(() =>
            available ? (manager as unknown as LibraryManager) : undefined
        );
    });

    it('rates a game by id', async () => {
        expect(await invoke(IpcChannels.GAME_SET_RATING, 'abc', 4)).toBe(OK);
        expect(manager.setRating).toHaveBeenCalledWith('abc', 4);
    });

    it('opens the dialog for images and copies the chosen one', async () => {
        electron.showOpenDialog.mockResolvedValue({
            canceled: false,
            filePaths: ['/Users/player/box.png'],
        });

        expect(await invoke(IpcChannels.GAME_CHOOSE_COVER, 'abc')).toBe(OK);
        expect(electron.showOpenDialog).toHaveBeenCalledWith(electron.window, {
            title: 'Choose a cover image',
            properties: ['openFile'],
            filters: [
                { name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] },
            ],
        });
        expect(manager.setCover).toHaveBeenCalledWith(
            'abc',
            '/Users/player/box.png'
        );
    });

    it('opens the dialog without a window', async () => {
        electron.window = null;
        electron.showOpenDialog.mockResolvedValue({
            canceled: true,
            filePaths: [],
        });

        await invoke(IpcChannels.GAME_CHOOSE_COVER, 'abc');

        expect(electron.showOpenDialog).toHaveBeenCalledWith(
            expect.objectContaining({ title: 'Choose a cover image' })
        );
        electron.window = {};
    });

    it('reports a cancelled dialog', async () => {
        electron.showOpenDialog.mockResolvedValue({
            canceled: true,
            filePaths: [],
        });

        expect(await invoke(IpcChannels.GAME_CHOOSE_COVER, 'abc')).toEqual({
            ok: false,
            reason: 'cancelled',
        });
        expect(manager.setCover).not.toHaveBeenCalled();
    });

    it('sets a dropped image and rejects one without a path', async () => {
        await invoke(IpcChannels.GAME_SET_DROPPED_COVER, 'abc', '/x/box.png');
        expect(manager.setCover).toHaveBeenCalledWith('abc', '/x/box.png');

        expect(
            await invoke(IpcChannels.GAME_SET_DROPPED_COVER, 'abc', '')
        ).toEqual({ ok: false, reason: 'not-a-file' });
    });

    it('removes a cover', async () => {
        expect(await invoke(IpcChannels.GAME_REMOVE_COVER, 'abc')).toBe(OK);
        expect(manager.removeCover).toHaveBeenCalledWith('abc');
    });

    it('rejects a game id that is not a string', async () => {
        expect(await invoke(IpcChannels.GAME_REMOVE_COVER, 42)).toEqual({
            ok: false,
            reason: 'game-not-found',
        });
        expect(manager.removeCover).not.toHaveBeenCalled();
    });

    it('reports an unavailable library as busy', async () => {
        available = false;

        expect(await invoke(IpcChannels.GAME_SET_RATING, 'abc', 4)).toEqual({
            ok: false,
            reason: 'busy',
        });
    });
});
