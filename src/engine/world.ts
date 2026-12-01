import {WATCHTOWER_HEALTH} from "./town-rules.ts";
import { TerrainSurface } from "./terrain-surface";
import { Container, Graphics } from "pixi.js";
import { addGlyph, addWord, applyGlyphClipBounds, setGlyphTreeTerrainLift, GlyphDisplay } from "./glyph";
import { drawTeutonicAsset, type TeutonicAssetKind } from "./teutonic-art";
import { type ProductionType, type StorageType } from "./logistics";
import { applyFortificationToTile, canPlaceFortification, completeMoatState, FORTIFICATION_HEALTH, type FortificationKind } from "./fortifications";
import { createWorldGrid, DEFAULT_MAP_SIDE, TILE_WIDTH, TILE_HEIGHT, worldPositionForCell, worldToCell, type WorldGrid, type TerrainKind } from "./grid";
import { buildingFootprintForId, resolveFootprintPlacement, reserveBuildingFootprint, type FootprintPlacement } from "./placement";
import { unitSpawnPosition } from "./unit-spawn.ts";
import { repairInvalidPosition } from "./movement.ts";
import { unitCombatState } from "./warfare.ts";
import { specialSpec, type SpecialBuildingType } from "./special-buildings.ts";
import { createMapOneGrid } from "../maps/map-01";
import { activeMap } from "../maps/active-map";
export { unitSpawnPosition } from "./unit-spawn.ts";

import {SIEGE_MACHINES,isSiegeMachine} from "./siege";
export type EntityKind = "building" | "unit";
export type Faction = "player" | "enemy" | "neutral" | `faction:${number}`;
export type UnitStance = "stand-ground" | "defensive" | "aggressive";

export interface GameEntity {
  id: string;
  /** Optional canonical building type for headless entities; legacy saves use id. */
  structureType?: string;
  name: string;
  kind: EntityKind;
  description: string;
  role: string;
  x: number;
  y: number;
  health: number;
  maxHealth: number;
  team: Faction;
  unitClass?: string;
  siegeBuildRemaining?:number;
  siegeEngineerId?:string;
  siegeJobId?:string;
  moveSpeed?: number;
  attackDamage?: number;
  attackRange?: number;
  attackCooldown?: number;
  /** Throttle expensive A* retry checks for obstructed attack-move orders. */
  pathRetryCooldown?: number;
  attackTargetId?: string;
  /** Automatic target is bounded by the local engagement origin. */
  automaticAttack?: boolean;
  combatThinkCooldown?: number;
  combatRouteCooldown?: number;
  combatBlockedTargetId?: string;
  combatBlockedCooldown?: number;
  combatRouteGoal?: { x: number; y: number };
  attackMoveTarget?: { x: number; y: number };
  moveTarget?: { x: number; y: number };
  movementQueue?: { x: number; y: number }[];
  movementOrders?: { x: number; y: number }[];
  movementRetry?: number;
  movementFailures?: number;
  holdPosition?: boolean;
  stance?: UnitStance;
  stanceReturnTarget?: { x: number; y: number };
  lordSide?: Faction;
  fortificationKind?: FortificationKind;
  gridCol?: number;
  gridRow?: number;
  footprintCol?: number;
  footprintRow?: number;
  footprintWidth?: number;
  footprintHeight?: number;
  gateOpen?: boolean;
  gateAutoClose?: boolean;
  workProgress?: number;
  moatWorkTargetId?: string;
  moatWorkMode?: "dig" | "fill";
  underlyingTerrain?: TerrainKind;
  underlyingWalkable?: boolean;
  underlyingBuildable?: boolean;
  passable?: boolean;
  crenellated?: boolean;
  specialStock?: number;
  specialProgress?: number;
  garrisonId?: string;
  garrisonTargetId?: string;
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
  surface: TerrainSurface;
  setFlattened(flattened: boolean): void;
  /** Re-sync render-only terrain height after an entity changes map cell. */
  updateEntityVisualElevation(entity: GameEntity): void;
}

interface EntityLayerElevationContext {
  grid: WorldGrid;
  flattened: boolean;
}

const ENTITY_LAYER_ELEVATION_CONTEXTS = new WeakMap<Container, EntityLayerElevationContext>();

function syncEntityElevation(
  group: Container,
  x: number,
  y: number,
  context: EntityLayerElevationContext
): void {
  const tile = worldToCell(context.grid, { x, y });
  const rise = Math.max(0, tile?.elevation ?? 0) * context.grid.heightStep;
  group.position.set(x, y);
  setGlyphTreeTerrainLift(group, context.flattened ? 0 : rise);
}

const WORLD_WIDTH = DEFAULT_MAP_SIDE * TILE_WIDTH;
const WORLD_HEIGHT = DEFAULT_MAP_SIDE * TILE_HEIGHT;

function insideWorldBounds(x: number, y: number): boolean {
  return x >= 0 && x <= WORLD_WIDTH && y >= 0 && y <= WORLD_HEIGHT;
}

function addGridTerrain(layers: WorldLayers, grid: WorldGrid): { glyph: GlyphDisplay; rise: number }[] {
  const elevationMarks: { glyph: GlyphDisplay; rise: number }[] = [];
  const terrainStyles: Record<TerrainKind, { glyph: string; colors: readonly string[]; size: number; alpha: number }> = {
    sand: { glyph: ".", colors: ["#111923", "#1a2230", "#263245"], size: 10, alpha: 0.82 },
    oasis: { glyph: ",", colors: ["#536a32", "#738b40", "#8ba24b"], size: 12, alpha: 0.92 },
    forest: { glyph: "T", colors: ["#45613a", "#69894b", "#88a360"], size: 13, alpha: 0.94 },
    water: { glyph: "~", colors: ["#27535c", "#3b7b80", "#65a5a2"], size: 11, alpha: 0.70 },
    hill: { glyph: "^", colors: ["#66553b", "#9a8054", "#c0a272"], size: 12, alpha: 0.9 },
    cliff: { glyph: "▲", colors: ["#555761", "#737680", "#94979e"], size: 14, alpha: 0.85 },
    rock: { glyph: "◆", colors: ["#41484b", "#646d70", "#858c8c"], size: 15, alpha: 0.85 },
    stone: { glyph: "▧", colors: ["#a0a49b", "#bcc2b6", "#d5d8c8"], size: 13, alpha: 0.92 },
    gravel: { glyph: "·", colors: ["#38342f", "#595042", "#776952"], size: 9, alpha: 0.68 },
    pebbles: { glyph: ":", colors: ["#64605a", "#8a8374", "#a49b88"], size: 10, alpha: 0.82 },
    scrub: { glyph: ",", colors: ["#39392b", "#595438", "#776c48"], size: 10, alpha: 0.74 },
    "thick-scrub": { glyph: "˄", colors: ["#37422b", "#50613a", "#6a7848"], size: 10, alpha: 0.79 },
    beach: { glyph: "·", colors: ["#69523b", "#a18459", "#c7a773"], size: 10, alpha: 0.83 },
    dunes: { glyph: "≈", colors: ["#6a533b", "#8f7350", "#b69a67"], size: 11, alpha: 0.8 },
    ford: { glyph: "≈", colors: ["#4c8692", "#76a6aa", "#91c5be"], size: 12, alpha: 0.92 },
    marsh: { glyph: "≋", colors: ["#355644", "#52795d", "#789579"], size: 12, alpha: 0.88 },
    iron: { glyph: "%", colors: ["#873c25", "#d95d2b", "#f28b50"], size: 14, alpha: 0.96 },
    tar: { glyph: "o", colors: ["#351b43", "#6a2c91", "#ad68cf"], size: 13, alpha: 0.94 },
    moat: { glyph: "~", colors: ["#27535c", "#3b7b80", "#65a5a2"], size: 11, alpha: 0.70 },
    "moat-plan": { glyph: ".", colors: ["#00404e", "#005f73", "#178ca0"], size: 13, alpha: 0.9 }
  };
  const brightnessLevels = [0.78, 1, 1.2] as const;

  for (const tile of grid.tiles) {
    const point = worldPositionForCell(grid, tile.col, tile.row);
    if (!point || !insideWorldBounds(point.x, point.y)) continue;
    const seed = (tile.col * 73856093 ^ tile.row * 19349663) >>> 0;
    const shade = seed % 3;
    const style = terrainStyles[tile.terrain];
    const rise = Math.max(0, tile.elevation) * grid.heightStep;
    const glyph = addGlyph(layers.terrain, {
      char: style.glyph,
      x: point.x,
      y: point.y,
      size: style.size,
      color: style.colors[shade]!,
      alpha: style.alpha,
      brightness: brightnessLevels[shade],
      weight: tile.terrain === "iron" || tile.terrain === "stone" || tile.terrain === "cliff" || tile.terrain === "rock" ? "bold" : "normal",
      material: "terrain",
      height: Math.max(0, Math.min(1, tile.elevation / 4)),
      normal: tile.terrain === "cliff" ? [0.0, 0.82, 0.57] : tile.terrain === "hill" ? [0.18, 0.34, 0.92] : [0.0, 0.0, 1.0],
      entityId: "terrain:" + tile.terrain,
      animated: tile.terrain === "water"
    });
    setGlyphTreeTerrainLift(glyph, rise);
    elevationMarks.push({ glyph, rise });
  }
  return elevationMarks;
}

function makeKeep(parent: Container, x: number, y: number): Container {
  const group = new Container();
  parent.addChild(group);
  drawTeutonicAsset(group, "keep", 0, -4, { scale: 1.0, faction: "order", label: "DONŻON", footprint: { width: 5, height: 5 } });
  group.position.set(x, y);
  return group;
}

function makeEnemyStructure(
  parent: Container,
  kind: "keep" | "stockpile" | "barracks",
  x: number,
  y: number,
  label: string
): Container {
  const group = new Container();
  parent.addChild(group);
  drawTeutonicAsset(group, kind, 0, -4, {
    scale: kind === "keep" ? 0.94 : 0.82,
    faction: "enemy",
    label,
    footprint: kind === "keep" ? { width: 5, height: 5 } : { width: 4, height: 4 }
  });
  group.position.set(x, y);
  return group;
}

function makeBarracks(parent: Container, x: number, y: number): Container {
  const group = new Container();
  parent.addChild(group);
  drawTeutonicAsset(group, "barracks", 0, -3, { scale: 1.12, faction: "order", label: "KOSZARY", footprint: { width: 4, height: 4 } });
  group.position.set(x, y);
  return group;
}

function makeMill(parent: Container, x: number, y: number): Container {
  const group = new Container();
  parent.addChild(group);
  drawTeutonicAsset(group, "mill", 0, -3, { scale: 1.0, faction: "order", label: "MŁYN", footprint: { width: 3, height: 3 } });
  group.position.set(x, y);
  return group;
}

function makeStorehouse(parent: Container, x: number, y: number): Container {
  const group = new Container();
  parent.addChild(group);
  drawTeutonicAsset(group, "granary", 0, -3, { scale: 1.0, faction: "order", label: "SPICHLERZ", footprint: { width: 4, height: 4 } });
  group.position.set(x, y);
  return group;
}

function makeUnit(
  parent: Container,
  x: number,
  y: number,
  unitClass: string,
  team: Faction,
  unitId: string
): Container {
  const group = new Container();
  parent.addChild(group);
  const unitArt: Record<string, TeutonicAssetKind> = {
    spearmen: "spearman", pikemen: "pikeman", slingers: "slinger", "arab-swordsmen": "arab-swordsman", "fire-throwers": "fire-thrower", "black-monks": "black-monk", slaves: "slave", macemen: "maceman", swordsmen: "swordsman",
    assassins: "assassin", raiders: "raider", archers: "archer", "arab-archers": "arab-archer",
    crossbowmen: "crossbowman", cavalry: "cavalry", knights: "knight", "horse-archers": "horse-archer",
    lord: "lord", sergeants: "sergeant", scouts: "scout", engineers: "engineer",
    miners: "miner", laddermen: "ladderman", dogs:"war-dog", messengers: "messenger", priests: "priest", villagers: "villager",
    "banner-bearers": "banner-bearer"
  };
  const faction = team === "enemy" ? "enemy" : team === "neutral" ? "neutral" : "order";
  if(isSiegeMachine(unitClass)){
    addGlyph(group,{char:SIEGE_MACHINES[unitClass].glyph,x:0,y:0,size:36,color:team==="player"?"#d1b27b":"#c8796c",material:"unit",height:0.6,entityId:unitId});
    addGlyph(group,{char:"·",x:-11,y:11,size:15,color:"#b1a38c",material:"unit"});addGlyph(group,{char:"·",x:11,y:11,size:15,color:"#b1a38c",material:"unit"});
  }else drawTeutonicAsset(group, unitArt[unitClass] ?? "sergeant", 0, 0, {
    scale: 0.94,
    faction,
    entityId: unitId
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
  _legacyCount?: number,
  team: Faction = "player",
  unitClass?: string
): GameEntity {
  group.label = id;
  group.zIndex = x + y + (kind === "building" ? TILE_WIDTH * 0.5 : 0);
  const elevationContext = group.parent ? ENTITY_LAYER_ELEVATION_CONTEXTS.get(group.parent) : undefined;
  if (elevationContext) syncEntityElevation(group, x, y, elevationContext);

  return {
    group, id, name, kind, description, role, x, y, health, maxHealth: 100, team, unitClass,
    stance: kind === "unit" ? "defensive" : undefined,
    ...(kind === "unit" ? unitCombatState(unitClass) : {})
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
  if (!canPlaceFortification(grid, col, row, kind)) return null;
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
    "moat-plan": { name: "Plan fosy", glyph: "░", color: "#08758b", size: 30, health: 100 },
    moat: { name: "Fosa", glyph: "≈", color: "#577f89", size: 37, health: 200 },
    bridge: { name: "Most drewniany", glyph: "╪", color: "#d2ae72", size: 34, health: 240 },
    drawbridge: { name: "Most zwodzony", glyph: "╫", color: "#d2ae72", size: 34, health: 300 }
  };
  const visual = {...visuals[kind],health:FORTIFICATION_HEALTH[kind]};
  if (kind === "moat") {
    addGlyph(group, { char: "≈", x: -4, y: -2, size: 14, color: "#416f7b", alpha: 0.9, material: "terrain" });
    addGlyph(group, { char: "≈", x: 4, y: 2, size: 14, color: "#628b93", alpha: 0.86, material: "terrain" });
    addGlyph(group, { char: "·", x: 0, y: 6, size: 8, color: "#d1d0c3", alpha: 0.7, material: "terrain" });
  } else if (kind === "moat-plan") {
    addGlyph(group, { char: "░", x: 0, y: 0, size: 18, color: "#08758b", alpha: 0.92, material: "terrain" });
    addGlyph(group, { char: "·", x: 0, y: 6, size: 8, color: "#75cddd", alpha: 0.65, material: "terrain" });
  } else if (kind === "bridge" || kind === "drawbridge") {
    const deck=addGlyph(group, { char: kind==="drawbridge"?"╫":"╪", x: 0, y: -1, size: 18, color: "#d2ae72", alpha: 0.98, weight: "bold", material: "building" });
    if(kind==="drawbridge")deck.label="drawbridge-deck";
    addGlyph(group, { char: "═", x: 0, y: 5, size: 14, color: "#936b45", alpha: 0.92, material: "building" });
  } else {
    const isGate = kind === "gate-small" || kind === "gate-large";
    drawTeutonicAsset(group, isGate ? "gate" : "wall", 0, 0, {
      scale: 0.9,
      faction: "order",
      footprint: { width: 1, height: 1 }
    });
    if (isGate) {
      const leftDoor = addGlyph(group, { char: "╱", x: -3, y: 0, size: 10, color: "#bd8b55", weight: "bold", alpha: 0, material: "building" });
      leftDoor.label = "gate-open-left";
      const rightDoor = addGlyph(group, { char: "╲", x: 3, y: 0, size: 10, color: "#bd8b55", weight: "bold", alpha: 0, material: "building" });
      rightDoor.label = "gate-open-right";
    }
    if (kind === "wall-high") addGlyph(group, { char: "╥", x: 0, y: -5, size: 10, color: "#e0dfd0", alpha: 0.9, material: "building" });
  }
  // Fortifications occupy one 25×25 map cell; clip all custom glyphs to that cell.
  applyGlyphClipBounds(group, {
    left: -TILE_WIDTH / 2 + 1.5,
    top: -TILE_HEIGHT / 2 + 1.5,
    right: TILE_WIDTH / 2 - 1.5,
    bottom: TILE_HEIGHT / 2 - 1.5
  });
  group.position.set(point.x, point.y);
  const created = entity(
    group, id, visual.name, "building",
    kind === "moat" ? "Wykopana fosa. Blokuje przejście piesze i wymaga mostu lub obejścia." :
      kind === "moat-plan" ? "Wyznaczone pole fosy. Zaznacz włóczników, pałkarzy lub niewolników i kliknij plan, aby go wykopać." :
        kind === "drawbridge" ? "Most zwodzony nad fosą. Opuszczaj i podnoś w panelu budynku." :
        kind === "bridge" ? "Drewniany most nad wykopaną fosą. Przywraca przejście; można go zburzyć niezależnie od fosy." :
          kind.includes("gate") ? "Brama fortyfikacji. Można ją otwierać i zamykać; zamknięta blokuje ruch." :
            "Odcinek fortyfikacji. Blokuje ruch i może przyjmować obrażenia.",
    kind === "moat" ? "OBRONA · FOSA" : kind === "moat-plan" ? "OBRONA · PLAN FOSY" :
      kind === "bridge" ? "OBRONA · MOST" :
        kind.includes("gate") ? "OBRONA · BRAMA" : "OBRONA · MUR",
    point.x, point.y, visual.health, undefined, "player", kind
  );
  created.maxHealth = visual.health;
  created.fortificationKind = kind;
  if (kind === "moat-plan" || kind === "moat") created.workProgress = 0;
  created.gridCol = col;
  created.gridRow = row;
  created.gateOpen = kind === "drawbridge";
  created.gateAutoClose = kind === "gate-small" || kind === "gate-large" || kind === "drawbridge";
  created.underlyingTerrain = tile.terrain;
  created.underlyingWalkable = tile.walkable;
  created.underlyingBuildable = tile.buildable;
  if (!applyFortificationToTile(grid, created)) {
    group.destroy({ children: true });
    return null;
  }
  return created;
}

export function completeMoatPlan(grid: WorldGrid, entity: GameEntity): boolean {
  if (!completeMoatState(grid,entity)) return false;
  entity.name = "Fosa";
  entity.role = "OBRONA · FOSA";
  entity.description = "Wykopana fosa. Blokuje przejście piesze i wymaga mostu lub obejścia.";
  entity.group.removeChildren().forEach((child) => child.destroy({ children: true }));
  addGlyph(entity.group, { char: "≈", x: -4, y: -2, size: 14, color: "#416f7b", alpha: 0.9, material: "terrain" });
  addGlyph(entity.group, { char: "≈", x: 4, y: 2, size: 14, color: "#628b93", alpha: 0.86, material: "terrain" });
  addGlyph(entity.group, { char: "·", x: 0, y: 6, size: 8, color: "#d1d0c3", alpha: 0.7, material: "terrain" });
  return applyFortificationToTile(grid, entity);
}

export function createCombatUnit(
  parent: Container,
  id: string,
  unitClass: string,
  x: number,
  y: number,
  team: Faction = "player"
): GameEntity {
  const labels: Record<string, { name: string; role: string; description: string }> = {
    spearmen: { name: "Włócznik", role: "PIECHOTA · WŁÓCZNIA", description: "Lekki piechur; kopie i zasypuje fosy." },
    pikemen: { name: "Pikinier", role: "CIĘŻKA PIECHOTA · PIKA", description: "Powolny, bardzo odporny obrońca; kopie i zasypuje fosy." },
    slingers: { name: "Procarz", role: "NAJEMNIK · PROCA", description: "Tani strzelec krótkiego zasięgu, skuteczniejszy przeciw nieopancerzonym celom." },
    "arab-swordsmen": { name: "Arabski zbrojny", role: "NAJEMNIK · MIECZ", description: "Ciężka piechota najemna, szybsza od europejskiego zbrojnego." },
    "fire-throwers": { name: "Miotacz ognia", role: "NAJEMNIK · OGIEŃ", description: "Rzuca pociski zapalające, które wzniecają ogień w miejscu trafienia." },
    "black-monks": { name: "Czarny mnich", role: "PIECHOTA · KIJ", description: "Walczący mnich rekrutowany w katedrze bez wyposażenia ze zbrojowni." },
    archers: { name: "Łucznik", role: "PIECHOTA · ŁUK", description: "Pojedynczy strzelec uzbrojony w łuk." },
    "arab-archers": { name: "Łucznik arabski", role: "NAJEMNIK · ŁUK", description: "Najemny strzelec z łukiem, wynajęty za złoto." },
    crossbowmen: { name: "Kusznik", role: "PIECHOTA · KUSZA", description: "Pojedynczy strzelec uzbrojony w kuszę." },
    macemen: { name: "Pałkarz", role: "PIECHOTA · PAŁKA", description: "Szybki piechur walczący ciężką pałką." },
    swordsmen: { name: "Zbrojny", role: "CIĘŻKA PIECHOTA · MIECZ", description: "Opancerzony piechur walczący mieczem." },
    knights: { name: "Rycerz", role: "ELITA · RYCERZ", description: "Ciężko uzbrojony rycerz konny." },
    slaves: { name: "Niewolnik", role: "NAJEMNIK · PODPALACZ", description: "Tani najemnik; jego ataki mogą podpalać budynki." },
    assassins: { name: "Asasyn", role: "NAJEMNIK · ELITA", description: "Ukryty najemnik do walki w zwarciu. Przeciwnik wykrywa go z bliskiej odległości." },
    "horse-archers": { name: "Łucznik konny", role: "NAJEMNIK · KONNY ŁUK", description: "Ruchliwy strzelec konny, który może ostrzeliwać cele w ruchu." },
    cavalry: { name: "Jeździec", role: "KAWALERIA", description: "Pojedynczy żołnierz konny." },
    raiders: { name: "Rozbójnik", role: "NAJEŹDŹCA", description: "Pojedynczy wojownik wrogiej bandy." },
    lord: { name: team === "enemy" ? "Wrogi Lord" : "Lord Castellum", role: "WŁADCA · ELITA", description: "Pojedynczy władca. Jego śmierć kończy rozgrywkę." },
    sergeants: { name: "Sierżant", role: "PIECHOTA · SIERŻANT", description: "Doświadczony podoficer piechoty." },
    scouts: { name: "Zwiadowca", role: "ZWIAD", description: "Lekki zwiadowca poruszający się przed głównymi siłami." },
    engineers: { name: "Inżynier", role: "WSPARCIE · INŻYNIER", description: "Specjalista od machin i prac oblężniczych." },
    miners: { name: "Kopacz", role: "WSPARCIE · PODKOPY", description: "Podkopuje fortyfikacje; bardzo duże obrażenia murów." },
    dogs:{name:"Pies bojowy",role:"OBRONA · PIES",description:"Uwolniony pies automatycznie atakuje przeciwnika w pobliżu."},
    laddermen: {name:"Drabiniarz",role:"WSPARCIE · DRABINA",description:"Umożliwia piechocie wejście na mur w pobliżu."},
    messengers: { name: "Posłaniec", role: "WSPARCIE · ŁĄCZNIK", description: "Szybki posłaniec przenoszący rozkazy." },
    priests: { name: "Kapłan", role: "DUCHOWNY", description: "Duchowny wspierający mieszkańców i wojsko." },
    villagers: { name: "Mieszkaniec", role: "CYWIL", description: "Pojedynczy mieszkaniec osady." },
    "banner-bearers": { name: "Chorąży", role: "ELITA · SZTANDAR", description: "Żołnierz niosący sztandar armii." }
  };
  const label = isSiegeMachine(unitClass)?{name:SIEGE_MACHINES[unitClass].label,role:"MACHINA OBLĘŻNICZA",description:"Machina budowana i obsługiwana przez inżyniera."}:labels[unitClass] ?? labels.pikemen!;
  const group = makeUnit(parent, x, y, unitClass, team, id);
  return entity(group, id, label.name, "unit", label.description, label.role, x, y, 100, undefined, team, unitClass);
}

/** Create a set of independently selectable soldiers; no entity represents a squad. */
export function createCombatUnits(
  parent: Container,
  idPrefix: string,
  unitClass: string,
  count: number,
  x: number,
  y: number,
  team: Faction = "player"
): GameEntity[] {
  const total = Math.max(1, Math.min(200, Number.isFinite(count) ? Math.trunc(count) : 1));
  return Array.from({ length: total }, (_, index) => {
    const position = unitSpawnPosition(index, x, y);
    const id = index === 0 ? idPrefix : idPrefix + "-u" + (index + 1);
    return createCombatUnit(parent, id, unitClass, position.x, position.y, team);
  });
}

export interface FootprintOutlineOptions {
  color?: string;
  alpha?: number;
  origin?: { x: number; y: number };
  label?: string;
}

/** Draw the building footprint as one restrained vector stroke, not a border made from text glyphs. */
export function drawFootprintOutline(
  parent: Container,
  grid: WorldGrid,
  placement: Pick<FootprintPlacement, "col" | "row" | "width" | "height">,
  options: FootprintOutlineOptions = {}
): Graphics[] {
  const origin = options.origin ?? { x: 0, y: 0 };
  const left = placement.col * grid.tileWidth - origin.x;
  const top = placement.row * grid.tileHeight - origin.y;
  const width = placement.width * grid.tileWidth;
  const height = placement.height * grid.tileHeight;
  const outline = new Graphics();
  outline.rect(left + 0.5, top + 0.5, Math.max(0, width - 1), Math.max(0, height - 1));
  outline.stroke({
    color: options.color ?? "#cbb98e",
    alpha: Math.max(0, Math.min(1, options.alpha ?? 0.32)),
    width: 1
  });
  if (options.label) outline.label = options.label;
  parent.addChild(outline);
  return [outline];
}

/** Attach the low-contrast footprint to its structure so it follows and is destroyed with it. */
export function addBuildingFootprintOutline(
  target: GameEntity,
  grid: WorldGrid,
  placement: Pick<FootprintPlacement, "col" | "row" | "width" | "height">
): void {
  const outlineLabel = "footprint-outline:" + target.id;
  for (const child of [...target.group.children]) {
    if (child.label === outlineLabel) child.destroy({ children: true });
  }
  // Clip every glyph quad to the exact footprint rectangle, inset past the one-pixel border.
  // The rectangle is offset from the entity centre on uneven terrain and for legacy starting positions.
  const footprintLeft = placement.col * grid.tileWidth - target.x;
  const footprintTop = placement.row * grid.tileHeight - target.y;
  const footprintRight = footprintLeft + placement.width * grid.tileWidth;
  const footprintBottom = footprintTop + placement.height * grid.tileHeight;
  applyGlyphClipBounds(target.group, {
    left: footprintLeft + 1.5,
    top: footprintTop + 1.5,
    right: footprintRight - 1.5,
    bottom: footprintBottom - 1.5
  });
  target.group.zIndex = target.x + target.y +
    (placement.width + placement.height) * grid.tileWidth * 0.5;
  drawFootprintOutline(target.group, grid, placement, {
    origin: { x: target.x, y: target.y },
    color: target.team === "enemy" ? "#a9796d" : "#c7b58c",
    alpha: 0.24,
    label: outlineLabel
  });
}

export function addRestoredBuildingFootprintOutline(target: GameEntity, grid: WorldGrid): void {
  if (target.kind !== "building" || target.fortificationKind ||
      target.footprintCol === undefined || target.footprintRow === undefined ||
      !target.footprintWidth || !target.footprintHeight) return;
  addBuildingFootprintOutline(target, grid, {
    col: target.footprintCol, row: target.footprintRow,
    width: target.footprintWidth, height: target.footprintHeight
  });
}

export function createWorld(root: Container, options: { empty?: boolean; grid?:WorldGrid } = {}): WorldState {
  const grid = options.grid??(activeMap.id===1?createMapOneGrid():createWorldGrid());
  const entitiesLayer = new Container();
  entitiesLayer.sortableChildren = true;
  const layers: WorldLayers = {
    terrain: new Container(),
    details: new Container(),
    structures: entitiesLayer,
    actors: entitiesLayer,
    effects: new Container()
  };
  // Buildings and soldiers share one ordered scene layer. The aliases keep all
  // construction and unit-spawn code untouched while allowing visual interleaving.
  const surface=new TerrainSurface(grid);
  root.addChild(surface.root, layers.terrain, surface.foundations, layers.details, entitiesLayer, layers.effects);
  const elevationContext = { grid, flattened: false };
  ENTITY_LAYER_ELEVATION_CONTEXTS.set(entitiesLayer, elevationContext);

  const elevationMarks = addGridTerrain(layers, grid);
  let isFlattened = false;
  const entities: GameEntity[] = [];
  const updateEntityVisualElevation = (target: GameEntity): void => {
    const tile = worldToCell(grid, target);
    const rise = Math.max(0, tile?.elevation ?? 0) * grid.heightStep + (target.garrisonId?22:0);
    target.group.position.set(target.x, target.y);
    setGlyphTreeTerrainLift(target.group, isFlattened ? 0 : rise);
  };
  const setFlattened = (flattened: boolean): void => {
    if (flattened === isFlattened) return;
    for (const mark of elevationMarks) {
      setGlyphTreeTerrainLift(mark.glyph, flattened ? 0 : mark.rise);
    }
    isFlattened = flattened;
    elevationContext.flattened = flattened;
    for (const target of entities) updateEntityVisualElevation(target);
  };

  if (options.empty) { surface.refresh(entities); return { entities, layers, grid, surface, setFlattened, updateEntityVisualElevation }; }
  const keepX = activeMap.start.keep.x;
  const keepY = activeMap.start.keep.y;
  const keep = makeKeep(layers.structures, keepX, keepY);
  entities.push(entity(keep, "keep", "Donżon Castellum", "building", "Główna siedziba władcy. Serce twierdzy i symbol władzy nad doliną.", "TWIERDZA · CENTRUM WŁADZY", keepX, keepY, 100));

  const barracksX = activeMap.start.barracks.x;
  const barracksY = activeMap.start.barracks.y;
  const barracks = makeBarracks(layers.structures, barracksX, barracksY);
  entities.push(entity(barracks, "barracks", "Koszary", "building", "Szkolą i kwaterują straż zamkową. Stąd rekrutuje się pojedynczych obrońców.", "WOJSKO · REKRUTACJA", barracksX, barracksY, 94));

  const millX = activeMap.start.mill.x;
  const millY = activeMap.start.mill.y;
  const mill = makeMill(layers.structures, millX, millY);
  entities.push(entity(mill, "mill", "Młyn nad traktem", "building", "Przetwarza zboże na mąkę i wspiera zaopatrzenie okolicznych osad.", "GOSPODARKA · ŻYWNOŚĆ", millX, millY, 86));

  const storeX = activeMap.start.storehouse.x;
  const storeY = activeMap.start.storehouse.y;
  const store = makeStorehouse(layers.structures, storeX, storeY);
  entities.push(entity(store, "storehouse", "Spichlerz", "building", "Centralny magazyn żywności. Produkty trafiają tu pieszo z gospodarstw.", "GOSPODARKA · SPICHLERZ", storeX, storeY, 100));
  const stockpile = createStorageBuilding(layers.structures, "stockpile", 0, activeMap.start.stockpile.x, activeMap.start.stockpile.y);
  entities.push(stockpile);

  const enemyKeepX = activeMap.start.enemyKeep.x;
  const enemyKeepY = activeMap.start.enemyKeep.y;
  const enemyKeep = makeEnemyStructure(layers.structures, "keep", enemyKeepX, enemyKeepY, "WROGI DONŻON");
  entities.push(entity(enemyKeep, "enemy-keep", "Donżon przeciwnika", "building",
    "Główna siedziba wrogiego Lorda. Można ją zniszczyć, aby przełamać obronę.",
    "TWIERDZA · SIEDZIBA WROGA", enemyKeepX, enemyKeepY, 100, undefined, "enemy"));
  const enemyStockpileX = activeMap.start.enemyStockpile.x;
  const enemyStockpileY = activeMap.start.enemyStockpile.y;
  const enemyStockpile = makeEnemyStructure(layers.structures, "stockpile", enemyStockpileX, enemyStockpileY, "SKŁAD WROGA");
  entities.push(entity(enemyStockpile, "enemy-stockpile", "Skład przeciwnika", "building",
    "Wrogie zaplecze zaopatrzenia. Drewniana zabudowa może zająć się ogniem.",
    "GOSPODARKA · WRÓG", enemyStockpileX, enemyStockpileY, 100, undefined, "enemy"));
  const enemyBarracksX = activeMap.start.enemyBarracks.x;
  const enemyBarracksY = activeMap.start.enemyBarracks.y;
  const enemyBarracks = makeEnemyStructure(layers.structures, "barracks", enemyBarracksX, enemyBarracksY, "KOSZARY WROGA");
  entities.push(entity(enemyBarracks, "enemy-barracks", "Koszary przeciwnika", "building",
    "Wrogie koszary. Stanowią cel dla piechoty oraz źródło kolejnych fal.",
    "WOJSKO · WRÓG", enemyBarracksX, enemyBarracksY, 100, undefined, "enemy"));

  for (const [index, node] of activeMap.hunting.entries()) {
    addGlyph(layers.details, { char: "♞", x: node.x, y: node.y, size: 23, color: "#c2ad83", alpha: 0.88, stroke: "#10140f", strokeWidth: 1 });
    addWord(layers.details, "JELENIE " + (index + 1), node.x, node.y + 20, 7, "#c2ad83", 0.72);
  }

  const guards = createCombatUnits(layers.actors, "guard", "pikemen", 12, activeMap.start.guard.x, activeMap.start.guard.y, "player");
  entities.push(...guards);

  const archers = createCombatUnits(layers.actors, "archers", "archers", 8, activeMap.start.archers.x, activeMap.start.archers.y, "player");
  entities.push(...archers);

  const riders = createCombatUnits(layers.actors, "riders", "scouts", 5, activeMap.start.riders.x, activeMap.start.riders.y, "player");
  entities.push(...riders);

  const raiders = createCombatUnits(layers.actors, "raiders", "raiders", 9, activeMap.start.raiders.x, activeMap.start.raiders.y, "enemy");
  for (const raider of raiders) raider.stance = "aggressive";
  entities.push(...raiders);

  const playerLord = createCombatUnit(layers.actors, "lord", "lord", activeMap.start.lord.x, activeMap.start.lord.y, "player");
  playerLord.lordSide = "player";
  playerLord.stance = "defensive";
  playerLord.stanceReturnTarget = { x: playerLord.x, y: playerLord.y };
  entities.push(playerLord);

  const enemyLord = createCombatUnit(layers.actors, "enemy-lord", "lord", activeMap.start.enemyLord.x, activeMap.start.enemyLord.y, "enemy");
  enemyLord.lordSide = "enemy";
  enemyLord.stance = "stand-ground";
  enemyLord.holdPosition = true;
  entities.push(enemyLord);

  // Starting structures use the same cell reservations as player-built structures.
  for (const structure of entities) {
    if (structure.kind !== "building" || structure.fortificationKind) continue;
    const anchor = worldToCell(grid, structure);
    if (!anchor) continue;
    const footprint = resolveFootprintPlacement(grid, anchor.col, anchor.row, buildingFootprintForId(structure.id));
    if (footprint && reserveBuildingFootprint(grid, structure, footprint)) {
      if(activeMap.id===1){structure.x = footprint.center.x; structure.y = footprint.center.y;
      updateEntityVisualElevation(structure);}
      addBuildingFootprintOutline(structure, grid, footprint);
    }
  }

  const spawnReservations = new Set<string>();
  for (const target of entities) if (target.kind === "unit") {
    repairInvalidPosition(grid, target, spawnReservations);
    updateEntityVisualElevation(target);
  }
  surface.refresh(entities);
  return { entities, layers, grid, surface, setFlattened, updateEntityVisualElevation };
}

/** Use the original keep artwork in any runtime, including a replicated world. */
export function createKeepEntity(parent:Container,id:string,x:number,y:number,team:Faction="player"):GameEntity {
  const group=team==="enemy"?makeEnemyStructure(parent,"keep",x,y,"DONŻON"):makeKeep(parent,x,y);
  return entity(group,id,"Donżon","building","Główna siedziba władcy.","TWIERDZA · CENTRUM WŁADZY",x,y,100,undefined,team);
}

export function createWatchtower(
  parent: Container,
  x: number,
  y: number,
  index: number,
  team: "player" | "enemy" = "player"
): GameEntity {
  const group = new Container();
  parent.addChild(group);
  const botTower = team === "enemy";
  drawTeutonicAsset(group, "watchtower", 0, -4, {
    scale: 1.12,
    faction: botTower ? "enemy" : "order",
    label: botTower ? "WIEŻA WROGA" : "WIEŻA",
    footprint: { width: 2, height: 2 }
  });
  group.position.set(x, y);
  const id = botTower ? `bot-watchtower-${index}` : `watchtower-${index}`;
  return entity(
    group, id, botTower ? "Wieża strażnicza wroga" : "Wieża strażnicza", "building",
    "Posterunek obserwacyjny nad traktem. Zwiększa kontrolę nad okolicą i ostrzega przed zagrożeniem.",
    botTower ? "OBRONA · WRÓG" : "OBRONA · POSTERUNEK", x, y, WATCHTOWER_HEALTH, undefined, team
  );
}

export const WORLD_SIZE = { width: WORLD_WIDTH, height: WORLD_HEIGHT };


export type TownBuildingType = "hovel" | "chapel" | "church" | "cathedral" | "inn" | "good" | "bad" | "mercenary-camp";

export function createTownBuilding(
  parent: Container,
  type: TownBuildingType,
  index: number,
  x: number,
  y: number,
  team: Faction = "player"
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
    bad: { glyph: "†", name: "Szubienica", role: "ZŁA RZECZ · STRACH", color: "#d16d65", label: "SZUBIENICA" },
    "mercenary-camp": { glyph: "⚑", name: "Obóz najemników", role: "NAJEMNICY · ZŁOTO", color: "#d49b62", label: "OBÓZ NAJEMNIKÓW" }
  };
  const visual = visuals[type];
  const townArt: Record<TownBuildingType, TeutonicAssetKind> = {
    hovel: "hovel", chapel: "chapel", church: "church", cathedral: "cathedral",
    inn: "inn", good: "garden", bad: "gallows", "mercenary-camp": "barracks"
  };
  drawTeutonicAsset(group, townArt[type], 0, -4, {
    scale: type === "cathedral" ? 1.0 : 0.95,
    faction: type === "good" || type === "bad" ? "neutral" : team === "enemy" ? "enemy" : "order",
    label: visual.label,
    footprint: type === "hovel" || type === "good" || type === "bad"
      ? { width: 2, height: 2 }
      : type === "church" ? { width: 4, height: 4 }
        : type === "cathedral" ? { width: 5, height: 5 }
          : { width: 3, height: 3 }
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
    bad: "Obiekt Złych Rzeczy obniża współczynnik strachu i obrażenia, ale zwiększa wydajność pracy.",
    "mercenary-camp": "Obóz pozwala wynajmować jednostki za złoto. Najemnicy wymagają bezrobotnego chłopa i złota, lecz nie broni ze Zbrojowni."
  };
  return entity(group, id, visual.name, "building", description[type], visual.role, x, y, 100, undefined, team);
}

export function createSpecialBuilding(parent: Container, type: SpecialBuildingType, index:number,x:number,y:number,team:Faction="player"): GameEntity {
  const spec=specialSpec(type)!;
  const group=new Container();
  parent.addChild(group);
  if(spec.passable) addGlyph(group,{char:spec.glyph,x:0,y:0,size:18,color:type==="tar-pit"?"#9b7955":"#e0c58f",material:"building",weight:"bold"});
  else drawTeutonicAsset(group,spec.art,0,-4,{faction:team==="enemy"?"enemy":"order",footprint:{width:spec.width,height:spec.height},entityId:"special-"+type+"-"+index});
  group.position.set(x,y);
  const created=entity(group,"special-"+type+"-"+index,spec.name,"building",spec.note,"BUDOWLA · "+spec.name.toUpperCase(),x,y,spec.health,undefined,team);
  created.maxHealth=spec.health;
  created.passable=spec.passable;
  if(type==="stables"||type==="dog-kennel"){created.specialStock=spec.capacity;created.specialProgress=0;}
  return created;
}

export function createStorageBuilding(
  parent: Container,
  type: StorageType,
  index: number,
  x: number,
  y: number,
  module = false,
  team: Faction = "player"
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
    scale: 0.94, faction: team === "enemy" ? "enemy" : "order", label: module ? "MODUŁ" : visual.label,
    footprint: module ? { width: 2, height: 2 } : { width: 4, height: 4 }
  });
  if (module) addGlyph(group, { char: "╫", x: 0, y: 7, size: 14, color: "#b9a16e", alpha: 0.9, material: "building" });
  group.position.set(x, y);
  const id = module ? `${type}-module-${index}` : index === 0 && type === "stockpile" ? "stockpile" : `${type}-${index}`;
  return entity(
    group, id, module ? "Moduł · " + visual.name : visual.name, "building",
    module ? "Dodatkowy moduł magazynu. Zwiększa liczbę dostępnych pól składowania." : "Fizyczny magazyn. Towary zajmują pola i muszą być dostarczone przez pracowników.",
    module ? "MAGAZYN · ROZBUDOWA" : visual.role, x, y, 100, undefined, team
  );
}

export type LogisticsBuildingType = ProductionType | "ox-tether" | "market";

export function createProductionBuilding(
  parent: Container,
  type: LogisticsBuildingType,
  index: number,
  x: number,
  y: number,
  team: Faction = "player"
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
    scale: 0.94, faction: team === "enemy" ? "enemy" : "order", label: visual.name.toLocaleUpperCase("pl-PL").slice(0, 13),
    footprint: type === "quarry" ? { width: 4, height: 3 }
      : ["apple-orchard", "wheat-farm", "hop-farm", "dairy-farm"].includes(type)
        ? { width: 4, height: 4 } : { width: 3, height: 3 }
  });
  group.position.set(x, y);
  return entity(group, `${type}-${index}`, visual.name, "building", "Pracownicy wykonują cykl produkcyjny i pieszo dostarczają towary do właściwego magazynu.", visual.role, x, y, 100, undefined, team);
}
