import { create } from 'zustand';

type UiState = {
    isOptionsOpen: boolean;
    openOptions: () => void;
    closeOptions: () => void;
    isAddGameOpen: boolean;
    openAddGame: () => void;
    closeAddGame: () => void;
    isSearchOpen: boolean;
    openSearch: () => void;
    closeSearch: () => void;
    isEditGameOpen: boolean;
    openEditGame: () => void;
    closeEditGame: () => void;
};

export const useUiStore = create<UiState>()((set) => ({
    isOptionsOpen: false,
    openOptions: () => set({ isOptionsOpen: true }),
    closeOptions: () => set({ isOptionsOpen: false }),
    isAddGameOpen: false,
    openAddGame: () => set({ isAddGameOpen: true }),
    closeAddGame: () => set({ isAddGameOpen: false }),
    isSearchOpen: false,
    openSearch: () => set({ isSearchOpen: true }),
    closeSearch: () => set({ isSearchOpen: false }),
    isEditGameOpen: false,
    openEditGame: () => set({ isEditGameOpen: true }),
    closeEditGame: () => set({ isEditGameOpen: false }),
}));
