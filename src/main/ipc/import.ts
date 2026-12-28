import {
    BrowserWindow,
    dialog,
    ipcMain,
    type OpenDialogOptions,
} from 'electron';
import path from 'node:path';

import { parseTitle } from '@shared/edit';
import { type Platform, PLATFORM_IDS } from '@shared/game';
import type { ImportFileKind, ImportResult, StageResult } from '@shared/import';
import { IpcChannels } from '@shared/ipc-channels';

import { TRACK_EXTENSION } from '../library/game-files';
import { type ImportStaging, ROM_EXTENSIONS } from '../library/import-staging';
import type { LibraryManager } from '../library/library-manager';

type ImportIpcDependencies = {
    staging: ImportStaging;
    /** Undefined when the library folder couldn't be prepared */
    getLibrary: () => Pick<LibraryManager, 'importGame'> | undefined;
};

const isKind = (value: unknown): value is ImportFileKind =>
    value === 'rom' || value === 'save';

const dialogFilters = (
    kind: ImportFileKind,
    platform: unknown
): OpenDialogOptions['filters'] => {
    if (kind === 'save') {
        return [{ name: 'Save files', extensions: ['sav'] }];
    }
    const only = PLATFORM_IDS.includes(platform as Platform)
        ? (platform as Platform)
        : undefined;
    const extensions = Object.entries(ROM_EXTENSIONS)
        .filter(([, romPlatform]) => !only || romPlatform === only)
        .map(([extension]) => extension.slice(1));
    // Picking a .cue's tracks with it lets GuttyOS read them (see staging)
    if (!only || only === 'ps1') {
        extensions.push(TRACK_EXTENSION.slice(1));
    }

    return [{ name: 'Games', extensions }];
};

/** The game among the picked files: the one with a game extension */
const pickGameFile = (filePaths: string[]) => {
    const games = filePaths.filter(
        (filePath) => path.extname(filePath).toLowerCase() in ROM_EXTENSIONS
    );
    return games.length === 1 ? games[0] : filePaths[0];
};

export const registerImportIpc = ({
    staging,
    getLibrary,
}: ImportIpcDependencies) => {
    // A file dropped on the window (its path comes from the preload)
    ipcMain.handle(
        IpcChannels.IMPORT_STAGE_FILE,
        (_event, filePath: unknown): Promise<StageResult> | StageResult =>
            typeof filePath === 'string' && filePath.length > 0
                ? staging.stage(filePath)
                : { ok: false, reason: 'not-a-file' }
    );

    // A file picked with the native dialog: one file of the requested kind
    ipcMain.handle(
        IpcChannels.IMPORT_CHOOSE_FILE,
        async (
            event,
            kind: unknown,
            platform: unknown
        ): Promise<StageResult> => {
            if (!isKind(kind)) {
                return { ok: false, reason: 'unsupported' };
            }
            const options: OpenDialogOptions = {
                // A disc's .cue can be picked together with its tracks
                properties:
                    kind === 'rom'
                        ? ['openFile', 'multiSelections']
                        : ['openFile'],
                filters: dialogFilters(kind, platform),
            };
            const window = BrowserWindow.fromWebContents(event.sender);
            const { canceled, filePaths } = window
                ? await dialog.showOpenDialog(window, options)
                : await dialog.showOpenDialog(options);
            if (canceled || !filePaths[0]) {
                return { ok: false, reason: 'cancelled' };
            }
            return staging.stage(
                kind === 'rom' ? pickGameFile(filePaths) : filePaths[0],
                kind
            );
        }
    );

    ipcMain.handle(
        IpcChannels.IMPORT_GAME,
        async (
            _event,
            request:
                | { romToken?: unknown; saveToken?: unknown; title?: unknown }
                | undefined
        ): Promise<ImportResult> => {
            const library = getLibrary();
            if (!library) {
                return { status: 'error', reason: 'library-unavailable' };
            }
            const rom = staging.get(request?.romToken, 'rom');
            const save =
                request?.saveToken === undefined
                    ? undefined
                    : staging.get(request.saveToken, 'save');
            if (!rom || (request?.saveToken !== undefined && !save)) {
                return { status: 'error', reason: 'file-not-found' };
            }

            const title = parseTitle(request?.title ?? '');
            if (title === undefined) {
                return { status: 'error', reason: 'invalid-title' };
            }

            const result = await library.importGame(rom, save, title);
            if (result.status !== 'error') {
                staging.release(request?.romToken, request?.saveToken);
            }
            return result;
        }
    );
};
