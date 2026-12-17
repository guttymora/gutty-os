import { pathToFileURL } from 'node:url';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { LibraryManager } from '../library/library-manager';

import { registerCoverProtocol, registerCoverScheme } from './cover-protocol';

type Handler = (request: Request) => Response | Promise<Response>;

const electron = vi.hoisted(() => ({
    handlers: new Map<string, Handler>(),
    registerSchemesAsPrivileged: vi.fn(),
    fetch: vi.fn(async () => new Response('image')),
}));

vi.mock('electron', () => ({
    protocol: {
        registerSchemesAsPrivileged: electron.registerSchemesAsPrivileged,
        handle: (scheme: string, handler: Handler) =>
            electron.handlers.set(scheme, handler),
    },
    net: { fetch: electron.fetch },
}));

const ID = 'f3ae088181bf583e55daf962a92bb46f4f1d07b7';
const COVER_PATH = '/Users/player/gutty-os/covers/gba/Pokemon Emerald.png';

describe('gutty-cover protocol', () => {
    const manager = {
        getCoverPath: vi.fn((id: string) =>
            id === ID ? COVER_PATH : undefined
        ),
    };

    const request = (url: string) =>
        electron.handlers.get('gutty-cover')?.(new Request(url));

    beforeEach(() => {
        vi.clearAllMocks();
        registerCoverProtocol(
            () => manager as unknown as Pick<LibraryManager, 'getCoverPath'>
        );
    });

    it('registers a secure standard scheme', () => {
        registerCoverScheme();

        expect(electron.registerSchemesAsPrivileged).toHaveBeenCalledWith([
            {
                scheme: 'gutty-cover',
                privileges: { standard: true, secure: true },
            },
        ]);
    });

    it("serves a game's cover by id", async () => {
        const response = await request(`gutty-cover://cover/${ID}?v=1`);

        expect(await response?.text()).toBe('image');
        expect(electron.fetch).toHaveBeenCalledWith(
            pathToFileURL(COVER_PATH).href
        );
    });

    it.each([
        `gutty-cover://cover/${'0'.repeat(40)}`,
        'gutty-cover://cover/../../etc/passwd',
        `gutty-cover://other/${ID}`,
    ])('answers 404 for %s', async (url) => {
        const response = await request(url);

        expect(response?.status).toBe(404);
        expect(electron.fetch).not.toHaveBeenCalled();
    });
});
