// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { DeleteResult } from '@shared/edit';
import type { Game } from '@shared/game';
import { useLibraryStore } from '@stores/library-store';
import { useUiStore } from '@stores/ui-store';

import { DeleteGameDialog } from './delete-game-dialog';

const GAME: Game = {
    id: 'f3ae088181bf583e55daf962a92bb46f4f1d07b7',
    title: 'Advance Wars',
    platform: 'gba',
    rating: 2,
    playTimeMinutes: 0,
    isFavorite: false,
    addedAt: '2026-10-13T12:00:00.000Z',
};

const deleteGame =
    vi.fn<(id: string, deleteData: boolean) => Promise<DeleteResult>>();
const onDeleted = vi.fn();

const cancelButton = () => screen.getByRole('button', { name: 'Cancel' });
const deleteButton = () => screen.getByRole('button', { name: 'Delete game' });

describe('DeleteGameDialog', () => {
    beforeEach(() => {
        vi.stubGlobal('bridgeAPI', { deleteGame });
        useLibraryStore.setState({ games: [GAME] });
        useUiStore.setState({ isEditGameOpen: false, isDeleteGameOpen: true });
        render(<DeleteGameDialog game={GAME} onDeleted={onDeleted} />);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.resetAllMocks();
        useUiStore.setState({ isEditGameOpen: false, isDeleteGameOpen: false });
    });

    it('starts on Cancel, keeping saves and progress', () => {
        expect(
            screen.getByRole('alertdialog', { name: 'Delete game?' })
        ).toHaveTextContent('Advance Wars');
        expect(cancelButton()).toHaveFocus();
        expect(screen.getByRole('checkbox')).not.toBeChecked();
        expect(screen.getByText(/play time are kept/)).toBeVisible();
    });

    it('deletes the game and leaves its data by default', async () => {
        deleteGame.mockResolvedValue({ ok: true, incomplete: false });

        await userEvent.click(deleteButton());

        expect(deleteGame).toHaveBeenCalledWith(GAME.id, false);
        expect(onDeleted).toHaveBeenCalledWith(false);
        expect(useLibraryStore.getState().games).toEqual([]);
        expect(useUiStore.getState()).toMatchObject({
            isEditGameOpen: false,
            isDeleteGameOpen: false,
        });
    });

    it('deletes saves and progress when asked', async () => {
        deleteGame.mockResolvedValue({ ok: true, incomplete: true });

        await userEvent.click(screen.getByRole('checkbox'));
        expect(screen.getByText(/play time are deleted too/)).toBeVisible();
        await userEvent.click(deleteButton());

        expect(deleteGame).toHaveBeenCalledWith(GAME.id, true);
        expect(onDeleted).toHaveBeenCalledWith(true);
    });

    it('goes back to "Edit game" with Cancel and Escape', async () => {
        await userEvent.click(cancelButton());
        expect(useUiStore.getState()).toMatchObject({
            isEditGameOpen: true,
            isDeleteGameOpen: false,
        });

        act(() =>
            useUiStore.setState({
                isEditGameOpen: false,
                isDeleteGameOpen: true,
            })
        );
        fireEvent.keyDown(window, { key: 'Escape' });
        expect(useUiStore.getState().isEditGameOpen).toBe(true);
        expect(deleteGame).not.toHaveBeenCalled();
    });

    it("can't be closed while deleting", async () => {
        deleteGame.mockReturnValue(new Promise(() => undefined));
        await userEvent.click(deleteButton());

        fireEvent.keyDown(window, { key: 'Escape' });

        expect(
            screen.getByRole('button', { name: 'Deleting…' })
        ).toBeDisabled();
        expect(useUiStore.getState().isDeleteGameOpen).toBe(true);
    });

    it.each([
        ['busy', 'Your library is busy'],
        ['failed', 'Nothing was deleted'],
    ] as const)('explains a deletion refused as %s', async (reason, text) => {
        deleteGame.mockResolvedValue({ ok: false, reason });

        await userEvent.click(deleteButton());

        expect(screen.getByRole('alert')).toHaveTextContent(text);
        expect(useLibraryStore.getState().games).toEqual([GAME]);
        expect(onDeleted).not.toHaveBeenCalled();
    });

    it('explains a deletion that never reached the library', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        deleteGame.mockRejectedValue(new Error('IPC gone'));

        await userEvent.click(deleteButton());

        expect(screen.getByRole('alert')).toHaveTextContent(
            'Nothing was deleted'
        );
        expect(deleteButton()).toBeEnabled();
    });
});
