import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

import { writeTextAtomic } from '../utils/write-json-atomic';

import { EmulatorSetupNeededError } from './errors';

/** Values to set, by INI section and key */
export type IniValues = Record<string, Record<string, string>>;

/**
 * DuckStation keeps its settings in its data folder. There is no command
 * line option to use another file.
 */
export const getDuckStationSettingsPath = (homeDir: string) =>
    path.join(
        homeDir,
        'Library',
        'Application Support',
        'DuckStation',
        'settings.ini'
    );

/**
 * Where DuckStation keeps a game's saves:
 * - One memory card per game, named after the game file
 *   (saves/ps1/<name>_1.mcd), so it follows the library naming like mGBA
 *   saves do. The second slot stays empty.
 * - Save states in states/ps1 (DuckStation names them after the disc serial).
 */
export const getLibraryValues = (
    savesDir: string,
    statesDir: string
): IniValues => ({
    MemoryCards: {
        Directory: savesDir,
        Card1Type: 'PerGameFileTitle',
        Card2Type: 'None',
    },
    Folders: { SaveStates: statesDir },
});

const SECTION_LINE = /^\s*\[([^\]]+)\]\s*$/;
const KEY_LINE = /^\s*([^=;#[\s][^=]*?)\s*=/;

type Section = { name?: string; lines: string[] };

const splitSections = (text: string) => {
    const sections: Section[] = [{ lines: [] }];
    for (const line of text.split(/\r?\n/)) {
        const header = SECTION_LINE.exec(line);
        if (header) {
            sections.push({ name: header[1].trim(), lines: [line] });
        } else {
            sections[sections.length - 1].lines.push(line);
        }
    }
    return sections;
};

const sameName = (a: string | undefined, b: string) =>
    a?.toLowerCase() === b.toLowerCase();

/**
 * Sets values in INI text and keeps everything else (other keys, comments,
 * order) as it was. Missing keys go at the end of their section, and missing
 * sections at the end of the file.
 */
export const updateIni = (text: string, values: IniValues) => {
    const newline = text.includes('\r\n') ? '\r\n' : '\n';
    const sections = splitSections(text);

    for (const [sectionName, entries] of Object.entries(values)) {
        let section = sections.find(({ name }) => sameName(name, sectionName));
        if (!section) {
            section = { name: sectionName, lines: [`[${sectionName}]`] };
            const last = sections[sections.length - 1];
            if (last.lines.at(-1) === '') {
                last.lines.pop();
            }
            if (last.lines.some((line) => line.trim() !== '')) {
                last.lines.push('');
            }
            sections.push(section);
        }

        const missing = new Map(Object.entries(entries));
        section.lines = section.lines.map((line) => {
            const key = KEY_LINE.exec(line)?.[1];
            const match = key
                ? [...missing.keys()].find((name) => sameName(key, name))
                : undefined;
            if (!match) {
                return line;
            }
            const value = missing.get(match);
            missing.delete(match);
            return `${match} = ${value}`;
        });

        // After the section's last line with content
        let insertAt = section.lines.length;
        while (insertAt > 1 && section.lines[insertAt - 1].trim() === '') {
            insertAt--;
        }
        section.lines.splice(
            insertAt,
            0,
            ...[...missing].map(([key, value]) => `${key} = ${value}`)
        );
    }

    const result = sections.flatMap(({ lines }) => lines).join(newline);
    return result.endsWith(newline) ? result : `${result}${newline}`;
};

/**
 * Points DuckStation at the library before a game starts. The library can
 * move, so this runs before every launch.
 *
 * A settings file GuttyOS created from scratch would skip DuckStation's
 * first-run setup (BIOS, controllers), so it must exist already.
 */
export const writeDuckStationSettings = async (
    settingsPath: string,
    values: IniValues
) => {
    let text: string;
    try {
        text = await readFile(settingsPath, 'utf8');
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
            throw new EmulatorSetupNeededError(
                `${settingsPath} does not exist yet`
            );
        }
        throw error;
    }
    const updated = updateIni(text, values);
    if (updated !== text) {
        // DuckStation keeps it private: it can hold a RetroAchievements token
        const { mode } = await stat(settingsPath);
        await writeTextAtomic(settingsPath, updated, mode & 0o7777);
    }
};
