// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { EditResult } from '@shared/edit';
import type { Game } from '@shared/game';
import { useLibraryStore } from '@stores/library-store';
import { useUiStore } from '@stores/ui-store';

import { EditGameDialog } from './edit-game-dialog';

const GAME: Game = {
    id: 'f3ae088181bf583e55daf962a92bb46f4f1d07b7',
    title: 'Advance Wars',
    platform: 'gba',
    rating: 2,
    playTimeMinutes: 0,
    isFavorite: false,
    addedAt: '2026-10-13T12:00:00.000Z',
};

const edited = (changes: Partial<Game>): EditResult => ({
    ok: true,
    game: { ...GAME, ...changes },
});

const bridge = {
    setTitle: vi.fn<(id: string, title: string) => Promise<EditResult>>(),
    setRating: vi.fn(async (_id: string, rating: number) => edited({ rating })),
    chooseCover: vi.fn<(id: string) => Promise<EditResult>>(),
    setDroppedCover: vi.fn<(id: string, file: File) => Promise<EditResult>>(),
    removeCover: vi.fn<(id: string) => Promise<EditResult>>(),
};

const star = (count: number) =>
    screen.getByRole('radio', {
        name: count === 1 ? '1 star' : `${count} stars`,
    });

const nameField = () => screen.getByRole('textbox', { name: 'Name' });

// Like the library screen, shows the game as it is in the store
const StoredGameDialog = () => (
    <EditGameDialog game={useLibraryStore((state) => state.games[0])} />
);

const renderDialog = (game: Game = GAME) => {
    useLibraryStore.setState({ games: [game] });
    return render(<StoredGameDialog />);
};

describe('EditGameDialog', () => {
    beforeEach(() => {
        vi.stubGlobal('bridgeAPI', bridge);
        useUiStore.setState({ isEditGameOpen: true });
    });

    afterEach(() => {
        vi.clearAllMocks();
        vi.unstubAllGlobals();
    });

    it('shows the game, its rating and no Remove without a cover', () => {
        renderDialog();

        expect(screen.getByRole('dialog', { name: 'Edit game' })).toBeVisible();
        expect(star(2)).toBeChecked();
        expect(screen.getByText('2 of 5')).toBeVisible();
        expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
    });

    it('rates with a star and saves it right away', async () => {
        renderDialog();

        await userEvent.click(star(4));

        expect(bridge.setRating).toHaveBeenCalledWith(GAME.id, 4);
        expect(star(4)).toBeChecked();
        expect(useLibraryStore.getState().games[0].rating).toBe(4);
    });

    it('clears the rating when the same star is picked again', async () => {
        renderDialog();

        await userEvent.click(star(2));

        expect(bridge.setRating).toHaveBeenCalledWith(GAME.id, 0);
        expect(screen.getByText('Not rated')).toBeVisible();
    });

    it('rates with ← and →, between 0 and 5 stars', async () => {
        renderDialog({ ...GAME, rating: 5 });

        await act(async () => {
            fireEvent.keyDown(window, { key: 'ArrowRight' });
        });
        expect(bridge.setRating).not.toHaveBeenCalled();

        await act(async () => {
            fireEvent.keyDown(window, { key: 'ArrowLeft' });
        });
        expect(bridge.setRating).toHaveBeenCalledWith(GAME.id, 4);
    });

    it('puts the rating back when it could not be saved', async () => {
        bridge.setRating.mockResolvedValueOnce({ ok: false, reason: 'busy' });
        renderDialog();

        await userEvent.click(star(5));

        expect(star(2)).toBeChecked();
        expect(screen.getByRole('alert')).toHaveTextContent(
            'Your library is busy'
        );
    });

    it('sets a chosen cover and shows it', async () => {
        bridge.chooseCover.mockResolvedValue(
            edited({ coverUrl: 'gutty-cover://cover/x?v=1' })
        );
        renderDialog();

        await userEvent.click(screen.getByRole('button', { name: 'Choose…' }));

        expect(bridge.chooseCover).toHaveBeenCalledWith(GAME.id);
        expect(useLibraryStore.getState().games[0].coverUrl).toBe(
            'gutty-cover://cover/x?v=1'
        );
    });

    it('says nothing when the image dialog is cancelled', async () => {
        bridge.chooseCover.mockResolvedValue({
            ok: false,
            reason: 'cancelled',
        });
        renderDialog();

        await userEvent.click(screen.getByRole('button', { name: 'Choose…' }));

        expect(screen.queryByRole('alert')).toBeNull();
    });

    it('sets a dropped image and explains a wrong one', async () => {
        bridge.setDroppedCover.mockResolvedValue({
            ok: false,
            reason: 'unsupported',
        });
        renderDialog();
        const image = new File(['x'], 'box.gif');

        await act(async () => {
            fireEvent.drop(screen.getByText('Drop an image here'), {
                dataTransfer: { files: [image] },
            });
        });

        expect(bridge.setDroppedCover).toHaveBeenCalledWith(GAME.id, image);
        expect(screen.getByRole('alert')).toHaveTextContent(
            'Use a .png, .jpg or .webp image up to 10 MB'
        );
    });

    it('highlights the drop area while an image is dragged over it', () => {
        renderDialog();
        const zone = screen.getByText('Drop an image here')
            .parentElement as HTMLElement;

        fireEvent.dragOver(zone);
        expect(zone).toHaveAttribute('data-drag-over', 'true');

        fireEvent.dragLeave(zone);
        expect(zone).toHaveAttribute('data-drag-over', 'false');
    });

    it('explains a change that failed to reach the library', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        bridge.chooseCover.mockRejectedValue(new Error('IPC gone'));
        renderDialog();

        await userEvent.click(screen.getByRole('button', { name: 'Choose…' }));

        expect(screen.getByRole('alert')).toHaveTextContent(
            "Couldn't save the change"
        );
    });

    it('takes one image at a time', async () => {
        renderDialog();

        await act(async () => {
            fireEvent.drop(screen.getByText('Drop an image here'), {
                dataTransfer: {
                    files: [new File(['x'], 'a.png'), new File(['x'], 'b.png')],
                },
            });
        });

        expect(bridge.setDroppedCover).not.toHaveBeenCalled();
        expect(screen.getByRole('alert')).toHaveTextContent('Drop one image');
    });

    it('removes a cover', async () => {
        bridge.removeCover.mockResolvedValue(edited({}));
        renderDialog({ ...GAME, coverUrl: 'gutty-cover://cover/x?v=1' });

        await userEvent.click(screen.getByRole('button', { name: 'Remove' }));

        expect(bridge.removeCover).toHaveBeenCalledWith(GAME.id);
        expect(useLibraryStore.getState().games[0].coverUrl).toBeUndefined();
    });

    describe('name', () => {
        it('saves with Enter', async () => {
            bridge.setTitle.mockResolvedValue(edited({ title: 'Guerra' }));
            renderDialog();

            await userEvent.clear(nameField());
            await userEvent.type(nameField(), 'Guerra{Enter}');

            expect(bridge.setTitle).toHaveBeenCalledExactlyOnceWith(
                GAME.id,
                'Guerra'
            );
            expect(useLibraryStore.getState().games[0].title).toBe('Guerra');
        });

        it("shows the file's name after leaving it empty", async () => {
            bridge.setTitle.mockResolvedValue(edited({ title: 'AW_USA' }));
            renderDialog();

            await userEvent.clear(nameField());
            await userEvent.tab();

            expect(bridge.setTitle).toHaveBeenCalledWith(GAME.id, '');
            expect(nameField()).toHaveValue('AW_USA');
        });

        it('keeps what is typed while the last name is being saved', async () => {
            let finish: (result: EditResult) => void = () => undefined;
            bridge.setTitle.mockReturnValue(
                new Promise((resolve) => {
                    finish = resolve;
                })
            );
            renderDialog();

            await userEvent.type(nameField(), ' 2{Enter}');
            await userEvent.type(nameField(), ' DS');
            await act(async () => finish(edited({ title: 'Advance Wars 2' })));

            expect(nameField()).toHaveValue('Advance Wars 2 DS');
        });

        it('saves nothing when the name is the same', async () => {
            renderDialog();

            await userEvent.type(nameField(), '  {Enter}');

            expect(bridge.setTitle).not.toHaveBeenCalled();
            expect(nameField()).toHaveValue('Advance Wars');
        });

        it('undoes a typed name with Escape, then closes', async () => {
            renderDialog();

            await userEvent.type(nameField(), ' 2{Escape}');
            expect(nameField()).toHaveValue('Advance Wars');
            expect(useUiStore.getState().isEditGameOpen).toBe(true);

            await userEvent.keyboard('{Escape}');
            expect(useUiStore.getState().isEditGameOpen).toBe(false);
            expect(bridge.setTitle).not.toHaveBeenCalled();
        });

        it('keeps the typed name when it could not be saved', async () => {
            bridge.setTitle.mockResolvedValue({
                ok: false,
                reason: 'invalid-title',
            });
            renderDialog();

            await userEvent.type(nameField(), ' 2{Enter}');

            expect(nameField()).toHaveValue('Advance Wars 2');
            expect(screen.getByRole('alert')).toHaveTextContent(
                'Use a name of up to 100 characters'
            );
        });

        it("doesn't rate with the arrows while typing", async () => {
            renderDialog();

            await userEvent.type(nameField(), '{ArrowLeft}{ArrowRight}');

            expect(bridge.setRating).not.toHaveBeenCalled();
        });
    });

    it('asks to confirm before deleting', async () => {
        renderDialog();

        await userEvent.click(
            screen.getByRole('button', { name: 'Delete game…' })
        );

        expect(useUiStore.getState()).toMatchObject({
            isEditGameOpen: false,
            isDeleteGameOpen: true,
        });
    });

    it('closes with Escape and Close', async () => {
        renderDialog();

        fireEvent.keyDown(window, { key: 'Escape' });
        expect(useUiStore.getState().isEditGameOpen).toBe(false);

        act(() => useUiStore.setState({ isEditGameOpen: true }));
        await userEvent.click(screen.getByRole('button', { name: 'Close' }));
        expect(useUiStore.getState().isEditGameOpen).toBe(false);
    });
});
