# GuttyOS Roadmap

GuttyOS is a retro, handheld-style game library for macOS. It lists your Game Boy, Game Boy Color, Game Boy Advance and PlayStation games and launches them in the installed emulators: [mGBA](https://mgba.io) for Game Boy and [DuckStation](https://github.com/stenzek/duckstation) for PlayStation. It is not an emulator.

## How we work

- **Design first.** Every new flow, screen or component state is drawn in the wireflow before it is coded: [GuttyOS · Prototipo](https://claude.ai/artifact/NBMtmEfRMbuKb4oAQW76zu) on Claude Design. One row per flow, marked `Hecho` or `Próximo`.
- **Keep designs current.** A UI change also updates its wireflow screens and the Design system row.
- **One feature branch per change**, merged into `master` through a PR; CI (checks + E2E on macOS) must pass. Branches are deleted after merge.
- `pnpm run ci` (Prettier, ESLint, types, unit tests) is green before review. E2E runs in CI only.
- Dependencies are pinned to exact versions.

## Product decisions

- **Window:** frameless 960×720 (4:3) with a custom `WindowBar`. Layout: platform sidebar, game list, game details, button-hint bar.
- **Look:** retro pixel style, Pixelify Sans, 2px pixel borders and radius. Four pastel palettes (Escarcha by default, Sorbete, Pocket, Algodón de azúcar) chosen in Options.
- **Controls:** A/Enter play, B/Backspace back, X search, Y random, E edit the selected game, Tab options, Esc closes dialogs. Shortcuts never fire while typing in a text field; a field handles its own keys with `onKeyDown`.
- **Library folder:** `~/gutty-os` by default, never on an external drive unless the user moves it ("Move my library"). It holds `roms/`, `saves/`, `states/` and `covers/` (each split into `gb/`, `gbc/`, `gba/`, `ps1/`) and a visible `library.json` keyed by the game's SHA-1 (for a `.cue`, its first track's).
- **Settings:** `settings.json` in the app's userData folder (`~/Library/Application Support/GuttyOS`): library path, and each emulator's app path and environment (`mgba`, `duckstation`).
- **Adding games:** one at a time, from the first list item ("Add a game"), by file picker or drag and drop. Game Boy games take an optional `.sav`; PlayStation games (`.chd`, `.pbp`, `.cue` with its `.bin` tracks) take none. Files are moved (copied, hash-verified, then the original deleted). Platform comes from the file extension; no `.zip`.
- **Game editing:** changes are saved as they're made, without a Save button. A custom name (optional when adding a game, up to 100 characters) only changes the title in `library.json`; the ROM, save, states and cover keep their file name, and an empty name goes back to it. A rating goes from 0 (not rated) to 5; picking the current star again clears it. A cover is a `.png`, `.jpg` or `.webp` image up to 10 MB, copied (never moved) to `covers/<platform>/<Name>.<ext>`, named after the game like its save, and renamed with it. Images copied into `covers/` by hand are picked up on the next rescan. The renderer loads covers as `gutty-cover://cover/<game id>`, never by path.
- **Deleting games:** from "Edit game", with a confirmation. Files go to the macOS Trash, never deleted for good: the ROM (or the `.cue` and its tracks), and with "Also delete saves and progress" its save, states, cover and stats too. Otherwise the game is kept as `missing` in `library.json` and comes back whole when the same ROM is added; its file name stays reserved. DuckStation names save states after the disc, so those always stay in `states/ps1`. Refused while a game runs, is being added, or the library moves.
- **macOS folder access:** picking a `.cue` only lets GuttyOS read that file, so in protected folders (Downloads, Desktop, Documents) its tracks can't be opened. Staging checks the tracks can be read and asks to pick the `.cue` with its `.bin` files, or move them out of Downloads.
- **Emulator saves:** saves and states always live in the library. mGBA gets the folders as launch flags; DuckStation has no such flag, so GuttyOS updates its `settings.ini` before each launch (one memory card per game, `<Name>_1.mcd`). These changes are not undone after the game: DuckStation opened on its own also uses the library's `saves/ps1` and `states/ps1` and per-game cards, since it is meant to be used through GuttyOS. GuttyOS never creates that file: DuckStation must be opened once to finish its own setup (BIOS, controller).
- **Security:** the renderer only handles game ids and one-time tokens, never file paths.
- **Session history** will be stored as JSONL (`sessions.jsonl`); metadata stays JSON.

## Done

- [x] Tooling: Electron Forge + Vite + React + TypeScript, pnpm, ESLint, Prettier, Vitest, Playwright
- [x] Look and layout: splash, library, palettes, Options
- [x] Game library: add a game (ROM + save), move the library folder, startup rescan
- [x] CI on GitHub Actions (checks + E2E on macOS)
- [x] Play: A launches mGBA with the library's saves and states; play time and last played are updated when it quits
- [x] App icon and drag-to-Applications DMG
- [x] Search with X across all platforms, ignoring case and accents
- [x] PlayStation: disc games run in DuckStation with per-game memory cards in the library
- [x] Game editing: E opens "Edit game" for a custom cover and a 0–5 star rating
- [x] Custom game names (when adding or editing) and deleting games to the Trash

## Next

Each item needs its wireflow in Claude Design before coding.

### Library

- [ ] Y picks a random game
- [ ] SELECT marks or unmarks a favorite
- [ ] Back up the save (`.sav` or `.mcd`) before each session
- [ ] Log each session to `sessions.jsonl`

### Settings and states

- [ ] Settings screen: library folder, emulator paths, palette, controls (wireflow screen 17)
- [ ] Show a damaged `library.json` in the app (screen 18)
- [ ] Show an unavailable library folder, e.g. a disconnected drive (screen 19)

### Small fixes

- [ ] Show the full library path in Options (`/Users/…/gutty-os`); Pixelify Sans draws `~` almost like `-`
- [ ] Keep Add game open on Esc or backdrop click while a game is being added

### Later

- [ ] Gamepad input
