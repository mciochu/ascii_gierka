import { Container } from "pixi.js";
import { addGlyph, addWord } from "./glyph.ts";
import { TILE_HEIGHT, TILE_WIDTH } from "./grid.ts";

export type TeutonicAssetKind =
  | "keep" | "watchtower" | "wall" | "gate" | "barbican" | "palisade" | "drawbridge"
  | "barracks" | "stables" | "armory" | "stockpile" | "granary"
  | "hovel" | "manor" | "chapel" | "church" | "cathedral" | "monastery" | "inn" | "infirmary" | "well"
  | "woodcutter" | "hunter" | "quarry" | "mine" | "pitch" | "orchard" | "farm" | "wheat-farm" | "hop-farm"
  | "dairy-farm" | "mill" | "bakery" | "brewery" | "smithy" | "bowyer" | "poleturner" | "tannery"
  | "armourer" | "ox-tether" | "market" | "garden" | "gallows"
  | "trebuchet" | "mangonel" | "battering-ram" | "siege-tower" | "bridge" | "wagon" | "ox-cart" | "camp" | "shrine"
  | "knight" | "sergeant" | "spearman" | "crossbowman" | "archer" | "cavalry" | "villager" | "priest" | "lord"
  | "banner-bearer" | "scout" | "engineer" | "miner" | "messenger"
  | "swordsman" | "maceman" | "slave" | "assassin" | "raider" | "arab-archer" | "horse-archer"
  | "pikeman" | "slinger" | "arab-swordsman" | "fire-thrower" | "black-monk" | "ladderman" | "war-dog";

export interface TeutonicAssetOptions {
  scale?: number;
  faction?: "order" | "polish" | "neutral" | "enemy";
  entityId?: string | number;
  label?: string;
  heraldry?: boolean;
  shadow?: boolean;
  /** Physical map footprint in cells. Overrides the art catalogue size. */
  footprint?: { width: number; height: number };
}

export interface TeutonicAssetStats {
  width: number;
  height: number;
  glyphs: number;
  category: "fortress" | "town" | "industry" | "siege" | "unit" | "nature";
  /** Full reserved area in world units; building glyphs are kept strictly inside it. */
  worldBounds?: { width: number; height: number };
}

const C = {
  // Masonry: pale limestone, weathered granite and red brick are kept separate.
  stone: "#aab5b5",
  stoneMid: "#879798",
  limestone: "#e5ddc9",
  limestoneWarm: "#c7b99f",
  stoneDark: "#536368",
  mortar: "#778286",
  brick: "#a65343",
  brickLight: "#d17c62",
  brickDark: "#633b38",
  // Roofs: northern blue-grey slate, burnt clay tile and straw thatch.
  roof: "#344a5c",
  roofLight: "#78909b",
  tile: "#974c3f",
  tileLight: "#d88365",
  thatch: "#9b7945",
  thatchLight: "#d0b16d",
  // Wood should read as trim and structure, never the dominant building material.
  timber: "#48372d",
  timberLight: "#806047",
  plaster: "#d9d1bf",
  plasterShade: "#b5ad9d",
  sandstone: "#ad9672",
  soil: "#514638",
  earth: "#88745b",
  grass: "#587348",
  leaf: "#5c7949",
  leafLight: "#a2b36e",
  water: "#3d7e9c",
  iron: "#69797d",
  steel: "#c9d1cf",
  gold: "#d7b86f",
  parchment: "#dfd3b7",
  cloth: "#e4dfd1",
  white: "#f2eee3",
  red: "#96372f",
  redLight: "#c05a45",
  black: "#191c19",
  shadow: "#080907",
  castShadow: "#29271f",
  window: "#8ebbc5",
  skin: "#bd8968",
  leather: "#76503b",
  wheat: "#c4a35d",
  fire: "#e99a55",
  smoke: "#a0a8a5",
  purple: "#716071"
} as const;

const ORDER = { cloth: C.white, shadow: C.black, trim: C.red, metal: C.steel };
const POLISH = { cloth: "#e5e0d1", shadow: C.red, trim: "#b4463c", metal: C.steel };
const ENEMY = { cloth: "#b7a18a", shadow: "#332921", trim: "#9b5b39", metal: "#b1aaa0" };
const NEUTRAL = { cloth: "#b4b99a", shadow: C.black, trim: "#72784c", metal: C.iron };

const ASSET_CATEGORIES: Record<TeutonicAssetKind, TeutonicAssetStats["category"]> = {
  keep: "fortress", watchtower: "fortress", wall: "fortress", gate: "fortress",
  barbican: "fortress", palisade: "fortress", drawbridge: "fortress",
  barracks: "fortress", stables: "fortress", armory: "fortress", stockpile: "industry", granary: "industry",
  hovel: "town", manor: "town", chapel: "town", church: "town", cathedral: "town", monastery: "town",
  inn: "town", infirmary: "town", well: "industry",
  woodcutter: "industry", hunter: "industry", quarry: "industry", mine: "industry", pitch: "industry",
  orchard: "nature", farm: "nature", "wheat-farm": "nature", "hop-farm": "nature", "dairy-farm": "nature",
  mill: "industry", bakery: "industry", brewery: "industry", smithy: "industry", bowyer: "industry",
  poleturner: "industry", tannery: "industry", armourer: "industry", "ox-tether": "industry",
  market: "industry", garden: "nature", gallows: "town",
  trebuchet: "siege", mangonel: "siege", "battering-ram": "siege", "siege-tower": "siege",
  bridge: "fortress", wagon: "siege", "ox-cart": "siege", camp: "siege", shrine: "town",
  knight: "unit", sergeant: "unit", spearman: "unit", crossbowman: "unit", archer: "unit",
  cavalry: "unit", villager: "unit", priest: "unit", lord: "unit", "banner-bearer": "unit",
  scout: "unit", engineer: "unit", miner: "unit", messenger: "unit", swordsman: "unit",
  maceman: "unit", slave: "unit", assassin: "unit", raider: "unit", "arab-archer": "unit", "horse-archer": "unit",
  pikeman: "unit", slinger: "unit", "arab-swordsman": "unit", "fire-thrower": "unit", "black-monk": "unit", ladderman:"unit", "war-dog":"unit"
};

type FactionPalette = { cloth: string; shadow: string; trim: string; metal: string };

function familyPalette(faction: TeutonicAssetOptions["faction"]): FactionPalette {
  switch (faction) {
    case "polish": return POLISH;
    case "enemy": return ENEMY;
    case "neutral": return NEUTRAL;
    default: return ORDER;
  }
}

type StructureStampId =
  | "keep" | "tower" | "wall" | "gate" | "palisade" | "barracks" | "stables"
  | "armory" | "storage" | "house" | "manor" | "chapel" | "cathedral" | "monastery"
  | "infirmary" | "barbican" | "workshop" | "sawmill" | "hunter" | "farm" | "orchard"
  | "quarry" | "mine" | "pitch" | "bakery" | "brewery" | "smithy" | "bowyer" | "tannery"
  | "ox-tether" | "well" | "market" | "mill" | "siege" | "camp" | "garden" | "gallows" | "cart";

const TOP_DOWN_STAMPS: Record<StructureStampId, readonly string[]> = {
  keep: ["  ▓▓▓  ", " ▓▒▒▒▓ ", "▓▒▒▒▒▒▓", "▓▒✠▒▒▒▓", "▓▒▒▒▒▒▓", " ▓▒▒▒▓ ", "  ▓▓▓  "],
  tower: [" ▓▓▓ ", "▓▒▒▒▓", "▓▒✠▒▓", "▓▒▒▒▓", " ▓▓▓ "],
  wall: ["▓▓▓", "▒▒▒", "▓▓▓"],
  gate: ["▓ ▓", "▓▓▓", "ttt"],
  palisade: ["tTt", "TTT", "tTt"],
  barracks: [" ▓▓▓▓▓ ", "qQqQqQq", "qQ⚔QqQq", "qQqQqQq", " ▓▓▓▓▓ "],
  stables: [" eEeEe ", "eEeEeEe", "e♞eEeEe", "eEeEeEe", " eEeEe "],
  armory: [" qQqQq ", "qQ▣QqQq", "qQqQqQq", "qQ⚔QqQq", " qQqQq "],
  storage: [" tTtTt ", "tTtTtTt", "tT▣tTtT", "tTtTtTt", " tTtTt "],
  house: [" ▒▒▒ ", "▒fFf▒", "▒f@f▒", " ▒▒▒ "],
  manor: [" qQqQq ", "qQqQqQq", "qQ✠qQqQ", "qQqQqQq", " qQqQq "],
  chapel: ["  qQq  ", " qQqQq ", "qQq†qQq", " qQqQq ", "  qQq  "],
  cathedral: ["   qQq   ", "   qQq   ", "   q†q   ", "qQqQ✠QqQq", "   qQq   ", "   qQq   ", "   qQq   "],
  monastery: [" qQqQq ", "qQqQqQq", "qQ♣q♣qQ", "qQqQqQq", " qQqQq "],
  infirmary: [" eEeEe ", "eEeEeEe", "eE✚EeEe", "eEeEeEe", " eEeEe "],
  barbican: ["▓▓▓   ▓▓▓", "▓▒▓   ▓▒▓", "▓✠▓ttt▓✠▓", "  ttttt  "],
  workshop: [" eEe ", "eEeEe", "eE⚒Ee", " eEe "],
  sawmill: [" tTtTt ", "tTtTtTt", "tT⚒tTtT", " tTtTt "],
  hunter: [" fFf ", "fFfFf", "f†fFf", " fFf "],
  farm: [" f f f f ", "f F f F f", " f f f f ", "  fFfFf  "],
  orchard: [" ♣   ♣ ", "  ♣ ♣  ", "♣  ♣  ♣", "  ♣ ♣  ", " ♣   ♣ "],
  quarry: [" ▓◆▓◆▓ ", "▓▒▓▒▓▒▓", " ▓◆▓◆▓ "],
  mine: [" ▓▓▓▓▓ ", "▓▒▓▒▓▒▓", "▓▒◆▒◆▒▓", " ▓▓▓▓▓ "],
  pitch: [" ▓▓▓▓▓ ", "▓≈≈≈≈≈▓", "▓≈◉≈≈≈▓", "▓≈≈≈≈≈▓", " ▓▓▓▓▓ "],
  bakery: [" eEe ", "eEeEe", "e♨eEe", " eEe "],
  brewery: [" eEe ", "e◉eEe", "eEeEe", " eEe "],
  smithy: [" eEe ", "eEeEe", "e⚒eEe", " eEe "],
  bowyer: [" tTt ", "tT⌒Tt", "tT╱Tt", " tTt "],
  tannery: [" tTt ", "tT◩Tt", "tTtTt", " tTt "],
  "ox-tether": [" tTt ", "t♉Tt", "t♉Tt", " tTt "],
  well: [" ▓▓▓ ", "▓▒▒▒▓", "▓▒◉▒▓", " ▓▓▓ "],
  market: [" tTtTt ", "tT⚑TtTt", "tTtTtTt", " tTtTt "],
  mill: ["   q   ", "  qQq  ", "qQq✣qQq", "  q◉q  ", "  qQq  ", "   q   "],
  siege: [" tTtTt ", "tTtTtTt", "tT⚒tTtT", " tTtTt "],
  camp: [" fFf ", "fF⚑Ff", "fFfFf", " fFf "],
  garden: ["♣ ✿ ♣", " ▒▒▒ ", "✿♣✿♣✿", " ▒▒▒ ", "♣ ✿ ♣"],
  gallows: [" tTt ", "t   t", "t † t", "t   t", " tTt "],
  cart: [" tTt ", "t o t", " tTt ", " o   o "]
};

const STRUCTURE_STAMPS: Partial<Record<TeutonicAssetKind, StructureStampId>> = {
  keep: "keep", watchtower: "tower", wall: "wall", gate: "gate", barbican: "barbican",
  palisade: "palisade", drawbridge: "gate",
  barracks: "barracks", stables: "stables", armory: "armory", stockpile: "storage", granary: "storage",
  hovel: "house", manor: "manor", chapel: "chapel", church: "chapel", cathedral: "cathedral",
  monastery: "monastery", inn: "house", infirmary: "infirmary", well: "well", shrine: "chapel",
  woodcutter: "sawmill", hunter: "hunter", quarry: "quarry", mine: "mine", pitch: "pitch",
  orchard: "orchard", farm: "farm", "wheat-farm": "farm", "hop-farm": "farm", "dairy-farm": "farm",
  mill: "mill", bakery: "bakery", brewery: "brewery", smithy: "smithy", bowyer: "bowyer",
  poleturner: "sawmill", tannery: "tannery", armourer: "armory", "ox-tether": "ox-tether",
  market: "market", garden: "garden", gallows: "gallows",
  trebuchet: "siege", mangonel: "siege", "battering-ram": "siege", "siege-tower": "siege",
  bridge: "gate", wagon: "cart", "ox-cart": "cart", camp: "camp"
};

export const UNIT_SYMBOLS: Readonly<Record<string, { glyph: string; accent?: string }>> = Object.freeze({
  spearman: { glyph: "†" },
  pikeman: { glyph: "╫" },
  slinger: { glyph: "o" },
  "arab-swordsman": { glyph: "‡" },
  "fire-thrower": { glyph: "*" },
  "black-monk": { glyph: "¶" },
  ladderman: {glyph:"H"},
  "war-dog":{glyph:"d"},
  swordsman: { glyph: "⚔" },
  maceman: { glyph: "M" },
  slave: { glyph: "s" },
  assassin: { glyph: "!" },
  raider: { glyph: "R" },
  sergeant: { glyph: "╋" },
  archer: { glyph: ">" },
  "arab-archer": { glyph: "»" },
  crossbowman: { glyph: "╳" },
  scout: { glyph: "^" },
  cavalry: { glyph: "♞" },
  knight: { glyph: "♞", accent: "✠" },
  "horse-archer": { glyph: "♞", accent: ">" },
  villager: { glyph: "♟" },
  priest: { glyph: "+" },
  engineer: { glyph: "⚒" },
  miner: { glyph: "◆" },
  messenger: { glyph: "›" },
  "banner-bearer": { glyph: "⚑" },
  lord: { glyph: "♚", accent: "⚑" }
});

const UNIT_SIGNS = UNIT_SYMBOLS;

const STRUCTURE_GLYPH_COLORS: Record<string, string> = {
  "#": C.stone, "▓": C.stoneDark, "▒": C.limestoneWarm, "░": C.limestone,
  "+": C.stone, "q": C.roof, "Q": C.roofLight,
  "e": C.tile, "E": C.tileLight, "f": C.thatch, "F": C.thatchLight,
  "t": C.timber, "T": C.timberLight, "o": C.window, "@": C.shadow,
  "g": C.gold, "*": C.fire, "♣": C.leaf, "✿": C.leafLight,
  "♞": C.leather, "†": C.gold, "⚑": C.red, "⚔": C.steel,
  "▣": C.steel, "≈": C.water, "◉": C.water, "◆": C.stoneMid, "✚": C.redLight, "♨": C.fire, "♉": C.leather, "◩": C.leather, "⌒": C.timberLight, "╱": C.timberLight,
  "✣": C.gold, "⚒": C.iron, "s": C.wheat, "l": C.leaf, "L": C.leafLight
};

function structureStampFor(kind: TeutonicAssetKind, category: TeutonicAssetStats["category"]): StructureStampId {
  if (STRUCTURE_STAMPS[kind]) return STRUCTURE_STAMPS[kind]!;
  if (category === "fortress") return "tower";
  if (category === "town") return "house";
  if (category === "nature") return "garden";
  if (category === "siege") return "siege";
  return "workshop";
}

function structureFootprintCells(kind: TeutonicAssetKind): { width: number; height: number } {
  // Default art dimensions mirror placement.ts; world.ts passes explicit footprints for variants.
  if (kind === "keep" || kind === "cathedral") return { width: 5, height: 5 };
  if (kind === "barracks" || kind === "church" || kind === "stockpile" ||
      kind === "granary" || kind === "armory" || kind === "orchard" ||
      kind === "wheat-farm" || kind === "hop-farm" || kind === "dairy-farm") return { width: 4, height: 4 };
  if (kind === "quarry") return { width: 4, height: 3 };
  if (kind === "watchtower" || kind === "hovel" || kind === "garden" || kind === "gallows") return { width: 2, height: 2 };
  if (kind === "wall" || kind === "gate" || kind === "palisade" || kind === "drawbridge" || kind === "bridge") return { width: 1, height: 1 };
  return { width: 3, height: 3 };
}

function drawUnitToken(
  parent: Container,
  kind: TeutonicAssetKind,
  x: number,
  y: number,
  options: TeutonicAssetOptions
): TeutonicAssetStats {
  const scale = clamp(options.scale ?? 1, 0.35, 2.4);
  const faction = options.faction ?? "order";
  const colors = familyPalette(faction);
  const sign = UNIT_SIGNS[kind] ?? { glyph: "♟" };
  const heraldicAccent = sign.accent;
  const size = 23 * scale;
  if (options.shadow !== false) {
    addGlyph(parent, {
      char: "░",
      x: x + size * 0.04,
      y: y + size * 0.2,
      size: size * 0.62,
      color: C.castShadow,
      alpha: 0.72,
      material: "unit",
      visualLift: 0,
      ...(options.entityId !== undefined ? { entityId: options.entityId } : {})
    });
  }
  addGlyph(parent, {
    char: sign.glyph,
    x, y, size,
    color: colors.cloth,
    weight: "bold",
    material: "unit",
    height: 0.76,
    stroke: "#080907",
    strokeWidth: 0.9,
    brightness: 1.08,
    visualLift: 5,
    ...(options.entityId !== undefined ? { entityId: options.entityId } : {})
  });
  let glyphs = 1;
  if (heraldicAccent) {
    addGlyph(parent, {
      char: heraldicAccent,
      x: x + size * 0.34,
      y: y - size * 0.28,
      size: size * 0.46,
      color: colors.trim,
      weight: "bold",
      material: "unit",
      height: 0.42,
      visualLift: 7,
      ...(options.entityId !== undefined ? { entityId: options.entityId } : {})
    });
    glyphs += 1;
  }
  if (options.label) {
    addWord(parent, options.label.toLocaleUpperCase("pl-PL"), x, y + size * 0.8, 6.8 * scale, C.gold, 0.7);
  }
  return { width: sign.accent ? 2 : 1, height: 1, glyphs, category: "unit" };
}

function structureVisualHeight(kind: TeutonicAssetKind, category: TeutonicAssetStats["category"], footprint: { width: number; height: number }): number {
  if (category === "nature" || category === "siege") return 0;
  if (kind === "keep") return 34;
  if (kind === "watchtower" || kind === "cathedral" || kind === "monastery") return 30;
  if (kind === "mill" || kind === "church" || kind === "barbican") return 24;
  if (kind === "barracks" || kind === "stables" || kind === "armory" || kind === "stockpile" || kind === "granary") return 19;
  if (kind === "wall" || kind === "gate" || kind === "palisade" || kind === "drawbridge" || kind === "bridge") return 8;
  if (footprint.width >= 4 || footprint.height >= 4) return 17;
  return 13;
}

function drawTopDownStructure(
  parent: Container,
  kind: TeutonicAssetKind,
  x: number,
  y: number,
  options: TeutonicAssetOptions
): TeutonicAssetStats {
  const category = ASSET_CATEGORIES[kind];
  const stampId = structureStampFor(kind, category);
  const rows = TOP_DOWN_STAMPS[stampId];
  const chars = rows.map(row => Array.from(row));
  const width = Math.max(...chars.map(row => row.length));
  const height = chars.length;

  // scale controls occupancy only; it can never enlarge the gameplay footprint.
  const occupancy = clamp(options.scale ?? 1, 0.45, 0.94);
  const footprint = options.footprint ?? structureFootprintCells(kind);
  const boundsWidth = Math.max(1, footprint.width) * TILE_WIDTH;
  const boundsHeight = Math.max(1, footprint.height) * TILE_HEIGHT;
  const worldWidth = boundsWidth * occupancy;
  const worldHeight = boundsHeight * occupancy;
  const stepX = worldWidth / Math.max(1, width);
  const stepY = worldHeight / Math.max(1, height);
  const glyphSize = Math.max(1, Math.min(stepX, stepY) * 0.76);
  const centerCol = (width - 1) / 2;
  const centerRow = (height - 1) / 2;
  const colors = familyPalette(options.faction ?? "order");
  const roofLift = structureVisualHeight(kind, category, footprint);
  let glyphCount = 0;

  // A soft ground shadow sits on the original footprint plane.
  if (options.shadow !== false && category !== "nature" && category !== "siege") {
    const shadowSize = glyphSize * 0.78;
    for (let col = 0; col < width; col += 1) {
      addGlyph(parent, {
        char: "░",
        x: x + (col - centerCol) * stepX,
        y: y + (height - 1 - centerRow) * stepY,
        size: shadowSize,
        color: C.castShadow,
        alpha: 0.54,
        material: "building",
        visualLift: 0
      });
      glyphCount += 1;
    }
    for (let row = 0; row < height - 1; row += 1) {
      addGlyph(parent, {
        char: "░",
        x: x + (width - 1 - centerCol) * stepX,
        y: y + (row - centerRow) * stepY,
        size: shadowSize,
        color: C.castShadow,
        alpha: 0.48,
        material: "building",
        visualLift: 0
      });
      glyphCount += 1;
    }
  }

  // Two camera-facing facade strips are drawn as vertically stacked ASCII marks.
  // Their anchors stay inside the footprint; only visualLift moves the marks upward.
  if (roofLift > 0) {
    const tiers = Math.max(2, Math.min(4, Math.ceil(roofLift / Math.max(5, glyphSize * 0.62))));
    const frontFace = ["▥", "▓", "▤", "▒"] as const;
    const sideFace = ["▨", "▒", "▓", "▦"] as const;
    for (let tier = 0; tier < tiers; tier += 1) {
      const lift = roofLift * (tier / tiers);
      const shadeIndex = tier % frontFace.length;
      for (let col = 0; col < width; col += 1) {
        addGlyph(parent, {
          char: frontFace[(col + shadeIndex) % frontFace.length]!,
          x: x + (col - centerCol) * stepX,
          y: y + (height - 1 - centerRow) * stepY,
          size: glyphSize * 0.76,
          color: tier === 0 ? C.stoneDark : C.stoneMid,
          alpha: 0.96,
          weight: "bold",
          material: "building",
          visualLift: lift
        });
        glyphCount += 1;
      }
      for (let row = 0; row < height - 1; row += 1) {
        addGlyph(parent, {
          char: sideFace[(row + shadeIndex + 1) % sideFace.length]!,
          x: x + (width - 1 - centerCol) * stepX,
          y: y + (row - centerRow) * stepY,
          size: glyphSize * 0.74,
          color: tier === 0 ? C.stoneMid : C.limestoneWarm,
          alpha: 0.95,
          weight: "bold",
          material: "building",
          visualLift: lift
        });
        glyphCount += 1;
      }
    }
  }

  // Elevated roof plane. This changes rendering only, never the building anchor,
  // footprint reservation, pathfinding or collision geometry.
  for (let row = 0; row < height; row += 1) {
    const line = chars[row] ?? [];
    for (let col = 0; col < line.length; col += 1) {
      const char = line[col] ?? " ";
      if (char === " ") continue;
      const stone = char === "▓" || char === "▒" || char === "░" || char === "+" || char === "#";
      const roof = "qQeEfF".includes(char);
      const detail = "†⚑⚔✠g*◉✣⚒▣✚♨♞◆⌒╱◩♉".includes(char);
      const materialColor = STRUCTURE_GLYPH_COLORS[char] ?? C.stone;
      const color = char === "†" || char === "⚑" || char === "✠" || char === "✚"
        ? colors.trim
        : char === "⚔" || char === "⚒" || char === "▣"
          ? colors.metal
          : shade(materialColor, 1);
      addGlyph(parent, {
        char,
        x: x + (col - centerCol) * stepX,
        y: y + (row - centerRow) * stepY,
        size: glyphSize * (detail ? 0.92 : 1),
        color,
        alpha: detail ? 0.98 : 0.94,
        weight: stone || detail || roof ? "bold" : "normal",
        material: "building",
        height: stone ? 0.58 : roof ? 0.46 : 0.42,
        brightness: char === "@" ? 0.62 : char === "o" ? 1.12 : 1,
        stroke: stone ? C.stoneDark : roof ? C.shadow : undefined,
        strokeWidth: stone || roof ? 0.38 : 0,
        visualLift: roofLift,
        ...(options.entityId !== undefined ? { entityId: options.entityId } : {})
      });
      glyphCount += 1;
    }
  }

  if (options.heraldry === true && stampId !== "wall" && stampId !== "palisade") {
    addGlyph(parent, {
      char: "⚑", x, y, size: glyphSize * 0.72, color: colors.trim,
      weight: "bold", material: "building", height: 0.42,
      visualLift: roofLift + 4,
      ...(options.entityId !== undefined ? { entityId: options.entityId } : {})
    });
    glyphCount += 1;
  }

  return { width, height, glyphs: glyphCount, category, worldBounds: { width: boundsWidth, height: boundsHeight } };
}

export function drawTeutonicAsset(
  parent: Container,
  kind: TeutonicAssetKind,
  x: number,
  y: number,
  options: TeutonicAssetOptions = {}
): TeutonicAssetStats {
  if (!Object.prototype.hasOwnProperty.call(ASSET_CATEGORIES, kind)) {
    throw new RangeError("Unknown Teutonic asset: " + kind);
  }
  return ASSET_CATEGORIES[kind] === "unit"
    ? drawUnitToken(parent, kind, x, y, options)
    : drawTopDownStructure(parent, kind, x, y, options);
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Number.isFinite(value) ? value : min));
}

function shade(hex: string, factor: number): string {
  const raw = hex.replace("#", "");
  const value = Number.parseInt(raw.length === 3 ? raw.split("").map(c => c + c).join("") : raw, 16);
  if (!Number.isFinite(value)) return hex;
  const r = Math.min(255, Math.round(((value >> 16) & 255) * factor));
  const g = Math.min(255, Math.round(((value >> 8) & 255) * factor));
  const b = Math.min(255, Math.round((value & 255) * factor));
  return "#" + [r, g, b].map(channel => channel.toString(16).padStart(2, "0")).join("");
}

export const TEUTONIC_PALETTE = C;
export const TEUTONIC_ASSET_KINDS = Object.freeze(Object.keys(ASSET_CATEGORIES) as TeutonicAssetKind[]);
