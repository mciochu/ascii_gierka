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
  | "banner-bearer" | "scout" | "engineer" | "miner" | "messenger";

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
const ENEMY = { cloth: "#897e6b", shadow: "#332921", trim: "#9b5b39", metal: "#9e9b8c" };
const NEUTRAL = { cloth: C.parchment, shadow: C.black, trim: C.timber, metal: C.iron };

type Pattern = {
  rows: string[];
  category: TeutonicAssetStats["category"];
  palette?: Record<string, string>;
};

const P = {
  "#": C.stone,
  "█": C.stoneMid,
  "▓": C.stoneDark,
  "▒": C.limestoneWarm,
  "░": C.limestone,
  "+": C.limestone,
  ":": C.mortar,
  "-": C.mortar,
  "=": C.brick,
  "r": C.brickLight,
  "d": C.brickDark,
  "^": C.roof,
  "~": C.roofLight,
  "/": C.roof,
  "\\": C.roof,
  "|": C.stoneDark,
  "t": C.timber,
  "T": C.timberLight,
  "w": C.cloth,
  "b": C.black,
  "g": C.gold,
  "o": C.window,
  "@": C.shadow,
  "*": C.fire,
  "s": C.thatchLight,
  "l": C.leaf,
  "L": C.leafLight,
  "♣": C.leaf,
  "✿": C.gold,
  "♞": C.leather,
  "▣": C.steel,
  "†": C.gold,
  "h": C.steel,
  "c": C.skin,
  "p": C.parchment,
  "i": C.iron,
  "R": C.red,
  // Architectural materials used by the per-building material pass.
  "P": C.plaster,
  "v": C.stoneMid,
  "A": C.limestone,
  "a": C.sandstone,
  "M": C.mortar,
  "q": C.roof,
  "Q": C.roofLight,
  "e": C.tile,
  "E": C.tileLight,
  "f": C.thatch,
  "F": C.thatchLight,
  "n": "#4d606d",
  "N": "#92a9b0",
  " ": ""
} satisfies Record<string, string>;

const B: Record<string, Pattern> = {
  keep: {
    category: "fortress",
    rows: [
      "                     +g+                     ",
      "                     |†|                     ",
      "                  +##| |##+                  ",
      "                 /~~~^^^~~~\\                 ",
      "                +###########+                ",
      "   +####+       |##o####o##|       +####+    ",
      "   |####|=======+###########+=======|####|   ",
      "   |####|###########################|####|   ",
      "  +=====+###########################+=====+  ",
      "  |#######################################|  ",
      "  |##o####o#########o#########o####o#####|  ",
      "  |#####################################|  ",
      "  |#########+#################+#########|  ",
      "  |#########|#################|#########|  ",
      "  |#########|#####@@@@@#######|#########|  ",
      "  +=========+=====+===+=========+========+  ",
      "     +####+       |###|       +####+     ",
      "     |####|=======+===+=======|####|     ",
      "     |####|###################|####|     ",
      "     +====+===================+====+"
    ]
  },
  watchtower: {
    category: "fortress",
    rows: [
      "        +####### +",
      "       /=========\\",
      "      /~~^^^g^^^~~\\",
      "     +#############+",
      "     |##o#######o##|",
      "     |#############|",
      "     |#####+++#####|",
      "     |#####|@@@|###|",
      "     |#####|@@@|###|",
      "     |#####|@@@|###|",
      "     |#############|",
      "     |##o#######o##|",
      "     +#############+",
      "       ============ ",
      "        tttttttttt  "
    ]
  },
  wall: {
    category: "fortress",
    rows: [
      "+##+##+##+##+##+",
      "|##############|",
      "|##x####x####x#|",
      "|##############|",
      "+==============+"
    ]
  },
  gate: {
    category: "fortress",
    rows: [
      "   +####+       +####+   ",
      "   |####|       |####|   ",
      "  /======\\     /======\\  ",
      " +########+===+########+ ",
      " |######################| ",
      " |##o################o##| ",
      " |#######+++++++########| ",
      " |#######|ttttt|########| ",
      " |#######|ttttt|########| ",
      " |#######|ttttt|########| ",
      " +=======+=====+========+ "
    ]
  },
  barbican: {
    category: "fortress",
    rows: [
      "       +####+       +####+       ",
      "       |####|       |####|       ",
      "  +====+####+=======+####+====+  ",
      "  |###########################|  ",
      "  |##o####o#########o####o###|  ",
      "  |###########################|  ",
      "  |##########+++++############|  ",
      "  |##########|@@@|############| ",
      "  |##########|@@@|############| ",
      "  +==========+===+============+  "
    ]
  },
  palisade: {
    category: "fortress",
    rows: [
      "  /|  /|  /|  /|  /|  /|  /|  /|",
      "  ||  ||  ||  ||  ||  ||  ||  ||",
      "  ||  ||  ||  ||  ||  ||  ||  ||",
      "  ||==||==||==||==||==||==||==||",
      "  ||  ||  ||  ||  ||  ||  ||  ||",
      "  tt  tt  tt  tt  tt  tt  tt  tt"
    ]
  },
  drawbridge: {
    category: "fortress",
    rows: [
      "     +########+     ",
      "     |########|     ",
      "     |##@@@@##|     ",
      "     +##@@@@##+     ",
      "  ===/========\\===  ",
      " ttt/==========\\ttt ",
      "    |==========|    ",
      "    +==========+    "
    ]
  },
  barracks: {
    category: "fortress",
    rows: [
      "           +###g###+           ",
      "         /===========\\         ",
      "        /~~~^^^g^^^~~~\\        ",
      "       +#################+       ",
      "       |##o####o####o###|       ",
      "       |#################|       ",
      "       |##t###########t##|       ",
      "       |##t##h###h###t##|       ",
      "       |##t###########t##|       ",
      "       +#################+       ",
      "          ============           ",
      "           tttttttttt             "
    ]
  },
  stables: {
    category: "fortress",
    rows: [
      "       +################+       ",
      "     /====================\\     ",
      "    /~~~~~~^^g^^~~~~~~~\\    ",
      "   +######################+   ",
      "   |##t####t####t####t##|   ",
      "   |##t####t####t####t##|   ",
      "   |##@####@####@####@##|   ",
      "   |##♞####♞####♞####♞##|   ",
      "   +======================+   ",
      "      ttttttttttttttttt       "
    ]
  },
  armory: {
    category: "fortress",
    rows: [
      "        +########+        ",
      "      /============\\      ",
      "     /~~~^^g^^~~~\\     ",
      "    +##############+    ",
      "    |##o########o##|    ",
      "    |##############|    ",
      "    |##†###†###†##|    ",
      "    |##h###h###h##|    ",
      "    |##############|    ",
      "    +==============+    ",
      "       ==========       "
    ]
  },
  stockpile: {
    category: "industry",
    rows: [
      "        /=========\\        ",
      "       /###########\\       ",
      "  +===+#############+===+  ",
      "  |###|tttTTTtttTTT|###|  ",
      "  |###|tttTTTtttTTT|###|  ",
      "  |###|###h###h####|###|  ",
      "  |###|############|###|  ",
      "  +===+============+===+  ",
      "      tttttttttttttt       "
    ]
  },
  granary: {
    category: "industry",
    rows: [
      "          +###g###+          ",
      "        /===========\\        ",
      "       /sssssssssssss\\       ",
      "      +#################+      ",
      "      |##s##s##s##s##s##|      ",
      "      |#################|      ",
      "      |##o###########o##|      ",
      "      |#######+++#######|      ",
      "      |#######|@@@|#####|      ",
      "      +=======+===+=====+      ",
      "         sssssssssss           "
    ]
  },
  hovel: {
    category: "town",
    rows: [
      "          /\\          ",
      "         /ss\\         ",
      "        /ssss\\        ",
      "       /ssssss\\       ",
      "      +########+      ",
      "      |ttTTttTT|      ",
      "      |########|      ",
      "      |##o##o##|      ",
      "      |########|      ",
      "      |##@@@###|      ",
      "      +========+      ",
      "       tttttttt       "
    ]
  },
  manor: {
    category: "town",
    rows: [
      "          +####+          ",
      "        /========\\        ",
      "       /~~^^g^^~~~\\       ",
      "  +===+############+===+  ",
      "  |####################|  ",
      "  |##o####o####o####o##|  ",
      "  |####################|  ",
      "  |##t##############t##|  ",
      "  |####################|  ",
      "  |#########@@@########|  ",
      "  +====================+  "
    ]
  },
  chapel: {
    category: "town",
    rows: [
      "             +g+             ",
      "             |†|             ",
      "          +##| |##+          ",
      "         /========\\         ",
      "        /~~~^^^~~~\\        ",
      "       +############+       ",
      "       |##o######o##|       ",
      "       |############|       ",
      "       |#####+++####|       ",
      "       |#####|@@|###|       ",
      "       +=====+==+===+       "
    ]
  },
  church: {
    category: "town",
    rows: [
      "                +g+                ",
      "                |†|                ",
      "             +##| |##+             ",
      "            /=========\\            ",
      "       +===/~~~~^^^~~~~\\===+       ",
      "      /=====================\\      ",
      "     +#########################+     ",
      "     |##o####o####o####o####o##|     ",
      "     |#########################|     ",
      "     |#######+++++++###########|     ",
      "     |#######|@@@@@|###########|     ",
      "     +=======+=====+===========+     "
    ]
  },
  cathedral: {
    category: "town",
    rows: [
      "                  +g+                  ",
      "                  |†|                  ",
      "               +##| |##+               ",
      "              /=========\\              ",
      "         +===/~~~~^^^~~~~\\===+         ",
      "        /=====================\\        ",
      "       /~~^^^g^^~~~~~~~~^^g^^~~~\\       ",
      "      +###########################+      ",
      "      |##o####o####o####o####o##|      ",
      "      |##########################|      ",
      "      |#######o#########o########|      ",
      "      |##########################|      ",
      "      |##########+++++###########|      ",
      "      |##########|@@@|###########|      ",
      "      +==========+===+===========+      "
    ]
  },
  monastery: {
    category: "town",
    rows: [
      "        +####+             +####+        ",
      "        |####|             |####|        ",
      "   +====+####+=============+####+====+   ",
      "   |##################################|   ",
      "   |##o####o####o####o####o####o####o##|   ",
      "   |##################################|   ",
      "   |##+############################+##|   ",
      "   |##|@@@@@@@@@@@@@@@@@@@@@@@@@@@@|##|   ",
      "   |##|@@@@@@@@@@@@@@@@@@@@@@@@@@@@|##|   ",
      "   |##+############################+##|   ",
      "   +==================================+   ",
      "       †          †           †          "
    ]
  },
  inn: {
    category: "town",
    rows: [
      "          /\\          ",
      "         /ss\\         ",
      "        /ssss\\        ",
      "       +########+      ",
      "       |##o##o##|      ",
      "       |########|      ",
      "       |##tTTt##|      ",
      "       |########|      ",
      "       |###@@###|      ",
      "       +========+      ",
      "          tttt         "
    ]
  },
  infirmary: {
    category: "town",
    rows: [
      "        +########+        ",
      "      /============\\      ",
      "     /~~~~~~g~~~~~~~\\     ",
      "    +################+    ",
      "    |##o##o##o##o##o#|    ",
      "    |################|    ",
      "    |########†#######|    ",
      "    |################|    ",
      "    +================+    "
    ]
  },
  well: {
    category: "town",
    rows: [
      "          +######+          ",
      "        /##t####t##\\        ",
      "       |###t####t###|       ",
      "       |##+######+##|       ",
      "       |##|~~~~~~|##|       ",
      "       |##|~~~~~~|##|       ",
      "       +##+======+##+       ",
      "          tttttt             "
    ]
  },
  woodcutter: {
    category: "industry",
    rows: [
      "           ♣llll           ",
      "        ♣llLlllll♣        ",
      "       +############+       ",
      "      /tttttttttttttt\\      ",
      "     /ttTTttTTttTTttTT\\     ",
      "    +##################+    ",
      "    |##o##########o####|    ",
      "    |#######@@@########|    ",
      "    +==================+    ",
      "       tttttt  hhh          "
    ]
  },
  hunter: {
    category: "industry",
    rows: [
      "        ♣lllll♣        ",
      "       +########+       ",
      "      /tttttttttt\\      ",
      "     /ttTTttTTttTT\\     ",
      "    +##############+    ",
      "    |##o########o##|    ",
      "    |######@@@#####|    ",
      "    +==============+    ",
      "       ♞  ♞  ♞          "
    ]
  },
  quarry: {
    category: "industry",
    rows: [
      "       ▲▲▲▲▲▲▲       ",
      "     ▲▓▓▓▓▓▓▓▓▓▲     ",
      "    ▲▓▓+▓▓▓▓+▓▓▓▲    ",
      "   +##############+   ",
      "   |##▒##▒##▒##▒##|   ",
      "   |##############|   ",
      "   |##h####h####h#|   ",
      "   +==============+   ",
      "      ###   ###        "
    ]
  },
  mine: {
    category: "industry",
    rows: [
      "        ▲▓▓▓▓▓▲        ",
      "      ▲▓▓▓▓▓▓▓▓▲      ",
      "     +############+     ",
      "    /tttttttttttttt\\    ",
      "   +################+   ",
      "   |################|   ",
      "   |#######@@#######|   ",
      "   |######@@@@######|   ",
      "   +================+   ",
      "       hhh  hhh          "
    ]
  },
  pitch: {
    category: "industry",
    rows: [
      "          ~~~          ",
      "         ~~~~~         ",
      "           *           ",
      "      +########+       ",
      "    /============\\     ",
      "   /~~~~^^g^^~~~~~\\    ",
      "  +################+   ",
      "  |##o##########o##|   ",
      "  |######@@@#######|   ",
      "  +================+   "
    ]
  },
  orchard: {
    category: "nature",
    rows: [
      "  ♣llLll♣       ♣llLll♣  ",
      " ♣lllllll♣     ♣lllllll♣ ",
      "  ♣llLll♣       ♣llLll♣  ",
      "       ttt         ttt    ",
      "      +##+         +##+   ",
      "  ♣llLll♣       ♣llLll♣  ",
      " ♣lllllll♣     ♣lllllll♣ ",
      "  ♣llLll♣       ♣llLll♣  ",
      "      ttt           ttt   "
    ]
  },
  farm: {
    category: "industry",
    rows: [
      "   s  s  s  s  s  s   ",
      "  s  s  s  s  s  s  s  ",
      "   s  s  s  s  s  s   ",
      "  s  s  s  s  s  s  s  ",
      "   s  s  s  s  s  s   ",
      "  s  s  s  s  s  s  s  ",
      "  ::::::::::::::::::: ",
      "       ttttttt         "
    ]
  },
  "wheat-farm": {
    category: "industry",
    rows: [
      "   sssssssssssssss   ",
      "  s  s  s  s  s  s  ",
      "   s  s  s  s  s    ",
      "  s  s  s  s  s  s  ",
      "   s  s  s  s  s    ",
      "  s  s  s  s  s  s  ",
      "  :::::::::::::::::  "
    ]
  },
  "hop-farm": {
    category: "industry",
    rows: [
      "   l   l   l   l   ",
      "  lL  lL  lL  lL  ",
      "   l   l   l   l   ",
      "  ttt ttt ttt ttt  ",
      "  :::::::::::::::  "
    ]
  },
  "dairy-farm": {
    category: "industry",
    rows: [
      "        +####+        ",
      "      /========\\      ",
      "     /ssssssssss\\     ",
      "    +############+    ",
      "    |##o######o##|    ",
      "    |############|    ",
      "    |##♞####♞###|    ",
      "    +============+    "
    ]
  },
  mill: {
    category: "industry",
    rows: [
      "       +####+          ",
      "      /======\\         ",
      "     /~~^^g^~~\\        ",
      "    +##########+       ",
      "    |##o####o##|       ",
      "    |##########|       ",
      "    |##@@@@@@##|       ",
      "    +==========+       ",
      "       tttttt          ",
      "          +            ",
      "      \\   |   /        ",
      "       \\  |  /         ",
      "    -----+-----        ",
      "       / | \\           ",
      "      /  |  \\          "
    ]
  },
  bakery: {
    category: "industry",
    rows: [
      "        ~~~             ",
      "       ~~~~~            ",
      "        *               ",
      "      +########+        ",
      "     /============\\     ",
      "    /~~~~^^g^^~~~~~\\    ",
      "   +################+   ",
      "   |##o##########o##|   ",
      "   |######++++######|   ",
      "   |######|@@|######|   ",
      "   +======+==+======+   ",
      "       ssssssss         "
    ]
  },
  brewery: {
    category: "industry",
    rows: [
      "       +########+       ",
      "      /============\\    ",
      "     /~~~^^g^^~~~~~~\\   ",
      "    +################+  ",
      "    |##o##########o##|  ",
      "    |################|  ",
      "    |##t##t##t##t###|   ",
      "    |##@##@##@##@###|   ",
      "    +================+  ",
      "      ttttt  ttttt      "
    ]
  },
  smithy: {
    category: "industry",
    rows: [
      "         ~~~~           ",
      "        ~~~~~~          ",
      "          *             ",
      "       +########+       ",
      "      /============\\    ",
      "     /~~~~^^g^^~~~~~\\   ",
      "    +################+  ",
      "    |##o########o####|  ",
      "    |###h####h#######|  ",
      "    |###@@**@@#######|  ",
      "    +================+  "
    ]
  },
  bowyer: {
    category: "industry",
    rows: [
      "       +########+       ",
      "      /============\\    ",
      "     /~~~^^g^^~~~~~~\\   ",
      "    +################+  ",
      "    |##o##########o##|  ",
      "    |################|  ",
      "    |##))))))))))###|   ",
      "    |################|  ",
      "    +================+  "
    ]
  },
  poleturner: {
    category: "industry",
    rows: [
      "       +########+       ",
      "      /============\\    ",
      "     /~~~^^g^^~~~~~~\\   ",
      "    +################+  ",
      "    |##o##########o##|  ",
      "    |################|  ",
      "    |##|†|†|†|†|†|##|   ",
      "    |################|  ",
      "    +================+  "
    ]
  },
  tannery: {
    category: "industry",
    rows: [
      "       +########+       ",
      "      /============\\    ",
      "     /~~~^^g^^~~~~~~\\   ",
      "    +################+  ",
      "    |##o##########o##|  ",
      "    |################|  ",
      "    |##ppppppppppp##|   ",
      "    |##ppppppppppp##|   ",
      "    +================+  "
    ]
  },
  armourer: {
    category: "industry",
    rows: [
      "       +########+       ",
      "      /============\\    ",
      "     /~~~^^g^^~~~~~~\\   ",
      "    +################+  ",
      "    |##o####o####o##|   ",
      "    |################|  ",
      "    |###h##†##h#####|   ",
      "    |################|  ",
      "    +================+  "
    ]
  },
  "ox-tether": {
    category: "industry",
    rows: [
      "      +########+      ",
      "     /==========\\     ",
      "    /~~~~^^g^^~~~\\    ",
      "   +##############+   ",
      "   |##o########o##|   ",
      "   |##############|   ",
      "   |##♞##########|   ",
      "   +==============+   ",
      "       tttttttt       "
    ]
  },
  market: {
    category: "industry",
    rows: [
      "  rrrrr      rrrrr      rrrrr  ",
      " /wwwww\\    /wwwww\\    /wwwww\\ ",
      "+#######++++#######++++#######+",
      "|##tTTt##|  |##tTTt##|  |##tTTt##|",
      "|########|  |########|  |########|",
      "+========+  +========+  +========+",
      "  ttttt       ttttt       ttttt "
    ]
  },
  garden: {
    category: "nature",
    rows: [
      "    ♣ll♣     ✿     ♣ll♣    ",
      "  ♣llllll♣       ♣llllll♣  ",
      "    ♣ll♣     ✿     ♣ll♣    ",
      "  ✿      +=========+    ✿ ",
      "         |ttt@@@ttt|       ",
      "         +=========+       "
    ]
  },
  gallows: {
    category: "town",
    rows: [
      "  ttttttttttttttttt  ",
      "  |###############|  ",
      "  |###t#######t###|  ",
      "  |###t###†###t###|  ",
      "  |###t#######t###|  ",
      "  |###############|  ",
      "  +===============+  "
    ]
  },
  trebuchet: {
    category: "siege",
    rows: [
      "              hhhhhh",
      "          hhhh      ",
      "      hhhh          ",
      "  tttt               ",
      "  |##|         ####  ",
      "  |##|      ###    # ",
      "  |##|    ##       # ",
      "  |##|  ##       ##  ",
      "  +==+##=======##    ",
      "      ttttttttt       "
    ]
  },
  mangonel: {
    category: "siege",
    rows: [
      "       hhhhhh       ",
      "       |    |       ",
      "       |    |       ",
      "    ttt|    |ttt    ",
      "   /###|    |###\\   ",
      "  /####+====+####\\  ",
      "  |##############|  ",
      "  +==============+  ",
      "    ttt        ttt   "
    ]
  },
  "battering-ram": {
    category: "siege",
    rows: [
      "     +################+     ",
      "   //tttttttttttttttttt\\\\   ",
      "  /tttTTTTTTTTTTTTTTTTttt\\  ",
      "  |######################|  ",
      "  |##♞##############♞###|  ",
      "  +======================+  ",
      "     o              o       "
    ]
  },
  "siege-tower": {
    category: "siege",
    rows: [
      "         +####+         ",
      "         |####|         ",
      "       /========\\       ",
      "      +##########+      ",
      "      |##o####o##|      ",
      "      |##########|      ",
      "      |##o####o##|      ",
      "      |##########|      ",
      "      |##o####o##|      ",
      "      +==========+      ",
      "       tttttttttt       "
    ]
  },
  bridge: {
    category: "fortress",
    rows: [
      "    ttttttttttttttttt    ",
      "  ##+================+## ",
      "  ##|tttttttttttttttt|## ",
      "  ##|tttttttttttttttt|## ",
      "  ##+================+## ",
      "      ▒▒▒▒▒▒▒▒▒▒▒      "
    ]
  },
  wagon: {
    category: "industry",
    rows: [
      "      +########+      ",
      "     /ssssssssss\\     ",
      "    +############+    ",
      "    |##tttttttt##|    ",
      "    +============+    ",
      "     o          o     ",
      "    o            o    "
    ]
  },
  "ox-cart": {
    category: "industry",
    rows: [
      "  ♞       +########+      ",
      " /|\\     /tttttttttt\\     ",
      " / \\    +############+    ",
      "        |##tttttttt##|    ",
      "        +============+    ",
      "          o        o       "
    ]
  },
  camp: {
    category: "nature",
    rows: [
      "          ~~~          ",
      "         ~~~~~         ",
      "           *           ",
      "        *  *  *        ",
      "       ttttttttt       ",
      "      /ttttttttt\\      ",
      "     /ttttttttttt\\     ",
      "     +===========+     "
    ]
  },
  shrine: {
    category: "town",
    rows: [
      "           +g+          ",
      "           |†|          ",
      "        +##| |##+       ",
      "       /========\\      ",
      "      /~~~^^g^~~~\\     ",
      "     +############+    ",
      "     |##o######o##|    ",
      "     +============+    "
    ]
  }
};

const U: Record<string, Pattern> = {
  knight: {
    category: "unit",
    rows: [
      "       +h+       ",
      "      /hhh\\      ",
      "     /h###h\\     ",
      "     |h#o#h|     ",
      "      |###|      ",
      "   +==|###|==+   ",
      "   |w##h##h##w|  ",
      "   |w##†##h##w|  ",
      "   +##h####h##+  ",
      "      |ttt|      ",
      "      |t|t|      ",
      "       t t       "
    ]
  },
  sergeant: {
    category: "unit",
    rows: [
      "       +hhh+      ",
      "      /hhhhh\\     ",
      "     |h#o#h|      ",
      "      |###|       ",
      "   +==|ttt|==+    ",
      "   |ttt#h#ttt|    ",
      "   |ttt#†#ttt|    ",
      "   +###h#####+    ",
      "      |ttt|       ",
      "      |t|t|       ",
      "       t t        "
    ]
  },
  spearman: {
    category: "unit",
    rows: [
      "        h         ",
      "        |         ",
      "        |         ",
      "       +h+        ",
      "      /hhh\\       ",
      "     |h#o#h|      ",
      "      |###|       ",
      "   +==|www|==+    ",
      "   |ww#†#ww|      ",
      "   +###ttt#+      ",
      "      |t|t|       ",
      "       t t        "
    ]
  },
  crossbowman: {
    category: "unit",
    rows: [
      "       +hhh+      ",
      "      /hhhhh\\     ",
      "     |h#o#h|      ",
      "      |###|       ",
      "   +==|www|==+    ",
      "   |ww#†#ww|      ",
      "   +##h╳h##+      ",
      "      |ttt|       ",
      "      |t|t|       ",
      "       t t        "
    ]
  },
  archer: {
    category: "unit",
    rows: [
      "        h         ",
      "       /h\\        ",
      "      |#o#|       ",
      "       |#|        ",
      "   )== |w| ==(    ",
      "  )    |†|    (   ",
      "   )   |w|   (    ",
      "        |         ",
      "       / \\        ",
      "      t   t       "
    ]
  },
  cavalry: {
    category: "unit",
    rows: [
      "             +hhh+      ",
      "            /hhhhh\\     ",
      "           |h#o#h|      ",
      "        +==|###|==+     ",
      "   ♞  /################\\ ",
      "  /|\\ |##w###†###w###|  ",
      "  / \\ |################| ",
      "      +===tttttttttt===+ ",
      "       o            o    ",
      "       t            t    "
    ]
  },
  villager: {
    category: "unit",
    rows: [
      "       sssss        ",
      "      sssssss       ",
      "     |c#o#c|        ",
      "      |ccc|         ",
      "    +==|ppp|==+     ",
      "    |ppp###ppp|     ",
      "    +#########+     ",
      "       |tt|         ",
      "       t  t         "
    ]
  },
  priest: {
    category: "unit",
    rows: [
      "        +†+         ",
      "        |w|         ",
      "      /wwwww\\       ",
      "     |w#c#w|        ",
      "      |ccc|         ",
      "   +==|www|==+      ",
      "   |www#†#www|      ",
      "   +#########+      ",
      "      |www|         ",
      "      |w|w|         "
    ]
  },
  lord: {
    category: "unit",
    rows: [
      "        ggggg       ",
      "       g+g+g+g      ",
      "       |www|        ",
      "      /wwwww\\       ",
      "     |w#o#w|        ",
      "      |###|         ",
      "   +==|www|==+      ",
      "   |www#†#www|      ",
      "   |wwwwwwwww|      ",
      "   +#########+      ",
      "      |www|         ",
      "      |w|w|         ",
      "       t t          "
    ]
  },
  "banner-bearer": {
    category: "unit",
    rows: [
      "        ⚑          ",
      "        |          ",
      "        |          ",
      "       +hhh+       ",
      "      /hhhhh\\      ",
      "     |h#o#h|       ",
      "      |###|        ",
      "   +==|www|==+     ",
      "   |www#†#www|     ",
      "   +#########+     ",
      "      |t|t|        "
    ]
  },
  scout: {
    category: "unit",
    rows: [
      "       sssss       ",
      "      /sssss\\      ",
      "     |s#o#s|       ",
      "      |###|        ",
      "   +==|ttt|==+     ",
      "   |ttt#t#ttt|     ",
      "   +#########+     ",
      "      |t|t|        ",
      "       t t         "
    ]
  },
  engineer: {
    category: "unit",
    rows: [
      "       hhh         ",
      "      /hhh\\        ",
      "     |h#o#h|       ",
      "      |###|        ",
      "   +==|ttt|==+     ",
      "   |ttt#h#ttt|     ",
      "   +#########+     ",
      "      |t|t|        ",
      "       t t         "
    ]
  },
  miner: {
    category: "unit",
    rows: [
      "       sss         ",
      "      /sss\\        ",
      "     |s#o#s|       ",
      "      |###|        ",
      "   +==|ttt|==+     ",
      "   |ttt#h#ttt|     ",
      "   +#########+     ",
      "      |t|t|        ",
      "       t t         "
    ]
  },
  messenger: {
    category: "unit",
    rows: [
      "       sss         ",
      "      /sss\\        ",
      "     |s#o#s|       ",
      "      |###|        ",
      "   +==|www|==+     ",
      "   |www#†#www|     ",
      "   +#########+     ",
      "      |t|t|        ",
      "       t t         "
    ]
  }
};

const HERALDIC = new Set<TeutonicAssetKind>([
  "keep", "watchtower", "gate", "barbican", "barracks", "armory",
  "manor", "chapel", "church", "cathedral", "monastery", "shrine"
]);
const SMOKE = new Set<TeutonicAssetKind>(["bakery", "brewery", "smithy", "pitch"]);
const PALETTES: Record<string, string> = {
  ...P,
  w: C.white,
  R: C.red,
  b: C.black,
  g: C.gold
};

type DressingProp = {
  char: string;
  dx: number;
  dy: number;
  size: number;
  color: string;
  emissive?: number;
};

const SET_DRESSING: Partial<Record<TeutonicAssetKind, readonly DressingProp[]>> = {
  hovel: [
    { char: "▥", dx: 0.34, dy: -0.46, size: 1.65, color: C.stoneDark },
    { char: "▰", dx: -0.46, dy: 0.5, size: 2.0, color: C.timber }
  ],
  granary: [
    { char: "s", dx: -0.48, dy: 0.5, size: 2.2, color: C.thatchLight },
    { char: "s", dx: -0.36, dy: 0.57, size: 1.9, color: C.wheat },
    { char: "◉", dx: 0.48, dy: 0.49, size: 1.9, color: C.timberLight }
  ],
  stockpile: [
    { char: "▰", dx: -0.48, dy: 0.5, size: 2.4, color: C.timberLight },
    { char: "▰", dx: -0.34, dy: 0.56, size: 2.1, color: C.timber },
    { char: "◆", dx: 0.48, dy: 0.5, size: 2.0, color: C.stoneMid }
  ],
  barracks: [
    { char: "⚔", dx: -0.48, dy: 0.5, size: 2.5, color: C.steel },
    { char: "╱", dx: 0.48, dy: 0.5, size: 2.6, color: C.timberLight }
  ],
  stables: [
    { char: "♞", dx: -0.48, dy: 0.5, size: 2.9, color: C.leather },
    { char: "♞", dx: 0.48, dy: 0.5, size: 2.5, color: C.skin },
    { char: "▥", dx: 0, dy: 0.58, size: 2.0, color: C.timberLight }
  ],
  inn: [
    { char: "⚑", dx: 0.47, dy: -0.18, size: 2.1, color: C.red },
    { char: "◉", dx: 0.5, dy: 0.47, size: 1.7, color: C.gold }
  ],
  woodcutter: [
    { char: "▰", dx: -0.48, dy: 0.52, size: 2.25, color: C.timberLight },
    { char: "▰", dx: -0.37, dy: 0.57, size: 2.0, color: C.timber },
    { char: "⚒", dx: 0.48, dy: 0.48, size: 2.1, color: C.iron }
  ],
  hunter: [
    { char: "♞", dx: -0.48, dy: 0.5, size: 2.0, color: C.leather },
    { char: "†", dx: 0.47, dy: 0.47, size: 1.8, color: C.wheat }
  ],
  quarry: [
    { char: "◆", dx: -0.48, dy: 0.5, size: 2.3, color: C.stoneMid },
    { char: "▪", dx: -0.34, dy: 0.57, size: 1.8, color: C.limestone }
  ],
  mine: [
    { char: "▰", dx: -0.48, dy: 0.5, size: 2.4, color: C.stoneDark },
    { char: "◆", dx: 0.47, dy: 0.5, size: 2.0, color: C.tileLight }
  ],
  orchard: [
    { char: "●", dx: -0.48, dy: 0.48, size: 1.5, color: "#b65c42" },
    { char: "●", dx: 0.48, dy: 0.5, size: 1.5, color: "#d0a34e" }
  ],
  farm: [
    { char: "s", dx: -0.48, dy: 0.52, size: 2.0, color: C.thatchLight },
    { char: "♧", dx: 0.48, dy: 0.48, size: 2.0, color: C.leaf }
  ],
  "wheat-farm": [
    { char: "s", dx: -0.48, dy: 0.5, size: 2.1, color: C.thatchLight },
    { char: "s", dx: 0.48, dy: 0.52, size: 1.9, color: C.wheat }
  ],
  "hop-farm": [
    { char: "❧", dx: -0.48, dy: 0.5, size: 2.0, color: C.leaf },
    { char: "✿", dx: 0.48, dy: 0.49, size: 1.7, color: "#b7a56f" }
  ],
  "dairy-farm": [
    { char: "♉", dx: 0.48, dy: 0.5, size: 2.7, color: "#d2cbb8" },
    { char: "▥", dx: -0.48, dy: 0.5, size: 2.0, color: C.timberLight }
  ],
  mill: [
    { char: "◉", dx: -0.48, dy: 0.5, size: 2.3, color: C.roofLight },
    { char: "▰", dx: 0.48, dy: 0.5, size: 1.9, color: C.timber }
  ],
  bakery: [
    { char: "●", dx: -0.48, dy: 0.5, size: 1.7, color: "#d8a85e" },
    { char: "♨", dx: 0.48, dy: -0.42, size: 2.0, color: C.fire, emissive: 0.45 }
  ],
  brewery: [
    { char: "◉", dx: -0.48, dy: 0.5, size: 2.4, color: C.timberLight },
    { char: "◉", dx: -0.36, dy: 0.54, size: 2.1, color: C.gold }
  ],
  smithy: [
    { char: "⚒", dx: -0.48, dy: 0.48, size: 2.5, color: C.steel },
    { char: "*", dx: 0.47, dy: 0.3, size: 1.9, color: C.fire, emissive: 0.9 }
  ],
  bowyer: [
    { char: "⌒", dx: -0.48, dy: 0.5, size: 2.6, color: C.timberLight },
    { char: "╱", dx: 0.47, dy: 0.5, size: 2.2, color: C.gold }
  ],
  poleturner: [
    { char: "╱", dx: -0.48, dy: 0.5, size: 2.6, color: C.timberLight },
    { char: "┃", dx: 0.48, dy: 0.5, size: 2.4, color: C.timber }
  ],
  tannery: [
    { char: "◩", dx: -0.48, dy: 0.5, size: 2.4, color: "#9b795d" },
    { char: "◩", dx: 0.48, dy: 0.5, size: 2.2, color: "#c59b72" }
  ],
  armourer: [
    { char: "♜", dx: -0.48, dy: 0.5, size: 2.1, color: C.steel },
    { char: "▣", dx: 0.48, dy: 0.5, size: 2.0, color: C.iron }
  ],
  "ox-tether": [
    { char: "♉", dx: 0.47, dy: 0.48, size: 2.8, color: "#b8a98a" },
    { char: "╫", dx: -0.48, dy: 0.5, size: 2.2, color: C.timber }
  ],
  market: [
    { char: "⚑", dx: -0.48, dy: -0.38, size: 2.2, color: C.red },
    { char: "▣", dx: 0.48, dy: 0.5, size: 2.1, color: C.wheat }
  ],
  garden: [
    { char: "✿", dx: -0.48, dy: 0.5, size: 2.0, color: "#b7a3b3" },
    { char: "✿", dx: 0.48, dy: 0.5, size: 1.8, color: "#d6b66e" }
  ],
  well: [
    { char: "◉", dx: 0.47, dy: 0.5, size: 2.0, color: C.water },
    { char: "╱", dx: -0.48, dy: 0.5, size: 2.0, color: C.timberLight }
  ]
};

function familyPalette(faction: TeutonicAssetOptions["faction"]): { cloth: string; shadow: string; trim: string; metal: string } {
  switch (faction) {
    case "polish": return POLISH;
    case "enemy": return ENEMY;
    case "neutral": return NEUTRAL;
    default: return ORDER;
  }
}

const GLYPH_DETAIL_PRIORITY = new Map<string, number>([
  ["w", 8], ["R", 8], ["♞", 8], ["♟", 8], ["✠", 8], ["†", 7], ["⚑", 7],
  ["*", 6], ["o", 6], ["+", 6], ["@", 5], ["b", 5], ["h", 5], ["g", 5], ["A", 5], ["E", 5],
  ["░", 4], ["▒", 4], ["▓", 4], ["F", 4], ["s", 4], ["▰", 4], ["▱", 4], ["▴", 4], ["◆", 4],
  ["^", 3], ["~", 3], ["=", 3], ["r", 3], ["t", 3], ["T", 3]
]);

function compressAssetGlyphs(source: readonly string[][]): string[][] {
  const sourceWidth = Math.max(0, ...source.map(row => row.length));
  const compressed: string[][] = [];
  for (let y = 0; y < source.length; y += 2) {
    const outputRow: string[] = [];
    for (let x = 0; x < sourceWidth; x += 2) {
      const block: string[] = [];
      for (let dy = 0; dy < 2; dy += 1) {
        for (let dx = 0; dx < 2; dx += 1) {
          const char = source[y + dy]?.[x + dx] ?? " ";
          if (char !== " ") block.push(char);
        }
      }
      if (block.length === 0) {
        outputRow.push(" ");
        continue;
      }
      const authoredDetail = block
        .filter(char => (GLYPH_DETAIL_PRIORITY.get(char) ?? 0) >= 6)
        .sort((left, right) => (GLYPH_DETAIL_PRIORITY.get(right) ?? 0) - (GLYPH_DETAIL_PRIORITY.get(left) ?? 0));
      if (authoredDetail.length > 0) {
        outputRow.push(authoredDetail[0] ?? block[0] ?? " ");
        continue;
      }
      const counts = new Map<string, number>();
      for (const char of block) counts.set(char, (counts.get(char) ?? 0) + 1);
      const majority = [...counts.entries()].sort((left, right) =>
        right[1] - left[1] ||
        (GLYPH_DETAIL_PRIORITY.get(right[0]) ?? 0) - (GLYPH_DETAIL_PRIORITY.get(left[0]) ?? 0)
      )[0]?.[0];
      outputRow.push(majority ?? block[0] ?? " ");
    }
    compressed.push(outputRow);
  }
  return compressed;
}

/**
 * High-density medieval miniatures drawn from independently positioned glyphs.
 * Patterns are an authoring shorthand only: every cell enters the existing GPU
 * glyph renderer, never a bitmap, sprite sheet or Canvas image.
 */
export function drawTeutonicAsset(
  parent: Container,
  kind: TeutonicAssetKind,
  x: number,
  y: number,
  options: TeutonicAssetOptions = {}
): TeutonicAssetStats {
  const pattern = U[kind] ?? B[kind];
  if (!pattern) throw new RangeError("Unknown Teutonic asset: " + kind);
  const scale = clamp(options.scale ?? 1, 0.35, 2.4);
  const rows = pattern.rows;
  const slateRoofs = new Set<TeutonicAssetKind>([
    "keep", "watchtower", "gate", "barbican", "barracks", "armory", "manor",
    "chapel", "church", "cathedral", "monastery", "infirmary", "shrine"
  ]);
  const clayRoofs = new Set<TeutonicAssetKind>([
    "stables", "stockpile", "market", "mill", "bakery", "brewery", "smithy",
    "bowyer", "poleturner", "tannery", "armourer", "well", "dairy-farm", "pitch"
  ]);
  const thatchedRoofs = new Set<TeutonicAssetKind>(["hovel", "inn", "woodcutter", "hunter", "granary"]);
  const roofMaterial = slateRoofs.has(kind) ? "slate" : clayRoofs.has(kind) ? "clay" : thatchedRoofs.has(kind) ? "thatch" : "none";
  const authoredChars = rows.map((row, rowIndex) => Array.from(row).map((char, col) => {
    if (rowIndex <= 4 && (char === "^" || char === "~")) {
      const high = (rowIndex + col + kind.length) % 4 === 0;
      if (roofMaterial === "slate") return high ? "▱" : "▰";
      if (roofMaterial === "clay") return high ? "◆" : "▴";
      if (roofMaterial === "thatch") return high ? "F" : "s";
    }
    // Break perfectly flat walls into ashlar blocks and plastered bays.
    // The deterministic pattern keeps every copy stable and costs no RNG state.
    if (pattern.category !== "unit" && rowIndex >= 4 && char === "#") {
      const materialMark = (rowIndex * 17 + col * 29 + kind.length * 7) % 19;
      if (materialMark === 0) return "░";
      if (materialMark === 5) return "▒";
      if (materialMark === 11) return "+";
    }
    return char;
  }));
  const chars = compressAssetGlyphs(authoredChars);
  const width = Math.max(...chars.map(row => row.length));
  const height = chars.length;
  const cell = 10.5 * scale;
  const stepX = cell * (kind === "keep" ? 0.78 : 0.86);
  const stepY = cell * (kind === "keep" ? 1.08 : pattern.category === "fortress" || kind === "cathedral" ? 1.0 : 0.94);
  const faction = options.faction ?? "order";
  const heraldry = options.heraldry ?? HERALDIC.has(kind);
  const colors = familyPalette(faction);
  const palette = { ...PALETTES, ...(pattern.palette ?? {}) };
  let glyphCount = 0;
  const centerCol = (width - 1) / 2;
  const centerRow = (height - 1) / 2;

  // Low offset shadow, then the material body: this keeps the little buildings
  // legible against a black map without turning them into a flat icon.
  if (options.shadow !== false) {
    for (let row = 0; row < height; row += 1) {
      for (let col = 0; col < (chars[row]?.length ?? 0); col += 1) {
        const char = chars[row]?.[col] ?? " ";
        if (char === " ") continue;
        addGlyph(parent, {
          char,
          x: x + (col - centerCol) * stepX + cell * 0.13,
          y: y + (row - centerRow) * stepY + cell * 0.20,
          size: cell * 0.42,
          color: C.castShadow,
          alpha: 0.38,
          brightness: 0.45,
          weight: "bold",
          material: pattern.category === "unit" ? "unit" : "building",
          height: 0.08,

        });
        glyphCount += 1;
      }
    }
  }

  for (let row = 0; row < height; row += 1) {
    const line = chars[row] ?? [];
    for (let col = 0; col < line.length; col += 1) {
      const char = line[col] ?? " ";
      if (char === " ") continue;
      const isUnit = pattern.category === "unit";
      const materialNoise = (row * 37 + col * 19 + kind.length * 11) % 7;
      const masonryTones = [C.stone, C.stoneMid, C.limestoneWarm, C.stone, C.limestone] as const;
      const brickTones = [C.brick, C.brickLight, C.brick, C.brickDark] as const;
      const timberTones = [C.timber, C.timberLight, C.timber] as const;
      const plasterTones = [C.plaster, C.plasterShade, C.limestone] as const;
      const factionColor =
        char === "w" ? colors.cloth :
        char === "R" ? colors.trim :
        char === "b" ? colors.shadow :
        char === "h" && isUnit ? colors.metal :
        char === "#" || char === "█" ? masonryTones[materialNoise % masonryTones.length] :
        char === "░" ? masonryTones[(materialNoise + 2) % masonryTones.length] :
        char === "▒" ? plasterTones[materialNoise % plasterTones.length] :
        char === "=" || char === "r" || char === "d" ? brickTones[materialNoise % brickTones.length] :
        char === "t" && isUnit ? C.leather :
        char === "T" && isUnit ? "#a17b56" :
        char === "t" || char === "T" ? timberTones[materialNoise % timberTones.length] :
        char === "▰" ? C.roof :
        char === "▱" ? C.roofLight :
        char === "▴" ? C.tile :
        char === "◆" && !isUnit ? C.tileLight :
        char === "F" ? C.thatchLight :
        char === "s" && !isUnit ? C.thatch :
        palette[char] ?? C.stone;
      const sideShade = col > width * 0.68 ? 0.80 : row < 2 ? 1.06 : 1;
      const sideLight = col < width * 0.32 ? 1.12 : col > width * 0.68 ? 0.78 : 1;
      const verticalLight = row < 3 ? 1.12 : row > height * 0.78 ? 0.92 : 1.02;
      const jitterX = Math.sin(row * 2.31 + col * 1.73) * cell * 0.012;
      const jitterY = Math.cos(row * 1.61 + col * 2.19) * cell * 0.012;
      const sizeNoise = 0.98 + ((row * 13 + col * 7 + materialNoise) % 7) * 0.006;
      const isMasonry = char === "#" || char === "█" || char === "▓" || char === "▒" || char === "░";
      const isHighlight = char === "+" || char === "░" || char === "g" || char === "h" ||
        char === "A" || char === "E" || char === "▱";
      const isRoof = char === "▰" || char === "▱" || char === "▴" || char === "◆" ||
        char === "^" || char === "~" || char === "F" || (char === "s" && !isUnit && row < 4 && roofMaterial === "thatch");
      const isFire = char === "*";
      const isWindow = char === "o";
      const materialLight = char === "@" || char === "b" ? 0.52 :
        char === "▓" ? 0.68 : char === "▒" ? 0.82 :
        char === "░" || char === "+" || char === "g" || char === "h" ? 1.16 :
        isWindow ? 1.26 : 1;
      const brightness = clamp(sideLight * verticalLight * materialLight, 0.34, 1.42);
      const normalX = col < width * 0.32 ? -0.32 : col > width * 0.68 ? 0.34 : 0;
      const normalY = row < 3 ? -0.22 : 0.06;
      addGlyph(parent, {
        char,
        x: x + (col - centerCol) * stepX + jitterX,
        y: y + (row - centerRow) * stepY + jitterY,
        size: cell * sizeNoise * (isHighlight ? 0.90 : isRoof ? 0.84 : 0.80),
        color: sideShade !== 1 ? shade(factionColor, sideShade) : factionColor,
        brightness,
        alpha: isFire ? 0.96 : isWindow ? 0.98 : isRoof ? 0.97 : isMasonry ? 0.96 : 0.92,
        weight: "bold",
        material: isUnit ? "unit" : "building",
        height: clamp(0.16 + (1 - row / Math.max(1, height - 1)) * 0.48, 0.12, 0.68),
        normal: isMasonry ? [normalX, normalY, 0.92] : [normalX * 0.55, normalY, 0.98],
        ...(isFire ? { emissive: 0.8, emissiveColor: C.fire, animated: true } :
          isWindow ? { emissive: 0.22, emissiveColor: C.window } : {}),
        ...(options.entityId !== undefined ? { entityId: options.entityId } : {}),

      });
      glyphCount += 1;
    }
  }

  // Small work props make each rural/industrial building legible at a glance:
  // barrels at the brewery, stacked logs at the woodcutter, fruit in the orchard,
  // livestock at the dairy and tools beside the smithy.
  for (const prop of SET_DRESSING[kind] ?? []) {
    addGlyph(parent, {
      char: prop.char,
      x: x + prop.dx * width * stepX,
      y: y + prop.dy * height * stepY,
      size: cell * prop.size,
      color: prop.color,
      alpha: 0.92,
      weight: "bold",
      material: "building",
      height: 0.24,
      ...(prop.emissive ? {
        emissive: prop.emissive,
        emissiveColor: C.fire,
        animated: true
      } : {})
    });
    glyphCount += 1;
  }

  if (heraldry) {
    drawPennant(parent, x + width * stepX * 0.36, y - height * stepY * 0.42, scale, faction);
    glyphCount += faction === "enemy" ? 2 : 3;
  }

  if (pattern.category === "unit") {
    const shieldX = x - width * stepX * 0.28;
    const shieldY = y + height * stepY * 0.09;
    addGlyph(parent, {
      char: "▣", x: shieldX, y: shieldY, size: 11.5 * scale,
      color: faction === "enemy" ? ENEMY.trim : faction === "polish" ? POLISH.trim : C.white,
      weight: "bold", material: "unit", height: 0.38, alpha: 0.98,

    });
    if (faction === "order") {
      addGlyph(parent, {
        char: "✠", x: shieldX, y: shieldY, size: 7.2 * scale,
        color: C.black, weight: "bold", material: "unit", height: 0.4,

      });
    } else if (faction === "polish") {
      addGlyph(parent, {
        char: "♞", x: shieldX, y: shieldY, size: 4.8 * scale,
        color: C.white, weight: "bold", material: "unit", height: 0.4,

      });
    }
    glyphCount += faction === "enemy" ? 1 : 2;
  }

  if (SMOKE.has(kind)) {
    const smokeX = x + width * stepX * 0.22;
    const smokeY = y - height * stepY * 0.42;
    for (let puff = 0; puff < 3; puff += 1) {
      addGlyph(parent, {
        char: puff === 1 ? "~" : "·",
        x: smokeX + Math.sin(puff * 1.7) * cell * 0.38,
        y: smokeY - puff * cell * 0.68,
        size: cell * (0.66 - puff * 0.08),
        color: C.smoke,
        alpha: 0.28 + puff * 0.05,
        material: "vfx",
        animated: true,
        height: 0.06,

      });
      glyphCount += 1;
    }
  }

  if (options.label) {
    addWord(
      parent,
      options.label.toLocaleUpperCase("pl-PL"),
      x,
      y + height * stepY * 0.5 + 12 * scale,
      8.5 * scale,
      C.gold,
      0.78
    );
    glyphCount += Array.from(options.label).length;
  }

  return { width, height, glyphs: glyphCount, category: pattern.category };
}

function drawPennant(
  parent: Container,
  x: number,
  y: number,
  scale: number,
  faction: NonNullable<TeutonicAssetOptions["faction"]>
): void {
  addGlyph(parent, {
    char: "|", x, y: y + 14 * scale, size: 30 * scale,
    color: C.timberLight, weight: "bold", material: "building",

  });
  const flagColor = faction === "enemy" ? ENEMY.trim : faction === "polish" ? POLISH.trim : C.white;
  addGlyph(parent, {
    char: "⚑", x: x + 8 * scale, y, size: 24 * scale,
    color: flagColor, weight: "bold", material: "building",

  });
  if (faction === "order") {
    addGlyph(parent, {
      char: "✠", x: x + 8 * scale, y, size: 11.5 * scale,
      color: C.black, weight: "bold", material: "building",

    });
  } else if (faction === "polish") {
    addGlyph(parent, {
      char: "♞", x: x + 5.8 * scale, y, size: 7 * scale,
      color: C.white, weight: "bold", material: "building",

    });
  }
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
export const TEUTONIC_ASSET_KINDS = Object.freeze([...Object.keys(B), ...Object.keys(U)] as TeutonicAssetKind[]);