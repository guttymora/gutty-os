/** Requests from the renderer, each handled by the main process */
export enum IpcChannels {
    WINDOW_MINIMIZE = 'window:minimize',
    WINDOW_TOGGLE_MAXIMIZE = 'window:toggle-maximize',
    WINDOW_CLOSE = 'window:close',
    LIBRARY_GET_GAMES = 'library:get-games',
    LIBRARY_GET_LOCATION = 'library:get-location',
    LIBRARY_CHOOSE_FOLDER = 'library:choose-folder',
    LIBRARY_MOVE = 'library:move',
    GAME_LAUNCH = 'game:launch',
    GAME_SET_RATING = 'game:set-rating',
    GAME_SET_TITLE = 'game:set-title',
    GAME_CHOOSE_COVER = 'game:choose-cover',
    GAME_SET_DROPPED_COVER = 'game:set-dropped-cover',
    GAME_REMOVE_COVER = 'game:remove-cover',
    GAME_DELETE = 'game:delete',
    IMPORT_STAGE_FILE = 'import:stage-file',
    IMPORT_CHOOSE_FILE = 'import:choose-file',
    IMPORT_GAME = 'import:game',
}

/** Messages the main process sends to the renderer */
export enum IpcEvents {
    LIBRARY_MOVE_PROGRESS = 'library:move-progress',
    /** The emulator quit; carries the game with its stats updated */
    GAME_EXITED = 'game:exited',
}
