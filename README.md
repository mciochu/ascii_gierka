# DOMINIUM — ASCII RTS

![DOMINIUM — ASCII RTS, średniowieczna twierdza na pograniczu](assets/dominium-cover.svg)

A browser-based medieval real-time strategy game built entirely from Unicode glyphs aligned to a clear map grid.

## Visual direction

The world uses a fixed orthogonal tile grid viewed from above. Every terrain cell is a single readable character (`.`, `,`, `T`, `~`, `^`, `%`, `o`), shaded in a restrained multi-level palette. Buildings, walls, troops and effects remain distinct Unicode glyph drawings above that grid, so the battlefield reads as a map instead of scattered marks.

The visual direction is a northern-European medieval world inspired by the Teutonic Order and the Polish–Teutonic frontier: brick-and-limestone castles, timber villages, white mantles with black crosses, red heraldic details, guild workshops, abbeys, banners and medieval field armies. The game keeps its Stronghold-style economy and siege-strategy systems, but the art identity is now distinctly Teutonic rather than generic Crusader desert fantasy.

**No image assets, sprite sheets, SVG illustrations, 3D models or bitmap artwork are used for the game world.** The renderer draws Unicode characters through PixiJS.

## Technology

- **Rust** is the authoritative runtime for the migrated economy and population simulation, compiled to WebAssembly (`wasm32-unknown-unknown`).
- TypeScript is the browser integration layer and still hosts systems being migrated incrementally, including the grid, pathfinding, combat, production logistics and interface.
- PixiJS 8 handles GPU-accelerated Unicode-glyph rendering and camera transforms.
- Vite produces the static browser application. No separate game server or database is required.
- The JSON bridge keeps the existing browser save format and lets Rust and the remaining TypeScript systems share the same world state.

## Development

Requirements: Node.js 24+, Rust stable, the `wasm32-unknown-unknown` target and a native linker (`cc`/GCC on Linux).

```bash
npm ci
rustup target add wasm32-unknown-unknown
npm run dev
npm run verify
```

`npm run verify` builds the Rust WASM module, runs Rust unit tests and the existing game test suite, type-checks TypeScript, and creates the production build. Production output is generated in `dist/`, including `wasm/dominium_engine.wasm`.

## Controls

- **Left click** a unit or building to select it.
- **Left-drag** across the battlefield to box-select several friendly units.
- **Shift + left click/drag** adds to the selection; **Ctrl + left click/drag** toggles objects in it.
- **Double-click** a friendly unit to select all visible friendly units of the same type.
- **Right click** open ground to move the selected units in formation.
- **Shift + right click** queues another movement order.
- **Right click** an enemy to attack it.
- **A** enables attack-move; units engage enemies they encounter on the way.
- **S** stops selected units; **H** makes them hold position.
- **Ctrl + 1–9** saves a control group; **1–9** selects it.
- **B** enters watchtower placement; click free ground to build.
- **Space** opens the tactical blueprint overlay; **V** flattens elevation temporarily.
- **Middle mouse drag** pans the map; the mouse wheel zooms.
- **Arrow keys** move the camera; **Esc** returns to selection mode.

The map is rendered on a deep black field, with north fixed at the top and no map rotation. Terrain features use the palette from the Stronghold-inspired ASCII specification; buildings and armies keep their stronger colour and brightness contrast.

## Design principles

1. A stable orthogonal tile grid anchors the battlefield.
2. Terrain uses one readable glyph per cell; buildings and troops draw above it.
3. Gameplay coordinates remain separate from decorative glyph details.
4. The palette and brightness levels separate materials without adding visual noise.
5. The map remains readable at multiple zoom levels.


## VPS deployment

The production service is isolated from other applications:

- Source checkout: `/home/ubuntu/services/ascii_gierka/repo`
- Verified releases: `/home/ubuntu/services/ascii_gierka/releases/`
- Active build: `/home/ubuntu/services/ascii_gierka/current`
- Public game URL: `http://57.128.245.116:4173/dominium/`
- Public entry port: `4173` (shared with Karcianka using a dedicated `/dominium/` route)
- Standalone diagnostic port: `4175` (may be filtered by the VPS provider firewall)
- Watcher: checks public GitHub `main` every 60 seconds
- Rust toolchain: installed per-user with rustup; the deploy script loads `$HOME/.cargo/env` before building
- Deployment: `npm ci`, Rust/WASM compilation, Rust and game tests, TypeScript checks and Vite build, then an atomic symlink switch
- Autostart: per-user cron `@reboot` entry

Manual deployment:

```bash
bash /home/ubuntu/services/ascii_gierka/bin/deploy-once.sh
```

Install or verify autostart:

```bash
bash /home/ubuntu/services/ascii_gierka/bin/install-autostart.sh
```

Logs are stored in `/home/ubuntu/services/ascii_gierka/logs/`. The watcher and static server are independent of Karcianka.