import { Container } from "pixi.js";
import { addGlyph, addWord } from "./glyph.ts";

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
  | "swordsman" | "maceman" | "slave" | "assassin" | "raider" | "arab-archer" | "horse-archer";

export interface TeutonicAssetOptions {
  scale?: number;
  faction?: "order" | "polish" | "neutral" | "enemy";
  entityId?: string | number;
  label?: string;
  heraldry?: boolean;
  shadow?: boolean;
}

export interface TeutonicAssetStats {
  width: number;
  height: number;
  glyphs: number;
  category: "fortress" | "town" | "industry" | "siege" | "unit" | "nature";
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
  maceman: "unit", slave: "unit", assassin: "unit", raider: "unit", "arab-archer": "unit", "horse-archer": "unit"
};

const HERALDIC = new Set<TeutonicAssetKind>([
  "keep", "watchtower", "gate", "barbican", "barracks", "armory",
  "manor", "chapel", "church", "cathedral", "monastery", "shrine"
]);
const SMOKE = new Set<TeutonicAssetKind>(["bakery", "brewery", "smithy", "pitch"]);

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
  keep: [
    "   +▓▓▓▓▓▓▓+   ",
    "  ▓▒▒▒▒▒▒▒▒▓  ",
    " ▓▒qQqQqQqQ▒▓ ",
    "▓▒qQqQqQqQqQ▒▓",
    "▓▒QqQq✠QqQqQ▒▓",
    "▓▒qQqQqQqQqQ▒▓",
    " ▓▒qQqQqQqQ▒▓ ",
    "  ▓▒▒▒▒▒▒▒▓  ",
    "   +▓▓▓▓▓▓+   "
  ],
  tower: [
    "   ▓▓▓▓▓   ",
    "  ▓qQqQq▓  ",
    " ▓qQqQqQq▓ ",
    "▓qQqQqQqQq▓",
    "▓qQq✠qQqQq▓",
    "▓qQqQqQqQq▓",
    " ▓qQqQqQq▓ ",
    "  ▓qQqQq▓  ",
    "   ▓▓▓▓▓   "
  ],
  wall: [
    "▓+▓+▓+▓+▓+▓+▓",
    "▓▓▓▓▓▓▓▓▓▓▓▓▓",
    "▒▒▒▒▒▒▒▒▒▒▒▒▒"
  ],
  gate: [
    "  ▓▓▓▓▓  ▓▓▓▓▓  ",
    " ▓▒▒▒▓  ▓▒▒▒▓ ",
    "▓▒▒▒▓    ▓▒▒▒▓",
    "▓▓▓▓▒▓tt▓▒▓▓▓▓",
    "   ttttttttt   ",
    "   ttttttttt   ",
    "  ▓▓▓▓▓▓▓▓▓▓  "
  ],
  palisade: [
    "tTtTtTtTtTtTt",
    "TTTTTTTTTTTTT",
    "tTtTtTtTtTtTt"
  ],
  barracks: [
    "  ▓▓▓▓▓▓▓▓▓▓▓  ",
    " ▓▒qQqQqQqQq▒▓ ",
    "▓▒qQqQqQqQqQq▒▓",
    "▓▒QqQqQqQqQqQ▒▓",
    "▓▒qQq⚔QqQqQqQ▒▓",
    "▓▒QqQqQqQqQqQ▒▓",
    "▓▒qQqQqQqQqQq▒▓",
    " ▓▒▒▒▒▒▒▒▒▒▒▓ ",
    "  ▓▓▓▓▓▓▓▓▓▓▓  "
  ],
  stables: [
    "  ▓▓▓▓▓▓▓▓▓▓▓  ",
    " ▓▒eEeEeEeEe▒▓ ",
    "▓▒eEeEeEeEeEe▒▓",
    "▓▒Ee♞eEe♞eEeE▒▓",
    "▓▒eEeEeEeEeEe▒▓",
    "▓▒Ee♞eEe♞eEeE▒▓",
    "▓▒eEeEeEeEeEe▒▓",
    " ▓▒▒▒▒▒▒▒▒▒▒▓ ",
    "  ▓▓▓▓▓▓▓▓▓▓▓  "
  ],
  armory: [
    "   ▓▓▓▓▓▓▓▓▓   ",
    " ▓▒qQqQqQqQq▒▓ ",
    "▓▒qQ▣qQ▣qQqQq▒▓",
    "▓▒QqQqQqQqQqQ▒▓",
    "▓▒qQq⚔qQqQqQq▒▓",
    "▓▒QqQqQqQqQqQ▒▓",
    "▓▒qQ▣qQ▣qQqQq▒▓",
    " ▓▒▒▒▒▒▒▒▒▒▓ ",
    "   ▓▓▓▓▓▓▓▓▓   "
  ],
  storage: [
    "  ▓▓▓▓▓▓▓▓▓  ",
    " ▓▒eEeEeEe▒▓ ",
    "▓▒e▣Ee▣Ee▣e▒▓",
    "▓▒EeEeEeEeE▒▓",
    "▓▒e▣Ee▣Ee▣e▒▓",
    "▓▒EeEeEeEeE▒▓",
    " ▓▒eEeEeEe▒▓ ",
    "  ▓▓▓▓▓▓▓▓▓  "
  ],
  house: [
    "  ▒▒▒▒▒  ",
    " ▒fFfFf▒ ",
    "▒fFfFfFf▒",
    "▒fFf@fFf▒",
    "▒fFfFfFf▒",
    " ▒fFfFf▒ ",
    "  ▒▒▒▒▒  "
  ],
  manor: [
    "  ▓▓▓▓▓▓▓▓▓  ",
    " ▓▒qQqQqQqQ▒▓ ",
    "▓▒qQqQqQqQqQ▒▓",
    "▓▒QqQqgQqQqQq▒▓",
    "▓▒qQq✠QqQqQqQ▒▓",
    "▓▒QqQqQqQqQqQ▒▓",
    "▓▒qQqQqQqQqQq▒▓",
    " ▓▒▒▒▒▒▒▒▒▒▓ ",
    "  ▓▓▓▓▓▓▓▓▓  "
  ],
  chapel: [
    "   ▓▓▓▓▓   ",
    "  ▓qQqQq▓  ",
    " ▓qQqQqQq▓ ",
    " ▓qQqQqQq▓ ",
    " ▓qQq†qQq▓ ",
    " ▓qQqQqQq▓ ",
    " ▓qQqQqQq▓ ",
    " ▓qQqQqQq▓ ",
    " ▓qQqQqQq▓ ",
    "  ▓qQqQq▓  ",
    "   ▓▓▓▓▓   "
  ],
  cathedral: [
    "       ▓▓▓▓▓       ",
    "       ▓qQq▓       ",
    "       ▓q†q▓       ",
    "       ▓qQq▓       ",
    "▓▓▓▓▓▓▓▓qQq▓▓▓▓▓▓▓▓",
    "▓qQqQqQqQ✠QqQqQqQq▓",
    "▓qQqQqQqQqQqQqQqQq▓",
    "▓▓▓▓▓▓▓▓qQq▓▓▓▓▓▓▓▓",
    "       ▓qQq▓       ",
    "       ▓qQq▓       ",
    "       ▓▓@▓▓       "
  ],
  monastery: [
    " ▓▓▓▓▓▓▓▓▓▓▓▓▓ ",
    "▓qQqQqQqQqQqQq▓",
    "▓qQqQqQqQqQqQq▓",
    "▓qQqQq♣q♣qQqQq▓",
    "▓qQq♣✿♣✿♣QqQq▓",
    "▓qQqQq♣♣qQqQq▓",
    "▓qQqQqQqQqQqQq▓",
    " ▓▓▓▓▓▓@▓▓▓▓▓▓ "
  ],
  infirmary: [
    "  ▓▓▓▓▓▓▓▓▓  ",
    " ▓▒eEeEeEe▒▓ ",
    "▓▒eEe✚EeEeE▒▓",
    "▓▒EeEeEeEeE▒▓",
    "▓▒eEe▣Ee▣eE▒▓",
    "▓▒EeEeEeEeE▒▓",
    " ▓▒eEeEeEe▒▓ ",
    "  ▓▓▓▓▓▓▓▓▓  "
  ],
  barbican: [
    "▓▓▓▓▓▓▓   ▓▓▓▓▓▓▓",
    "▓qQqQq▓   ▓qQqQq▓",
    "▓q✠qQq▓   ▓q✠qQq▓",
    "▓▓▓▓▓▓▓ttt▓▓▓▓▓▓▓",
    "      ttttt      ",
    "      ttttt      ",
    "     ▓▓▓▓▓▓▓     "
  ],
  workshop: [
    "  ▓▓▓▓▓▓▓  ",
    " ▓▒eEeEe▒▓ ",
    "▓▒eEeEeEe▒▓",
    "▓▒EeE*eEeE▒▓",
    "▓▒eEeEeEe▒▓",
    " ▓▒▒▒@▒▒▓ ",
    "  ▓▓▓▓▓▓▓  "
  ],
  sawmill: [
    "  tTttTttTt  ",
    " tT▓▓▓▓▓▓Tt ",
    "tT▓eEeEeE▓Tt",
    "tT▓eEe⚒eE▓Tt",
    " tT▓▓▓▓▓▓Tt ",
    "  tTtTtTtT  "
  ],
  hunter: [
    "   ▒▒▒▒▒   ",
    "  ▒fFfFf▒  ",
    " ▒fFf@fFf▒ ",
    " ▒fFfFfFf▒ ",
    "  ▒fF†Ff▒  ",
    "   ▒▒▒▒▒   "
  ],
  mine: [
    "   ▓▓▓▓▓▓   ",
    "  ▓░▓▓▓░▓  ",
    " ▓░▓@@@▓░▓ ",
    "▓░▓@@@@@▓░▓",
    " ▓░▓▓▓▓▓░▓ ",
    "  tTtTtTt  ",
    "   o   o   "
  ],
  pitch: [
    "  ▓▓▓▓▓▓▓  ",
    " ▓░▓▓▓▓▓░▓ ",
    "▓░▓@@@@@▓░▓",
    "▓░@@≈≈≈@@░▓",
    "▓░@@≈◉≈@@░▓",
    "▓░▓@@@@@▓░▓",
    " ▓░▓▓▓▓▓░▓ "
  ],
  bakery: [
    "  ▓▓▓▓▓▓▓  ",
    " ▓▒eEeEe▒▓ ",
    "▓▒eEeEeEe▒▓",
    "▓▒Ee♨eEeE▒▓",
    "▓▒eEe●EeEe▒▓",
    " ▓▒▒▒@▒▒▓ ",
    "  ▓▓▓▓▓▓▓  "
  ],
  brewery: [
    "  ▓▓▓▓▓▓▓  ",
    " ▓▒eEeEe▒▓ ",
    "▓▒◉eE◉eEe▒▓",
    "▓▒EeEeEeE▒▓",
    "▓▒eE◉eEeE▒▓",
    " ▓▒▒▒@▒▒▓ ",
    "  ▓▓▓▓▓▓▓  "
  ],
  smithy: [
    "  ▓▓▓▓▓▓▓  ",
    " ▓▒eEeEe▒▓ ",
    "▓▒eEeEeEe▒▓",
    "▓▒Ee⚒*EeE▒▓",
    "▓▒eEe*eEe▒▓",
    " ▓▒▒▒@▒▒▓ ",
    "  ▓▓▓▓▓▓▓  "
  ],
  bowyer: [
    "  ▓▓▓▓▓▓▓  ",
    " ▓▒tTtTt▒▓ ",
    "▓▒tT⌒tTtT▒▓",
    "▓▒tTtTtTtT▒▓",
    "▓▒tT╱tTtTt▒▓",
    " ▓▒▒▒@▒▒▓ ",
    "  ▓▓▓▓▓▓▓  "
  ],
  tannery: [
    "  tTtTtTt  ",
    " tT▒▒▒▒▒Tt ",
    "tT▒◩▒◩▒◩▒Tt",
    "tT▒▒▒▒▒▒▒Tt",
    " tT▒▒▒▒▒Tt ",
    "  tTtTtTt  "
  ],
  "ox-tether": [
    "  tTtTtTt  ",
    " tT▒▒▒▒▒Tt ",
    "tT▒♉♉♉▒Tt",
    "tT▒♉♉♉▒Tt",
    " tT▒▒▒▒▒Tt ",
    "  tTtTtTt  "
  ],
  farm: [
    "    ▒▒▒▒▒▒    ",
    "   ▒fFfFfF▒   ",
    "▒FfFfFfFfFfFf▒",
    "▒fFfFfFfFfFfF▒",
    "▒FfFfFfFfFfFf▒",
    "▒fFfFfFfFfFfF▒",
    "▒FfFfFfFfFfFf▒",
    "   ▒▒▒▒▒▒▒▒   ",
    "    ▓▓@▓▓     "
  ],
  orchard: [
    " ♣ ▒ ♣ ▒ ♣ ",
    "▒♣▒♣▒♣▒♣▒",
    " ♣ ▒ ♣ ▒ ♣ ",
    "▒♣▒♣▒♣▒♣▒",
    " ♣ ▒ ♣ ▒ ♣ ",
    "▒♣▒♣▒♣▒♣▒",
    " ♣ ▒ ♣ ▒ ♣ "
  ],
  quarry: [
    "  ▓░▓░▓░▓  ",
    " ░▓▒▓▒▓▒▓░ ",
    "▓▒▓◆▓▒▓◆▓▒▓",
    "▒▓▓▓@▓▓▓▒▓",
    "▓▒▓◆▓▒▓◆▓▒▓",
    " ░▓▒▓▒▓▒▓░ ",
    "  ▓░▓░▓░▓  "
  ],
  well: [
    "  ▓▓▓▓▓  ",
    " ▓▒▒▒▒▒▓ ",
    "▓▒≈≈≈≈≈▒▓",
    "▓▒≈≈◉≈≈▒▓",
    "▓▒≈≈≈≈≈▒▓",
    " ▓▒▒▒▒▒▓ ",
    "  ▓▓▓▓▓  "
  ],
  market: [
    "  ▓▓▓▓▓▓▓▓▓  ",
    " ▓▒eEeEeEe▒▓ ",
    "▓▒eEe⚑eEeEe▒▓",
    "▓▒EeEeEeEeE▒▓",
    "▓▒tTtTtTtTt▒▓",
    "▓▒TTTTTTTTTT▒▓",
    " ▓▒▒▒▒▒▒▒▒▒▓ ",
    "  ▓▓▓▓▓▓▓▓▓  "
  ],
  mill: [
    "   ▓▓▓▓▓   ",
    "  ▓eEeEe▓  ",
    " ▓eEe✣EeE▓ ",
    "▓eEeEeEeEe▓",
    "▓EeEe◉EeEe▓",
    "▓eEeEeEeEe▓",
    " ▓eEeEeEe▓ ",
    "  ▓eEeEe▓  ",
    "   ▓▓▓▓▓   "
  ],
  siege: [
    "  ▓▓▓▓▓▓▓▓▓▓▓  ",
    " ▓ttTTttTTttt▓ ",
    "▓tTtTtTtTtTtTt▓",
    "▓TtTt⚒tTtTtTt▓",
    "▓tTtTtTtTtTtTt▓",
    " ▓ttTTttTTttt▓ ",
    "  ▓▓▓▓▓▓▓▓▓▓▓  "
  ],
  camp: [
    "   ▒▒▒▒▒   ",
    "  ▒fFfFf▒  ",
    " ▒fF⚑fFf▒ ",
    "▒fFfFfFfF▒",
    " ▒fFfFfF▒ ",
    "  ▒fF@f▒  ",
    "   ▒▒▒▒▒   "
  ],
  garden: [
    "♣  ✿  ♣  ✿",
    " ✿ ▒▒▒ ✿ ",
    "♣ ▒✿▒✿▒ ♣",
    " ✿ ▒▒▒ ✿ ",
    "♣  ✿  ♣  ✿",
    " ✿ ▒▒▒ ✿ ",
    "♣  ✿  ♣  ✿"
  ],
  gallows: [
    "  tttttt  ",
    "  t   t   ",
    "  t   t   ",
    "  t  †t   ",
    "  t   t   ",
    "  tttttt  "
  ],
  cart: [
    "  tTttTt  ",
    " tTtTtTt ",
    "tTt⚑tTtTt",
    " tTtTtTt ",
    "  o   o  "
  ]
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
  "▣": C.steel, "≈": C.water, "◉": C.water, "◆": C.stoneMid,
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

function structureDimensions(kind: TeutonicAssetKind, stamp: StructureStampId): { width: number; height: number } {
  if (kind === "keep") return { width: 112, height: 100 };
  if (kind === "wall") return { width: 90, height: 18 };
  if (kind === "palisade") return { width: 88, height: 19 };
  if (kind === "gate" || kind === "drawbridge" || kind === "bridge") return { width: 84, height: 38 };
  if (kind === "watchtower" || kind === "well" || kind === "hovel" || kind === "shrine" || kind === "garden") {
    return { width: 49, height: 47 };
  }
  if (kind === "cathedral") return { width: 106, height: 112 };
  if (kind === "monastery") return { width: 102, height: 82 };
  if (kind === "church" || kind === "infirmary") return { width: 88, height: 88 };
  if (kind === "barbican") return { width: 102, height: 66 };
  if (kind === "chapel" || kind === "inn" || kind === "gallows") return { width: 64, height: 60 };
  if (kind === "barracks" || kind === "stables" || kind === "stockpile" || kind === "granary" || kind === "manor") {
    return { width: 94, height: 80 };
  }
  if (kind === "armory" || kind === "armourer") return { width: 80, height: 72 };
  if (kind === "orchard" || kind === "farm" || kind === "wheat-farm" || kind === "hop-farm" || kind === "dairy-farm") {
    return { width: 96, height: 82 };
  }
  if (kind === "quarry" || kind === "mine" || kind === "pitch") return { width: 88, height: 76 };
  if (kind === "woodcutter" || kind === "poleturner" || kind === "hunter" || kind === "bakery" || kind === "brewery" ||
      kind === "smithy" || kind === "bowyer" || kind === "tannery" || kind === "ox-tether") {
    return { width: 78, height: 66 };
  }
  if (kind === "market" || kind === "mill") return { width: 84, height: 78 };
  if (kind === "trebuchet" || kind === "mangonel" || kind === "battering-ram" || kind === "siege-tower") {
    return { width: 88, height: 58 };
  }
  if (kind === "wagon" || kind === "ox-cart") return { width: 56, height: 42 };
  if (kind === "camp") return { width: 66, height: 58 };
  if (stamp === "keep" || stamp === "manor") return { width: 96, height: 86 };
  if (stamp === "farm" || stamp === "orchard" || stamp === "garden") return { width: 88, height: 78 };
  return { width: 72, height: 62 };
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
  addGlyph(parent, {
    char: sign.glyph,
    x, y, size,
    color: colors.cloth,
    weight: "bold",
    material: "unit",
    height: 0.76,
    stroke: "#080907",
    strokeWidth: 0.7,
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
      ...(options.entityId !== undefined ? { entityId: options.entityId } : {})
    });
    glyphs += 1;
  }
  if (options.label) {
    addWord(parent, options.label.toLocaleUpperCase("pl-PL"), x, y + size * 0.8, 6.8 * scale, C.gold, 0.7);
  }
  return { width: sign.accent ? 2 : 1, height: 1, glyphs, category: "unit" };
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
  const scale = clamp(options.scale ?? 1, 0.35, 2.4);
  const dimensions = structureDimensions(kind, stampId);
  const worldWidth = dimensions.width * scale;
  const worldHeight = dimensions.height * scale;
  const stepX = worldWidth / Math.max(1, width - 1);
  const stepY = worldHeight / Math.max(1, height - 1);
  const glyphSize = Math.max(4, Math.min(stepX, stepY) * 1.12);
  const centerCol = (width - 1) / 2;
  const centerRow = (height - 1) / 2;
  const colors = familyPalette(options.faction ?? "order");
  let glyphCount = 0;

  for (let row = 0; row < height; row += 1) {
    const line = chars[row] ?? [];
    for (let col = 0; col < line.length; col += 1) {
      const char = line[col] ?? " ";
      if (char === " ") continue;
      const stone = char === "▓" || char === "▒" || char === "░" || char === "+" || char === "#";
      const roof = "qQeEfF".includes(char);
      const detail = "†⚑⚔✠g*◉✣⚒".includes(char);
      const materialColor = STRUCTURE_GLYPH_COLORS[char] ?? C.stone;
      const materialNoise = (row * 7 + col * 13 + kind.length) % 3;
      const materialTint = stone
        ? [0.88, 1, 1.12][materialNoise]!
        : roof ? [0.9, 1, 1.08][materialNoise]! : 1;
      const color = char === "†" || char === "⚑" || char === "✠"
        ? colors.trim
        : char === "⚔" || char === "⚒" || char === "▣"
          ? colors.metal
          : char === "w" ? colors.cloth
            : shade(materialColor, materialTint);
      addGlyph(parent, {
        char,
        x: x + (col - centerCol) * stepX,
        y: y + (row - centerRow) * stepY,
        size: glyphSize * (detail ? 0.92 : 1),
        color,
        alpha: detail ? 0.98 : 0.94,
        weight: stone || detail || roof ? "bold" : "normal",
        material: "building",
        height: stone ? 0.42 : roof ? 0.22 : 0.14,
        brightness: char === "@" ? 0.54 : char === "o" ? 1.18 : 1,
        ...(char === "*" ? { emissive: 0.55, emissiveColor: C.fire, animated: true } : {}),
        ...(options.entityId !== undefined ? { entityId: options.entityId } : {})
      });
      glyphCount += 1;
    }
  }

  if ((options.heraldry ?? HERALDIC.has(kind)) && stampId !== "wall" && stampId !== "palisade") {
    addGlyph(parent, {
      char: "⚑",
      x: x + worldWidth * 0.29,
      y: y - worldHeight * 0.22,
      size: Math.max(7, glyphSize * 0.92),
      color: colors.trim,
      weight: "bold",
      material: "building",
      height: 0.18,
      ...(options.entityId !== undefined ? { entityId: options.entityId } : {})
    });
    glyphCount += 1;
  }

  if (SMOKE.has(kind)) {
    addGlyph(parent, {
      char: "·", x: x + worldWidth * 0.24, y: y - worldHeight * 0.42,
      size: Math.max(6, glyphSize * 0.62), color: C.smoke, alpha: 0.36, material: "vfx", animated: true
    });
    addGlyph(parent, {
      char: "~", x: x + worldWidth * 0.28, y: y - worldHeight * 0.51,
      size: Math.max(6, glyphSize * 0.52), color: C.smoke, alpha: 0.28, material: "vfx", animated: true
    });
    glyphCount += 2;
  }

  if (options.label) {
    addWord(
      parent,
      options.label.toLocaleUpperCase("pl-PL"),
      x,
      y + worldHeight * 0.5 + 7 * scale,
      7.2 * scale,
      C.gold,
      0.72
    );
    glyphCount += Array.from(options.label).length;
  }

  return { width, height, glyphs: glyphCount, category };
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
