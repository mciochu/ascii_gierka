# DOMINIUM — visual redesign: Teutonic frontier, c. 1320

## Art direction

A northern-European frontier town and fortress c. 1320, with visibly different local materials rather than a single timber-heavy village look. The visual identity combines pale ashlar and rough fieldstone, lime plaster, red brick, blue-grey slate, burnt-clay tiles, reed thatch, dark oak framing, worn iron, muted glass, moss, loam and restrained gilt. Timber is structural trim, not the dominant surface. The black cross on white cloth remains a strong, readable Order identifier, not a decoration placed on every object.

## Rendering rules

- The world remains a live Unicode-glyph renderer through the existing PixiJS/Effulgence GPU instancing path. No PNG, bitmap texture, sprite image, SVG illustration or Canvas artwork is introduced.
- Architecture and people are layered glyph compositions with offset shadows, material-specific palette variation, ashlar/plaster facade breaks, roof tile patterns, window glass, heraldry, highlights and depth values.
- Roof styles are assigned by building family: slate for the fortress and major religious buildings, burnt clay tile for selected civic/industrial buildings, and thatch for cottages and rural workshops.
- Tree silhouettes use a few aligned, high-contrast glyphs for broadleaf, spruce, birch, willow and orchard forms. Open ground keeps a subdued, low-density texture; flowers, rocks and river marks form small, orderly clusters, leaving clear negative space around buildings and units.
- Working yards carry identifying props: logs and tools, barrels, stacked stone, grain sacks, bows, hides, livestock, fruit and forge embers. These are separate glyph objects positioned around the building silhouette.
- The map remains black/dark at its outer void, with irregular temperate forest, marsh, river, meadow, cultivated plots, paths and rocky ridges inside the playable diamond.
- Art is presentation-only. Simulation, movement, collision, economy, entity IDs, saved state and controls do not depend on visual patterns.
- The direct GPU glyph renderer scales each authored glyph with its object. Camera zoom does not resample the screen, replace silhouettes or swap a building for a strategic icon.
- Each symbol keeps its native ASCII or Unicode character shape. Keyboard letters and digits are preloaded, while medieval marks render as their own glyphs instead of unrelated letter substitutions.
- The supersampled atlas supports antialiased masks at 10×16, 14×22 and 18×26 active coverage. Architectural row patterns are reduced to larger typographic cells before rendering, preserving each silhouette while giving letters, masonry and heraldic marks enough screen space to read. Full RGB color, authored brightness, material, surface height, face normal and emission stay independent for every character.
- Directional shading, material highlights and restrained, offset glyph shadows shape the silhouettes and separate stone, cloth, steel, wood, water and foliage without introducing sprite artwork.
- Architecture uses roomier character spacing and tightly aligned rows; a small, low-opacity shadow sits behind each mark so neighbouring letters keep their own outlines.

## Asset library

The main catalogue is `src/engine/teutonic-art.ts`. It contains more than 60 distinct architectural, production, military, civilian, transport, nature and siege compositions. Major families include:

- Fortification: keep, watchtower, wall, gate, barbican, palisade, drawbridge and bridge.
- Town and religion: hovels, manor, chapel, church, cathedral, monastery, inn, infirmary, well and shrine.
- Industry and food: woodcutter, hunter, quarry, mine, pitch works, orchards, grain and hop fields, dairy farm, mill, bakery, brewery, smithy, bowyer, poleturner, tannery, armourer, ox tether and market.
- Siege and transport: trebuchet, mangonel, battering ram, siege tower, wagon and ox cart.
- People and army: knight, sergeant, spearman, crossbowman, archer, cavalry, villager, priest, lord, banner bearer, scout, engineer, miner and messenger.

Every catalogue pattern renders through independently positioned glyphs. Composition metrics and a regression suite check the library breadth, minimum detail, valid placement and faction distinction.

## Faction heraldry

- Teutonic Order: aged white cloth, black cross, restrained oxblood edging and cool weathered iron.
- Polish forces: red/white cloth with horse-device treatment and warm gold trim; no black Order cross.
- Raiders and hostile forces: muted ochre, brown leather, dark iron and oxblood; no Order cross.
- Neutral townsfolk: parchment, wool, flax, leather and timber tones.

## Interface materials

The HUD uses dark iron, restrained brass, aged parchment and oxblood. The map itself must not read as a field of brown timber: stone, brick, plaster, slate, ceramic tile, thatch, leather, glass, water, soil and vegetation each keep distinct colours and glyph treatment. Electric cyan, neon green and sci-fi styling are excluded.

## QA

Run `npm run verify` and `git diff --check`. Confirm catalogue assets render, roof/facade material families remain distinct, faction insignia do not leak across sides, all 117 tests remain green, desktop/mobile HUD stays within the 100%-height layout, and no simulation/save identifiers have changed.