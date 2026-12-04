import {BUILD_LIMIT, BUILD_TERRITORY, MATCH_BUILDINGS, UNIT_LIMIT} from "./game-definitions.ts";
import type {WorldGrid, WorldPoint} from "./grid.ts";
import type {ScenarioConfig} from "../maps/session-scenarios.ts";

const categories = {
  economy: "budynki gospodarcze",
  housing: "budynki mieszkalne",
  military: "budynki wojskowe",
  services: "budynki administracyjne i usługowe",
  storage: "moduły magazynowe",
  towers: "wieże, bramy i schody",
  walls: "segmenty murów",
  crossings: "fosy i mosty",
  traps: "pułapki",
  decorations: "dekoracje"
} as const;

export type BuildingBudget = keyof typeof categories;
export type ScenarioLimits = Record<BuildingBudget | "units" | "civilians" | "objects", number>;
export type BuildTerritory =
  | {mode: "classic" | "expanded"; radius?: number}
  | {mode: "free"}
  | {mode: "scenario"; regions: {side: number; polygon: {col: number; row: number}[]}[]};

const safety: ScenarioLimits = {
  economy: 240, housing: 150, military: 80, services: 80, storage: 400,
  towers: 200, walls: 5000, crossings: 5000, traps: 1000, decorations: 300,
  units: 1000, civilians: 1000, objects: 16000
};

export function constructionRules(scenario: Pick<ScenarioConfig, "size" | "id" | "limits" | "territory" | "terrainVersion">) {
  const scale = scenario.size / 200;
  const limits: ScenarioLimits = {
    economy: Math.min(140, 50 * scale), housing: Math.min(80, 28 * scale), military: 16 * scale,
    services: Math.min(56, 20 * scale), storage: 30 * scale, towers: 20 * scale,
    walls: 250 * scale, crossings: 150 * scale, traps: 25 * scale,
    decorations: 20 * scale, units: UNIT_LIMIT, civilians: 150 * scale,
    objects: 2000 * scale, ...scenario.limits
  };
  return {
    limits,
    territory: scenario.territory ?? {mode: "classic"} as BuildTerritory,
    compactLimit: scenario.id === "ai-castle" && !scenario.limits ? (scenario.terrainVersion === 1 ? BUILD_LIMIT : 80) : undefined
  };
}

export function validateConstructionRules(scenario: ScenarioConfig): void {
  if (scenario.limits !== undefined) {
    if (!scenario.limits || typeof scenario.limits !== "object" || Array.isArray(scenario.limits)) throw new RangeError("Nieprawidłowe limity budowy.");
    for (const [key, value] of Object.entries(scenario.limits)) {
      if (!Object.hasOwn(safety, key) || !Number.isSafeInteger(value) || value < 0 || value > safety[key as keyof ScenarioLimits]) {
        throw new RangeError("Limit poza budżetem bezpieczeństwa: " + key);
      }
    }
  }
  const territory = scenario.territory;
  if (territory === undefined) return;
  if (territory?.mode === "free") return;
  if (territory?.mode === "classic" || territory?.mode === "expanded") {
    if (territory.radius === undefined || Number.isFinite(territory.radius) && territory.radius > 0 && territory.radius <= scenario.size) return;
  } else if (territory?.mode === "scenario" && Array.isArray(territory.regions) && territory.regions.length <= 32) {
    if (territory.regions.every(region => region &&
      Number.isInteger(region.side) && region.side >= 0 && region.side < (scenario.participants ?? 2) &&
      Array.isArray(region.polygon) && region.polygon.length >= 3 && region.polygon.length <= 64 &&
      region.polygon.every(p => p && [p.col,p.row].every(n => Number.isInteger(n) && n >= 0 && n <= scenario.size)))) return;
  }
  throw new RangeError("Nieprawidłowy obszar budowy.");
}

export function buildingBudget(type: string): BuildingBudget {
  const rule = MATCH_BUILDINGS[type];
  if (type.endsWith("-module")) return "storage";
  if (type.startsWith("wall-") || type === "crenellations") return "walls";
  if (type.startsWith("gate-") || type.startsWith("tower") || type === "watchtower" || type === "stairs") return "towers";
  if (type.startsWith("moat") || type === "bridge" || type === "drawbridge") return "crossings";
  if (["wolf-pit", "tar-pit"].includes(type)) return "traps";
  if (type === "good" || type === "bad") return "decorations";
  if (rule?.housing) return "housing";
  if (["barracks", "mercenary-camp", "diggers-guild", "engineer-guild", "stables", "dog-kennel", "braizer", "oil-cauldron"].includes(type)) return "military";
  if (rule?.production || rule?.storage || type === "market" || type === "ox-tether") return "economy";
  return "services";
}

export interface BuildAllowance {
  limits?: ScenarioLimits;
  maxBuildings?: number;
  objectCount?: number;
  territory?: BuildTerritory;
  side?: number;
}

export function constructionShortage(own: BuildAllowance, buildingTypes: readonly string[], type: string, count=1): string {
  if (own.maxBuildings !== undefined && buildingTypes.length + count > own.maxBuildings) return "Limit budowli w scenariuszu.";
  const limits = own.limits;
  if (!limits) return "";
  const category = buildingBudget(type);
  if (buildingTypes.filter(id => buildingBudget(id) === category).length + count > limits[category]) return "Limit kategorii: " + categories[category] + ".";
  if ((own.objectCount ?? buildingTypes.length) + count > limits.objects) return "Wspólny limit obiektów sesji.";
  return "";
}

export function constructionAllowed(grid: WorldGrid, territory: BuildTerritory | undefined, side: number, anchor: WorldPoint, point: WorldPoint): boolean {
  if (territory?.mode === "free") return true;
  if (territory?.mode !== "scenario") {
    const radius = (territory?.radius ?? (territory?.mode === "expanded" ? 52 : BUILD_TERRITORY / grid.tileWidth)) * grid.tileWidth;
    return Math.hypot(anchor.x - point.x, anchor.y - point.y) <= radius;
  }
  const col = point.x / grid.tileWidth, row = point.y / grid.tileHeight;
  return territory.regions.some(region => {
    if (region.side !== side) return false;
    let inside = false;
    const points = region.polygon;
    for (let i=0, j=points.length-1; i<points.length; j=i++) {
      const a=points[i]!, b=points[j]!;
      if ((a.row > row) !== (b.row > row) && col < (b.col-a.col)*(row-a.row)/(b.row-a.row)+a.col) inside = !inside;
    }
    return inside;
  });
}
