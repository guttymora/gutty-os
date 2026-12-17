import { net, protocol } from 'electron';
import { pathToFileURL } from 'node:url';

import { COVER_SCHEME } from '../library/covers';
import type { LibraryManager } from '../library/library-manager';

type GetManager = () => Pick<LibraryManager, 'getCoverPath'> | undefined;

/** Game ids are SHA-1 hashes */
const GAME_ID = /^[0-9a-f]{40}$/;

/** Must run before the app is ready */
export const registerCoverScheme = () => {
    protocol.registerSchemesAsPrivileged([
        { scheme: COVER_SCHEME, privileges: { standard: true, secure: true } },
    ]);
};

/**
 * Serves gutty-cover://cover/<game id>. The renderer only knows game ids;
 * the image path is looked up here, so no other file can be read.
 */
export const registerCoverProtocol = (getManager: GetManager) => {
    protocol.handle(COVER_SCHEME, (request) => {
        const url = new URL(request.url);
        const id = url.pathname.slice(1);
        const coverPath =
            url.hostname === 'cover' && GAME_ID.test(id)
                ? getManager()?.getCoverPath(id)
                : undefined;

        return coverPath
            ? net.fetch(pathToFileURL(coverPath).href)
            : new Response(null, { status: 404 });
    });
};
