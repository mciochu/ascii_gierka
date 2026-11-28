import { Container } from "pixi.js";
import { addGlyph, addWord, GlyphDisplay } from "./glyph";
import { drawTeutonicAsset, type TeutonicAssetKind } from "./teutonic-art";
import { HUNTING_NODES, type ProductionType, type StorageType } from "./logistics";
import { applyFortificationToTile, canPlaceFortification, type FortificationKind } from "./fortifications";
import { createWorldGrid, GRID_PIVOT, worldPositionForCell, type WorldGrid, type TerrainKind } from "./grid";

export type EntityKind = "building" | "unit";
export type Faction = "player" | "enemy" | "neutral";
export type UnitStance = "stand-ground" | "defensive" | "aggressive";

export interface GameEntity {
  id: string;
  name: string;
  kind: EntityKind;
  description: string;
  role: string;
  x: number;
  y: number;
  health: number;
  maxHealth: number;
  count?: number;
  team: Faction;
  unitClass?: string;
  moveSpeed?: number;
  attackDamage?: number;
  attackRange?: number;
  attackCooldown?: number;
  attackTargetId?: string;
  attackMoveTarget?: { x: number; y: number };
  moveTarget?: { x: number; y: number };
  movementQueue?: { x: number; y: number }[];
  holdPosition?: boolean;
  stance?: UnitStance;
  stanceReturnTarget?: { x: number; y: number };
  lordSide?: "player" | "enemy";
  fortificationKind?: FortificationKind;
  gridCol?: number;
  gridRow?: number;
  gateOpen?: boolean;
  underlyingTerrain?: TerrainKind;
  underlyingWalkable?: boolean;
  underlyingBuildable?: boolean;
  group: Container;
}

export interface WorldLayers {
  terrain: Container;
  details: Container;
  structures: Container;
  actors: Container;
  effects: Container;
}

export interface WorldState {
  entities: GameEntity[];
  layers: WorldLayers;
  grid: WorldGrid;
  setFlattened(flattened: boolean): void;
}

const WORLD_WIDTH = 2600;
const WORLD_HEIGHT = 1850;

function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function insideWorldDiamond(x: number, y: number): boolean {
  return Math.abs(x - GRID_PIVOT.x) / GRID_PIVOT.x + Math.abs(y - GRID_PIVOT.y) / GRID_PIVOT.y <= 1;
}

function addTree(parent: Container, x: number, y: number, scale: number, seed: number): void {
  const type = Math.abs(seed) % 5;
  const drawings: readonly (readonly [string, number, number, number, string])[][] = [
    [
      ["♣", -9, -8, 21, "#638651"], ["♧", 8, -10, 19, "#81985c"],
      ["♣", 0, 2, 20, "#466a58"], ["│", 1, 16, 14, "#79553a"]
    ],
    [
      ["▲", 0, -13, 21, "#638651"], ["▲", -8, -4, 19, "#47734a"],
      ["▲", 8, -4, 19, "#81985c"], ["╫", 0, 13, 15, "#6d563e"]
    ],
    [
      ["♧", -8, -9, 18, "#81985c"], ["♧", 8, -8, 18, "#9aa66a"],
      ["♧", 0, 2, 19, "#638651"], ["│", 0, 16, 15, "#b9b8a4"]
    ],
    [
      ["❧", -10, -9, 18, "#6f865a"], ["♧", 0, -13, 19, "#a0a56a"],
      ["❧", 10, -8, 18, "#466a58"], ["❧", 0, 4, 17, "#81985c"],
      ["│", 0, 17, 14, "#79553a"]
    ],
    [
      ["♧", -8, -8, 18, "#638651"], ["♧", 8, -9, 18, "#9aa66a"],
      ["♧", 0, 3, 19, "#466a58"], ["│", 0, 16, 14, "#79553a"],
      ["●", -6, 1, 7, "#d0b16d"]
    ]
  ];
  for (const [char, ox, oy, size, color] of drawings[type] ?? drawings[0]!) {
    const px = x + ox * scale;
    const py = y + oy * scale;
    if (!insideWorldDiamond(px, py)) continue;
    addGlyph(parent, {
      char, x: px, y: py, size: size * scale, color,
      alpha: 0.94, weight: "bold", material: "terrain", height: 0.16,
      brightness: oy < 0 ? 1.18 : 0.94
    });
  }
}

function addForest(parent: Container, centerX: number, centerY: number, radiusX: number, radiusY: number, seed: number): void {
  const placements = [
    [-0.62, -0.18], [0, -0.55], [0.62, -0.2],
    [-0.42, 0.30], [0.22, 0.16], [0.70, 0.34], [-0.08, 0.66]
  ] as const;
  placements.forEach(([offsetX, offsetY], index) => {
    const x = centerX + offsetX * radiusX;
    const y = centerY + offsetY * radiusY;
    if (!insideWorldDiamond(x, y)) return;
    addTree(parent, x, y, 0.82 + ((seed + index * 3) % 4) * 0.035, seed + index * 31);
  });
}

function addQuadraticPath(parent: Container, start: { x: number; y: number }, control: { x: number; y: number }, end: { x: number; y: number }, count: number, seed: number): void {
  for (let i = 0; i <= count; i += 1) {
    const t = i / count;
    const inverse = 1 - t;
    const x = inverse * inverse * start.x + 2 * inverse * t * control.x + t * t * end.x;
    const y = inverse * inverse * start.y + 2 * inverse * t * control.y + t * t * end.y;
    const phase = (seed % 11) * 0.21;
    const pointX = x + Math.sin(t * Math.PI * 8 + phase) * 2.5;
    const pointY = y + Math.cos(t * Math.PI * 7 + phase) * 1.8;
    if (!insideWorldDiamond(pointX, pointY)) continue;
    const milestone = i % 5 === 0;
    addGlyph(parent, {
      char: milestone ? "╱" : "·",
      x: pointX, y: pointY, size: milestone ? 11 : 7,
      color: milestone ? "#897653" : "#71664f",
      alpha: milestone ? 0.72 : 0.48,
      material: "terrain"
    });
  }
}

function addRiver(parent: Container): void {
  const course = [
    { x: 1350, y: 180 }, { x: 1450, y: 300 }, { x: 1580, y: 430 },
    { x: 1720, y: 580 }, { x: 1840, y: 760 }, { x: 1920, y: 930 },
    { x: 1850, y: 1110 }, { x: 1710, y: 1270 }
  ];
  const pointAt = (progress: number): { x: number; y: number } => {
    const position = progress * (course.length - 1);
    const segment = Math.min(course.length - 2, Math.floor(position));
    const local = position - segment;
    const start = course[segment]!;
    const end = course[segment + 1]!;
    return {
      x: start.x + (end.x - start.x) * local,
      y: start.y + (end.y - start.y) * local
    };
  };

  for (let i = 0; i <= 72; i += 1) {
    const center = pointAt(i / 72);
    const bend = Math.sin(i * 0.31) * 3;
    addGlyph(parent, {
      char: i % 4 === 0 ? "≈" : "~",
      x: center.x + bend,
      y: center.y,
      size: i % 4 === 0 ? 18 : 15,
      color: i % 4 === 0 ? "#77b6c5" : "#43839b",
      alpha: 0.82,
      rotation: -0.18,
      material: "terrain", height: 0.03, animated: true, entityId: "terrain:water"
    });
  }

  for (let i = 6; i < 72; i += 9) {
    const center = pointAt(i / 72);
    const side = i % 2 === 0 ? -1 : 1;
    addGlyph(parent, {
      char: "❧",
      x: center.x + side * 48,
      y: center.y + side * 7,
      size: 14,
      color: "#70895f",
      alpha: 0.76,
      material: "terrain"
    });
  }
}

function addTerrain(layers: WorldLayers): void {
  const rand = random(1204);
  addRiver(layers.details);
  addQuadraticPath(layers.details, { x: 100, y: 1015 }, { x: 630, y: 1080 }, { x: 1190, y: 930 }, 54, 91);
  addQuadraticPath(layers.details, { x: 1190, y: 930 }, { x: 1370, y: 1190 }, { x: 1510, y: 1660 }, 40, 92);
  addQuadraticPath(layers.details, { x: 1190, y: 930 }, { x: 1280, y: 630 }, { x: 1610, y: 480 }, 34, 93);

  addForest(layers.details, 900, 500, 140, 105, 33);
  addForest(layers.details, 1900, 930, 155, 110, 39);
  addForest(layers.details, 1180, 1160, 125, 95, 45);
  addForest(layers.details, 1700, 1410, 145, 115, 51);

  const rockOutcrops = [
    { x: 1320, y: 1380, rx: 175, ry: 115, count: 10 },
    { x: 670, y: 770, rx: 110, ry: 76, count: 7 },
    { x: 2040, y: 760, rx: 115, ry: 70, count: 7 }
  ];
  for (const patch of rockOutcrops) {
    for (let i = 0; i < patch.count; i += 1) {
      const angle = rand() * Math.PI * 2;
      const distance = Math.sqrt(rand());
      const x = patch.x + Math.cos(angle) * patch.rx * distance;
      const y = patch.y + Math.sin(angle) * patch.ry * distance;
      if (!insideWorldDiamond(x, y)) continue;
      const color = ["#8d9792", "#b5b5a6", "#9d8c75"][i % 3]!;
      addGlyph(layers.details, {
        char: i % 3 === 0 ? "▲" : i % 3 === 1 ? "◆" : "◈",
        x, y, size: 17 + (i % 3) * 2.5, color,
        alpha: 0.82, rotation: 0.18,
        material: "terrain", height: 0.08
      });
    }
  }

  const meadows = [
    { x: 600, y: 530 }, { x: 1040, y: 1450 },
    { x: 1570, y: 650 }, { x: 2050, y: 1160 }
  ];
  const flowers = ["✿", "✿", "❧", "·"] as const;
  const flowerColors = ["#d9c27f", "#c77e67", "#89a46c"] as const;
  meadows.forEach((meadow, patchIndex) => {
    for (let row = 0; row < 2; row += 1) {
      for (let col = 0; col < 4; col += 1) {
        const index = row * 4 + col;
        const x = meadow.x + (col - 1.5) * 18;
        const y = meadow.y + (row - 0.5) * 17;
        if (!insideWorldDiamond(x, y)) continue;
        addGlyph(layers.details, {
          char: flowers[(index + patchIndex) % flowers.length]!, x, y,
          size: 10 + (index % 3) * 2,
          color: flowerColors[(index + patchIndex) % flowerColors.length]!,
          alpha: 0.84,
          material: "terrain"
        });
      }
    }
  });

  for (let row = 0; row < 4; row += 1) {
    for (let col = 0; col < 9; col += 1) {
      const x = 480 + col * 24 + row * 2;
      const y = 1130 + row * 17 + Math.sin(col * 0.55) * 4;
      if (!insideWorldDiamond(x, y)) continue;
      addGlyph(layers.details, {
        char: col % 2 === 0 ? "╱" : "╲",
        x, y, size: 15,
        color: "#806c48", alpha: 0.62, material: "terrain"
      });
    }
  }
}

function addGridTerrain(layers: WorldLayers, grid: WorldGrid): { glyph: GlyphDisplay; rise: number }[] {
  const elevationMarks: { glyph: GlyphDisplay; rise: number }[] = [];
  const featureMarks: Record<Exclude<TerrainKind, "sand">, { chars: readonly string[]; colors: readonly string[]; size: number; alpha: number }> = {
    oasis: { chars: ["♧", "❧"], colors: ["#91ae70", "#b0bf7c"], size: 13, alpha: 0.84 },
    forest: { chars: ["♣", "♧"], colors: ["#638651", "#81985c"], size: 13, alpha: 0.86 },
    water: { chars: ["≈", "~"], colors: ["#63a8bd", "#8ac4cb"], size: 14, alpha: 0.88 },
    hill: { chars: ["⌃", "∧"], colors: ["#a28d61", "#b39a69"], size: 12, alpha: 0.82 },
    cliff: { chars: ["▲", "▴"], colors: ["#a4a59a", "#c2baa7"], size: 15, alpha: 0.9 },
    stone: { chars: ["◈", "◇"], colors: ["#b4b8ad", "#d0d0c1"], size: 14, alpha: 0.9 },
    iron: { chars: ["◆", "♦"], colors: ["#bb744f", "#d18a61"], size: 14, alpha: 0.92 },
    tar: { chars: ["◉", "●"], colors: ["#71636d", "#88737c"], size: 13, alpha: 0.86 },
    moat: { chars: ["≈", "~"], colors: ["#63a8bd", "#8ac4cb"], size: 14, alpha: 0.88 }
  };
  const sandColors = ["#4b563d", "#566044", "#625d43"] as const;

  for (const tile of grid.tiles) {
    const point = worldPositionForCell(grid, tile.col, tile.row);
    if (!point || point.x < 0 || point.x > WORLD_WIDTH || point.y < 0 || point.y > WORLD_HEIGHT) continue;
    const seed = (tile.col * 73856093 ^ tile.row * 19349663) >>> 0;
    const rise = tile.elevation * grid.heightStep;
    const isSand = tile.terrain === "sand";
    const variation = seed % 3;
    let char: string;
    let color: string;
    let size: number;
    let alpha: number;
    let height: number;

    if (isSand) {
      if (seed % 6 !== 0) continue;
      char = variation === 0 ? "·" : variation === 1 ? "˙" : "'";
      color = sandColors[variation]!;
      size = 8.5 + variation * 0.8;
      alpha = 0.38 + variation * 0.035;
      height = Math.max(0, Math.min(1, tile.elevation / 4));
    } else {
      const stride =
        tile.terrain === "forest" ? 8 :
        tile.terrain === "water" || tile.terrain === "moat" ? 3 :
        tile.terrain === "hill" ? 5 :
        tile.terrain === "cliff" ? 4 :
        tile.terrain === "stone" || tile.terrain === "iron" ? 5 : 6;
      if (seed % stride !== 0) continue;
      const mark = featureMarks[tile.terrain as Exclude<TerrainKind, "sand">];
      char = mark.chars[variation % mark.chars.length]!;
      color = mark.colors[variation % mark.colors.length]!;
      size = mark.size + (variation === 0 ? 0 : 1.2);
      alpha = mark.alpha;
      height = Math.max(0, Math.min(1, tile.elevation / 4));
    }

    const glyph = addGlyph(layers.terrain, {
      char, x: point.x, y: point.y, size, color, alpha,
      material: "terrain", height,
      normal: tile.terrain === "cliff" ? [0.0, 0.82, 0.57] : tile.terrain === "hill" ? [0.18, 0.34, 0.92] : [0.0, 0.0, 1.0],
      entityId: "terrain:" + tile.terrain,
      animated: tile.terrain === "water" || tile.terrain === "oasis" || tile.terrain === "tar"
    });
    elevationMarks.push({ glyph, rise });

    if (tile.terrain === "cliff" && seed % 9 === 0) {
      const lowerGlyph = addGlyph(layers.terrain, {
        char: "▓", x: point.x + 2, y: point.y + 6, size: 11,
        color: "#777d79", alpha: 0.7, material: "terrain",
        height: height * 0.75, normal: [0.0, 0.78, 0.62],
        entityId: "terrain:cliff"
      });
      elevationMarks.push({ glyph: lowerGlyph, rise });
    }
  }
  return elevationMarks;
}

function makeKeep(parent: Container, x: number, y: number): Container {
  const group = new Container();
  parent.addChild(group);
  drawTeutonicAsset(group, "keep", 0, -4, { scale: 1.0, faction: "order", label: "DONŻON" });
  group.position.set(x, y);
  return group;
}

function makeBarracks(parent: Container, x: number, y: number): Container {
  const group = new Container();
  parent.addChild(group);
  drawTeutonicAsset(group, "barracks", 0, -3, { scale: 1.12, faction: "order", label: "KOSZARY" });
  group.position.set(x, y);
  return group;
}

function makeMill(parent: Container, x: number, y: number): Container {
  const group = new Container();
  parent.addChild(group);
  drawTeutonicAsset(group, "mill", 0, -3, { scale: 1.25, faction: "order", label: "MŁYN" });
  group.position.set(x, y);
  return group;
}

function makeStorehouse(parent: Container, x: number, y: number): Container {
  const group = new Container();
  parent.addChild(group);
  drawTeutonicAsset(group, "granary", 0, -3, { scale: 1.18, faction: "order", label: "SPICHLERZ" });
  group.position.set(x, y);
  return group;
}

function makeUnit(
  parent: Container,
  x: number,
  y: number,
  variant: number,
  count: number,
  unitClass?: string,
  team: Faction = "player"
): Container {
  const group = new Container();
  parent.addChild(group);
  const offsets = (variant === 0
    ? [[-17, 7], [0, -5], [16, 8], [2, 17]]
    : variant === 1 || variant === 4
      ? [[-12, -9], [9, -12], [-2, 10], [16, 13]]
      : [[-18, 0], [0, -10], [18, 3], [5, 18]]
  ).slice(0, Math.max(1, Math.min(4, count)));
  const role = unitClass ?? (variant === 1 ? "archers" : variant === 2 ? "cavalry" : variant === 3 ? "raiders" : "pikemen");
  const unitArt: Record<string, TeutonicAssetKind> = {
    archers: "archer", crossbowmen: "crossbowman", pikemen: "spearman",
    swordsmen: "knight", cavalry: "cavalry", raiders: "sergeant", lord: "lord"
  };
  const faction = team === "enemy" || variant === 3 ? "enemy" : "order";
  offsets.forEach(([ox, oy]) => {
    drawTeutonicAsset(group, unitArt[role] ?? "sergeant", ox, oy, {
      scale: 0.44, faction
    });
  });
  group.position.set(x, y);
  return group;
}

function entity(
  group: Container,
  id: string,
  name: string,
  kind: EntityKind,
  description: string,
  role: string,
  x: number,
  y: number,
  health: number,
  count?: number,
  team: "player" | "enemy" | "neutral" = "player",
  unitClass?: string
): GameEntity {
  group.label = id;

  return {
    group, id, name, kind, description, role, x, y, health, maxHealth: 100, count, team, unitClass,
    moveSpeed: unitClass === "cavalry" ? 142 : unitClass === "archers" ? 82 : unitClass === "crossbowmen" ? 72 : 94,
    attackDamage: unitClass === "archers" ? 11 : unitClass === "crossbowmen" ? 16 : unitClass === "swordsmen" ? 15 : unitClass === "cavalry" ? 14 : 9,
    attackRange: unitClass === "archers" ? 150 : unitClass === "crossbowmen" ? 185 : unitClass === "cavalry" ? 48 : 55
  };
}


export function createFortification(
  parent: Container,
  grid: WorldGrid,
  id: string,
  kind: FortificationKind,
  col: number,
  row: number
): GameEntity | null {
  if (!canPlaceFortification(grid, col, row)) return null;
  const point = worldPositionForCell(grid, col, row);
  const tile = grid.tiles[row * grid.columns + col];
  if (!point || !tile) return null;
  const group = new Container();
  parent.addChild(group);
  const visuals: Record<FortificationKind, { name: string; glyph: string; color: string; size: number; health: number }> = {
    "wall-high": { name: "Mur wysoki", glyph: "▤", color: "#b8c5ce", size: 37, health: 360 },
    "wall-low": { name: "Mur niski", glyph: "▥", color: "#9daeb7", size: 29, health: 240 },
    "gate-small": { name: "Brama mała", glyph: "╫", color: "#c5a36d", size: 36, health: 320 },
    "gate-large": { name: "Brama duża", glyph: "╬", color: "#d2ae72", size: 44, health: 420 },
    moat: { name: "Fosa", glyph: "≈", color: "#577f89", size: 37, health: 200 }
  };
  const visual = visuals[kind];
  if (kind === "moat") {
    addGlyph(group, { char: "≈", x: -9, y: 1, size: 26, color: "#416f7b", alpha: 0.9, material: "terrain" });
    addGlyph(group, { char: "≈", x: 9, y: -3, size: 26, color: "#628b93", alpha: 0.86, material: "terrain" });
    addGlyph(group, { char: "·", x: 0, y: 8, size: 12, color: "#d1d0c3", alpha: 0.7, material: "terrain" });
  } else {
    const isGate = kind === "gate-small" || kind === "gate-large";
    drawTeutonicAsset(group, isGate ? "gate" : "wall", 0, 0, {
      scale: kind === "wall-high" || kind === "gate-large" ? 1.25 : 0.95,
      faction: "order"
    });
    if (isGate) {
      const leftDoor = addGlyph(group, { char: "╱", x: -9, y: 1, size: 23, color: "#bd8b55", weight: "bold", alpha: 0, material: "building" });
      leftDoor.label = "gate-open-left";
      const rightDoor = addGlyph(group, { char: "╲", x: 9, y: 1, size: 23, color: "#bd8b55", weight: "bold", alpha: 0, material: "building" });
      rightDoor.label = "gate-open-right";
    }
    if (kind === "wall-high") addGlyph(group, { char: "╥", x: 0, y: -17, size: 19, color: "#e0dfd0", alpha: 0.9, material: "building" });
  }
  group.position.set(point.x, point.y);
  const created = entity(
    group, id, visual.name, "building",
    kind === "moat" ? "Wykopana fosa. Blokuje przejście piesze i wymaga mostu lub obejścia." :
      kind.includes("gate") ? "Brama fortyfikacji. Można ją otwierać i zamykać; zamknięta blokuje ruch." :
        "Odcinek fortyfikacji. Blokuje ruch i może przyjmować obrażenia.",
    kind === "moat" ? "OBRONA · FOSA" : kind.includes("gate") ? "OBRONA · BRAMA" : "OBRONA · MUR",
    point.x, point.y, visual.health, undefined, "player", kind
  );
  created.maxHealth = visual.health;
  created.fortificationKind = kind;
  created.gridCol = col;
  created.gridRow = row;
  created.gateOpen = false;
  created.underlyingTerrain = tile.terrain;
  created.underlyingWalkable = tile.walkable;
  created.underlyingBuildable = tile.buildable;
  if (!applyFortificationToTile(grid, created)) {
    group.destroy({ children: true });
    return null;
  }
  return created;
}

export function createCombatSquad(
  parent: Container,
  id: string,
  unitClass: string,
  count: number,
  x: number,
  y: number,
  team: Faction = "player"
): GameEntity {
  const variants: Record<string, number> = {
    pikemen: 0, archers: 1, cavalry: 2, raiders: 3, crossbowmen: 4, swordsmen: 5, lord: 0
  };
  const labels: Record<string, { name: string; role: string; description: string }> = {
    pikemen: { name: "Pikinierzy", role: "PIKINIERZY · ODDZIAŁ", description: "Piechota z pikami. Broń pochodzi ze Zbrojowni." },
    archers: { name: "Łucznicy", role: "ŁUCZNICY · ODDZIAŁ", description: "Piechota dystansowa uzbrojona w łuki." },
    crossbowmen: { name: "Kusznicy", role: "KUSZNICY · ODDZIAŁ", description: "Cięższa piechota dystansowa uzbrojona w kusze." },
    swordsmen: { name: "Szermierze", role: "SZERMIERZE · ODDZIAŁ", description: "Piechota walcząca mieczami." },
    cavalry: { name: "Kawaleria", role: "KAWALERIA · ODDZIAŁ", description: "Ruchliwy oddział konny." },
    raiders: { name: "Rozbójnicy", role: "ROZBÓJNICY · ODDZIAŁ", description: "Wrogi oddział najeźdźców." },
    lord: { name: team === "enemy" ? "Wrogi Lord" : "Lord Castellum", role: "WŁADCA · WARUNEK ZWYCIĘSTWA", description: "Pojedynczy władca. Jego śmierć kończy rozgrywkę." }
  };
  const label = labels[unitClass] ?? labels.pikemen!;
  const group = makeUnit(parent, x, y, variants[unitClass] ?? 0, count, unitClass, team);
  return entity(group, id, label.name, "unit", label.description, label.role, x, y, 100, count, team, unitClass);
}

export function createWorld(root: Container): WorldState {
  const layers: WorldLayers = {
    terrain: new Container(),
    details: new Container(),
    structures: new Container(),
    actors: new Container(),
    effects: new Container()
  };
  root.addChild(layers.terrain, layers.details, layers.structures, layers.actors, layers.effects);

  const grid = createWorldGrid();
  addTerrain(layers);
  const elevationMarks = addGridTerrain(layers, grid);
  let isFlattened = false;
  const setFlattened = (flattened: boolean): void => {
    if (flattened === isFlattened) return;
    for (const mark of elevationMarks) mark.glyph.position.y += flattened ? mark.rise : -mark.rise;
    isFlattened = flattened;
  };
  const entities: GameEntity[] = [];

  const keepX = 1190;
  const keepY = 915;
  const keep = makeKeep(layers.structures, keepX, keepY);
  entities.push(entity(keep, "keep", "Donżon Castellum", "building", "Główna siedziba władcy. Serce twierdzy i symbol władzy nad doliną.", "TWIERDZA · CENTRUM WŁADZY", keepX, keepY, 100));

  const barracksX = 930;
  const barracksY = 760;
  const barracks = makeBarracks(layers.structures, barracksX, barracksY);
  entities.push(entity(barracks, "barracks", "Koszary", "building", "Szkolą i kwaterują straż zamkową. Stąd wyruszają oddziały obrońców.", "WOJSKO · REKRUTACJA", barracksX, barracksY, 94));

  const millX = 1455;
  const millY = 1100;
  const mill = makeMill(layers.structures, millX, millY);
  entities.push(entity(mill, "mill", "Młyn nad traktem", "building", "Przetwarza zboże na mąkę i wspiera zaopatrzenie okolicznych osad.", "GOSPODARKA · ŻYWNOŚĆ", millX, millY, 86));

  const storeX = 875;
  const storeY = 1100;
  const store = makeStorehouse(layers.structures, storeX, storeY);
  entities.push(entity(store, "storehouse", "Spichlerz", "building", "Centralny magazyn żywności. Produkty trafiają tu pieszo z gospodarstw.", "GOSPODARKA · SPICHLERZ", storeX, storeY, 100));
  const stockpile = createStorageBuilding(layers.structures, "stockpile", 0, 715, 1080);
  entities.push(stockpile);
  for (const [index, node] of HUNTING_NODES.entries()) {
    addGlyph(layers.details, { char: "♞", x: node.x, y: node.y, size: 23, color: "#c2ad83", alpha: 0.88, stroke: "#10140f", strokeWidth: 1 });
    addWord(layers.details, "JELENIE " + (index + 1), node.x, node.y + 20, 7, "#c2ad83", 0.72);
  }

  const guard = makeUnit(layers.actors, 1090, 660, 0, 12);
  entities.push(entity(guard, "guard", "Straż zamkowa", "unit", "Zawodowi obrońcy twierdzy. Utrzymują pozycję i czekają na rozkazy.", "PIKINIERZY · ODDZIAŁ", 1090, 660, 100, 12, "player", "pikemen"));

  const archers = makeUnit(layers.actors, 1515, 825, 1, 8);
  entities.push(entity(archers, "archers", "Łucznicy z doliny", "unit", "Lekka piechota dystansowa. Najskuteczniejsza na murach i w osłonie terenu.", "ŁUCZNICY · ODDZIAŁ", 1515, 825, 92, 8, "player", "archers"));

  const riders = makeUnit(layers.actors, 775, 1300, 2, 5);
  entities.push(entity(riders, "riders", "Zwiadowcy", "unit", "Ruchliwy oddział patrolowy. Może szybko dotrzeć do odległych części posiadłości.", "ZWIADOWCY · KONNI", 775, 1300, 100, 5, "player", "cavalry"));

  const raiders = makeUnit(layers.actors, 2150, 1050, 3, 9, "raiders", "enemy");
  const raiderUnit = entity(raiders, "raiders", "Banda rozbójników", "unit", "Wrogi oddział grasujący przy trakcie. Czerwone sztandary oznaczają nieprzyjaciela.", "ROZBÓJNICY · WROGI ODDZIAŁ", 2150, 1050, 100, 9, "enemy", "raiders");
  raiderUnit.stance = "aggressive";
  entities.push(raiderUnit);

  const playerLord = createCombatSquad(layers.actors, "lord", "lord", 1, 1240, 890, "player");
  playerLord.lordSide = "player";
  playerLord.attackDamage = 16;
  playerLord.attackRange = 52;
  playerLord.moveSpeed = 88;
  playerLord.stance = "defensive";
  playerLord.stanceReturnTarget = { x: playerLord.x, y: playerLord.y };
  entities.push(playerLord);

  const enemyLord = createCombatSquad(layers.actors, "enemy-lord", "lord", 1, 2310, 930, "enemy");
  enemyLord.lordSide = "enemy";
  enemyLord.attackDamage = 16;
  enemyLord.attackRange = 52;
  enemyLord.moveSpeed = 88;
  enemyLord.stance = "stand-ground";
  enemyLord.holdPosition = true;
  entities.push(enemyLord);

  return { entities, layers, grid, setFlattened };
}

export function createWatchtower(parent: Container, x: number, y: number, index: number): GameEntity {
  const group = new Container();
  parent.addChild(group);
  drawTeutonicAsset(group, "watchtower", 0, -4, { scale: 1.12, faction: "order", label: "WIEŻA" });
  group.position.set(x, y);
  return entity(group, `watchtower-${index}`, "Wieża strażnicza", "building", "Posterunek obserwacyjny nad traktem. Zwiększa kontrolę nad okolicą i ostrzega przed zagrożeniem.", "OBRONA · POSTERUNEK", x, y, 100);
}

export const WORLD_SIZE = { width: WORLD_WIDTH, height: WORLD_HEIGHT };


export type TownBuildingType = "hovel" | "chapel" | "church" | "cathedral" | "inn" | "good" | "bad";

export function createTownBuilding(
  parent: Container,
  type: TownBuildingType,
  index: number,
  x: number,
  y: number
): GameEntity {
  const group = new Container();
  parent.addChild(group);
  const visuals: Record<TownBuildingType, { glyph: string; name: string; role: string; color: string; label: string }> = {
    hovel: { glyph: "⌂", name: "Chata", role: "MIESZKANIE · +8 MIEJSC", color: "#b78b58", label: "CHATA" },
    chapel: { glyph: "✝", name: "Kaplica", role: "RELIGIA · KSIĄDZ", color: "#c5b7df", label: "KAPLICA" },
    church: { glyph: "✝", name: "Kościół", role: "RELIGIA · +1 POPULARNOŚCI", color: "#e0c77e", label: "KOŚCIÓŁ" },
    cathedral: { glyph: "♜", name: "Katedra", role: "RELIGIA · +2 POPULARNOŚCI", color: "#e3d3a4", label: "KATEDRA" },
    inn: { glyph: "♨", name: "Gospoda", role: "GOSPODA · 1 KARCZMARZ", color: "#d4ab69", label: "GOSPODA" },
    good: { glyph: "✿", name: "Ogród", role: "DOBRA RZECZ · STRACH", color: "#79c77e", label: "OGRÓD" },
    bad: { glyph: "†", name: "Szubienica", role: "ZŁA RZECZ · STRACH", color: "#d16d65", label: "SZUBIENICA" }
  };
  const visual = visuals[type];
  const townArt: Record<TownBuildingType, TeutonicAssetKind> = {
    hovel: "hovel", chapel: "chapel", church: "church", cathedral: "cathedral",
    inn: "inn", good: "garden", bad: "gallows"
  };
  drawTeutonicAsset(group, townArt[type], 0, -4, {
    scale: type === "cathedral" ? 1.0 : 0.95,
    faction: type === "good" || type === "bad" ? "neutral" : "order",
    label: visual.label
  });
  group.position.set(x, y);
  const id = type === "good" || type === "bad" ? `fear-${type}-${index}` : `${type}-${index}`;
  const description: Record<TownBuildingType, string> = {
    hovel: "Miejsce zamieszkania dla ośmiu dodatkowych chłopów.",
    chapel: "Kapłan chodzi po zamku i błogosławi napotkanych mieszkańców.",
    church: "Kapłan błogosławi mieszkańców; co najmniej jeden kościół daje +1 popularności.",
    cathedral: "Kapłan błogosławi mieszkańców; katedra daje +2 popularności.",
    inn: "Karczmarz obsługuje do trzydziestu mieszkańców; bonus wymaga piwa dostarczonego ze Składu.",
    good: "Obiekt Dobrych Rzeczy podnosi współczynnik strachu, popularność i obrażenia, ale obniża wydajność pracy.",
    bad: "Obiekt Złych Rzeczy obniża współczynnik strachu i obrażenia, ale zwiększa wydajność pracy."
  };
  return entity(group, id, visual.name, "building", description[type], visual.role, x, y, 100);
}

export function createStorageBuilding(
  parent: Container,
  type: StorageType,
  index: number,
  x: number,
  y: number,
  module = false
): GameEntity {
  const group = new Container();
  parent.addChild(group);
  const visuals: Record<StorageType, { glyph: string; name: string; role: string; color: string; label: string }> = {
    stockpile: { glyph: "▥", name: "Skład", role: "MAGAZYN · SUROWCE", color: "#d1b27b", label: "SKŁAD" },
    granary: { glyph: "▤", name: "Spichlerz", role: "MAGAZYN · ŻYWNOŚĆ", color: "#c2a36a", label: "SPICHLERZ" },
    armory: { glyph: "⚔", name: "Zbrojownia", role: "MAGAZYN · UZBROJENIE", color: "#9eb1c1", label: "ZBROJOWNIA" }
  };
  const visual = visuals[type];
  const storageArt: Record<StorageType, TeutonicAssetKind> = {
    stockpile: "stockpile", granary: "granary", armory: "armory"
  };
  drawTeutonicAsset(group, storageArt[type], 0, -4, {
    scale: 0.95, faction: "order", label: module ? "MODUŁ" : visual.label
  });
  if (module) addGlyph(group, { char: "╫", x: 0, y: 12, size: 24, color: "#b9a16e", alpha: 0.9 });
  group.position.set(x, y);
  const id = module ? `${type}-module-${index}` : index === 0 && type === "stockpile" ? "stockpile" : `${type}-${index}`;
  return entity(
    group, id, module ? "Moduł · " + visual.name : visual.name, "building",
    module ? "Dodatkowy moduł magazynu. Zwiększa liczbę dostępnych pól składowania." : "Fizyczny magazyn. Towary zajmują pola i muszą być dostarczone przez pracowników.",
    module ? "MAGAZYN · ROZBUDOWA" : visual.role, x, y, 100
  );
}

export type LogisticsBuildingType = ProductionType | "ox-tether" | "market";

export function createProductionBuilding(
  parent: Container,
  type: LogisticsBuildingType,
  index: number,
  x: number,
  y: number
): GameEntity {
  const group = new Container();
  parent.addChild(group);
  const visuals: Record<LogisticsBuildingType, { glyph: string; name: string; color: string; role: string }> = {
    woodcutter: { glyph: "♧", name: "Chata drwala", color: "#82c486", role: "PRZEMYSŁ · DREWNO" },
    quarry: { glyph: "◈", name: "Kamieniołom", color: "#bbc1c4", role: "PRZEMYSŁ · KAMIEŃ" },
    "iron-mine": { glyph: "◆", name: "Kopalnia żelaza", color: "#d68b5c", role: "PRZEMYSŁ · ŻELAZO" },
    "pitch-worker": { glyph: "◉", name: "Warsztat smolarza", color: "#b0a4a0", role: "PRZEMYSŁ · SMOŁA" },
    "apple-orchard": { glyph: "♧", name: "Sad jabłoni", color: "#80c77d", role: "ROLNICTWO · JABŁKA" },
    hunter: { glyph: "♜", name: "Chata myśliwego", color: "#c4b18a", role: "ROLNICTWO · MIĘSO" },
    "dairy-farm": { glyph: "♉", name: "Farma mleczna", color: "#d8d0b1", role: "ROLNICTWO · SER" },
    "wheat-farm": { glyph: "✧", name: "Farma pszenicy", color: "#d7bd65", role: "ROLNICTWO · PSZENICA" },
    "hop-farm": { glyph: "❧", name: "Farma chmielu", color: "#80ba76", role: "ROLNICTWO · CHMIEL" },
    mill: { glyph: "✣", name: "Młyn", color: "#d2b277", role: "PRZETWÓRSTWO · MĄKA" },
    bakery: { glyph: "♨", name: "Piekarnia", color: "#dc9e63", role: "PRZETWÓRSTWO · CHLEB" },
    brewery: { glyph: "♜", name: "Browar", color: "#d7b86f", role: "PRZETWÓRSTWO · PIWO" },
    bowyer: { glyph: "⌒", name: "Łuczarz", color: "#c4a16d", role: "BROŃ · ŁUKI" },
    poleturner: { glyph: "†", name: "Drzewcarz", color: "#b99b6a", role: "BROŃ · DRZEWCE" },
    blacksmith: { glyph: "⚒", name: "Kowal", color: "#abb5bf", role: "BROŃ · METAL" },
    tanner: { glyph: "▤", name: "Garbarz", color: "#bc8b61", role: "BROŃ · SKÓRY" },
    armourer: { glyph: "♢", name: "Płatnerz", color: "#aebac7", role: "BROŃ · PANCERZE" },
    "ox-tether": { glyph: "♉", name: "Uwiąz wołu", color: "#b9a17c", role: "TRANSPORT · KAMIEŃ" },
    market: { glyph: "⚖", name: "Targowisko", color: "#d0b06e", role: "HANDEL · RĘCZNY" }
  };
  const visual = visuals[type];
  const productionArt: Record<LogisticsBuildingType, TeutonicAssetKind> = {
    woodcutter: "woodcutter", quarry: "quarry", "iron-mine": "mine", "pitch-worker": "pitch",
    "apple-orchard": "orchard", hunter: "hunter", "dairy-farm": "dairy-farm",
    "wheat-farm": "wheat-farm", "hop-farm": "hop-farm", mill: "mill", bakery: "bakery",
    brewery: "brewery", bowyer: "bowyer", poleturner: "poleturner", blacksmith: "smithy",
    tanner: "tannery", armourer: "armourer", "ox-tether": "ox-tether", market: "market"
  };
  drawTeutonicAsset(group, productionArt[type], 0, -4, {
    scale: 0.94, faction: "order", label: visual.name.toLocaleUpperCase("pl-PL").slice(0, 13)
  });
  group.position.set(x, y);
  return entity(group, `${type}-${index}`, visual.name, "building", "Pracownicy wykonują cykl produkcyjny i pieszo dostarczają towary do właściwego magazynu.", visual.role, x, y, 100);
}