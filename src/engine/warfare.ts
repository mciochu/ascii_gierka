/** Recruitment recipes and end-of-game rules shared by the DOMINIUM interface and simulation. */
import {SIEGE_MACHINES,isSiegeMachine} from "./siege.ts";
import type { ResourceId } from "./logistics.ts";

export type BarracksUnitClass = "archers" | "crossbowmen" | "spearmen" | "pikemen" | "macemen" | "swordsmen" | "knights";
export type MercenaryUnitClass = "arab-archers" | "slaves" | "assassins" | "horse-archers" | "slingers" | "arab-swordsmen" | "fire-throwers";
export type RecruitableUnitClass = BarracksUnitClass | MercenaryUnitClass | "black-monks" | "engineers" | "laddermen" | "miners";
export type RecruitSource = "barracks" | "mercenary" | "cathedral" | "engineer-guild" | "diggers-guild";
export type GameOutcome = "playing" | "victory" | "defeat" | "draw";

export interface RecruitmentRecipe {
  label: string;
  source: RecruitSource;
  goldCost: number;
  health: number;
  damage: number;
  range: number;
  speed: number;
  variant: number;
  /** Physical equipment required in the player's Armoury. Empty for paid mercenaries. */
  requirements: readonly ResourceId[];
}

export const RECRUITMENT_RECIPES: Record<RecruitableUnitClass, RecruitmentRecipe> = {
  archers: { label: "Łucznik", source: "barracks", goldCost: 12, health: 40, damage: 8, range: 425, speed: 82, variant: 1, requirements: ["bow"] },
  crossbowmen: { label: "Kusznik", source: "barracks", goldCost: 20, health: 65, damage: 22, range: 500, speed: 72, variant: 4, requirements: ["crossbow", "leatherArmor"] },
  spearmen: { label: "Włócznik", source: "barracks", goldCost: 8, health: 45, damage: 10, range: 26, speed: 94, variant: 0, requirements: ["spear"] },
  pikemen: { label: "Pikinier", source: "barracks", goldCost: 20, health: 200, damage: 14, range: 26, speed: 56, variant: 0, requirements: ["pike", "plateArmor"] },
  macemen: { label: "Pałkarz", source: "barracks", goldCost: 20, health: 90, damage: 24, range: 26, speed: 112, variant: 5, requirements: ["mace", "leatherArmor"] },
  swordsmen: { label: "Zbrojny", source: "barracks", goldCost: 40, health: 180, damage: 32, range: 26, speed: 40, variant: 5, requirements: ["sword", "plateArmor"] },
  knights: { label: "Rycerz", source: "barracks", goldCost: 40, health: 170, damage: 30, range: 26, speed: 150, variant: 2, requirements: ["sword", "plateArmor"] },
  "arab-archers": { label: "Łucznik arabski", source: "mercenary", goldCost: 75, health: 45, damage: 9, range: 425, speed: 82, variant: 1, requirements: [] },
  slaves: { label: "Niewolnik", source: "mercenary", goldCost: 5, health: 15, damage: 6, range: 26, speed: 120, variant: 0, requirements: [] },
  assassins: { label: "Asasyn", source: "mercenary", goldCost: 60, health: 80, damage: 22, range: 26, speed: 104, variant: 5, requirements: [] },
  "horse-archers": { label: "Konny łucznik", source: "mercenary", goldCost: 80, health: 95, damage: 9, range: 375, speed: 138, variant: 2, requirements: [] },
  slingers: { label: "Procarz", source: "mercenary", goldCost: 12, health: 30, damage: 5, range: 225, speed: 96, variant: 1, requirements: [] },
  "arab-swordsmen": { label: "Arabski zbrojny", source: "mercenary", goldCost: 80, health: 145, damage: 27, range: 26, speed: 64, variant: 5, requirements: [] },
  "fire-throwers": { label: "Miotacz ognia", source: "mercenary", goldCost: 100, health: 45, damage: 12, range: 125, speed: 65, variant: 1, requirements: [] },
  "black-monks": { label: "Czarny mnich", source: "cathedral", goldCost: 10, health: 65, damage: 17, range: 26, speed: 86, variant: 0, requirements: [] },
  engineers: {label:"Inżynier",source:"engineer-guild",goldCost:30,health:45,damage:0,range:0,speed:82,variant:0,requirements:[]},
  laddermen: {label:"Drabiniarz",source:"engineer-guild",goldCost:4,health:35,damage:0,range:0,speed:90,variant:0,requirements:[]},
  miners: {label:"Kopacz",source:"diggers-guild",goldCost:30,health:60,damage:12,range:26,speed:76,variant:0,requirements:[]}
};

/** Single source of combat stats, used for both factions, all spawns and saves. */
export interface UnitCombatStats { health: number; damage: number; range: number; speed: number }
const SUPPORT_UNIT_STATS: Record<string, UnitCombatStats> = {
  dogs:{health:25,damage:14,range:26,speed:145},
  cavalry: { health: 100, damage: 14, range: 48, speed: 142 },
  scouts: { health: 100, damage: 14, range: 48, speed: 142 },
  lord: { health: 100, damage: 16, range: 52, speed: 88 },
  raiders: { health: 100, damage: 9, range: 55, speed: 94 },
  villagers: { health: 100, damage: 0, range: 0, speed: 94 },
  priests: { health: 100, damage: 0, range: 0, speed: 94 },
  messengers: { health: 100, damage: 0, range: 0, speed: 94 }
};
const DEFAULT_UNIT_STATS: UnitCombatStats = { health: 100, damage: 9, range: 55, speed: 94 };

export function unitCombatStats(unitClass: string | undefined): UnitCombatStats {
  const key = unitClass ?? "";
  if(isSiegeMachine(key))return SIEGE_MACHINES[key];
  return Object.hasOwn(RECRUITMENT_RECIPES, key) ? RECRUITMENT_RECIPES[key as RecruitableUnitClass] :
    Object.hasOwn(SUPPORT_UNIT_STATS, key) ? SUPPORT_UNIT_STATS[key]! : DEFAULT_UNIT_STATS;
}

/** Preserve the fraction of health remaining when migrating an old save. */
export function unitCombatState(unitClass: string | undefined, previous?: { health: number; maxHealth: number }) {
  const stats = unitCombatStats(unitClass);
  const fraction = previous && Number.isFinite(previous.health) && Number.isFinite(previous.maxHealth) && previous.maxHealth > 0
    ? Math.max(0, Math.min(1, previous.health / previous.maxHealth)) : 1;
  return { maxHealth: stats.health, health: stats.health * fraction,
    attackDamage: stats.damage, attackRange: stats.range, moveSpeed: stats.speed };
}

export function canRecruitUnit(
  unitClass: RecruitableUnitClass,
  unemployed: number,
  weaponStock: number,
  outcome: GameOutcome = "playing",
  availableGold = Number.MAX_SAFE_INTEGER
): boolean {
  const recipe = RECRUITMENT_RECIPES[unitClass];
  return outcome === "playing" && (recipe?.source === "barracks" || recipe?.source === "cathedral" || recipe?.source === "engineer-guild" || recipe?.source === "diggers-guild") &&
    Number.isFinite(unemployed) && unemployed >= 1 &&
    (!recipe.requirements.length || (Number.isFinite(weaponStock) && weaponStock >= 1)) &&
    Number.isFinite(availableGold) && availableGold >= recipe.goldCost;
}

export function canHireMercenary(
  unitClass: MercenaryUnitClass,
  availableGold: number,
  outcome: GameOutcome = "playing",
  unemployed = 1
): boolean {
  const recipe = RECRUITMENT_RECIPES[unitClass];
  return outcome === "playing" && recipe?.source === "mercenary" && Number.isFinite(unemployed) && unemployed >= 1 &&
    Number.isFinite(availableGold) && availableGold >= recipe.goldCost;
}

/** Lord death is the decisive game condition; simultaneous deaths are a draw. */
export function resolveLordOutcome(playerLordAlive: boolean, enemyLordAlive: boolean): GameOutcome {
  if (playerLordAlive && enemyLordAlive) return "playing";
  if (!playerLordAlive && !enemyLordAlive) return "draw";
  return playerLordAlive ? "victory" : "defeat";
}

/** Class-specific rules, kept independent of rendering and shared by AI/tests. */
const MOAT_WORKERS = new Set(["spearmen", "archers", "macemen", "pikemen", "engineers", "slaves"]);
export function canWorkMoat(unitClass: string | undefined): boolean {
  return MOAT_WORKERS.has(unitClass ?? "");
}
export function canShootWhileMoving(unitClass: string | undefined): boolean {
  return unitClass === "horse-archers";
}
export function unitAttackInterval(unitClass: string | undefined): number {
  if(isSiegeMachine(unitClass))return SIEGE_MACHINES[unitClass].interval;
  switch (unitClass) {
    case "crossbowmen": return 1.15;
    case "fire-throwers": return 1.8;
    case "slingers": return 0.8;
    case "archers": case "arab-archers": case "horse-archers": return 0.92;
    case "swordsmen": case "arab-swordsmen": case "knights": return 1.05;
    default: return 0.85;
  }
}
export function armorDamageMultiplier(attackerClass: string | undefined, targetClass: string | undefined, ranged: boolean): number {
  if (attackerClass === "fire-throwers") return 1;
  const heavy = ["pikemen","swordsmen","knights","arab-swordsmen"].includes(targetClass ?? "");
  const leather = ["macemen","crossbowmen"].includes(targetClass ?? "");
  if (!ranged) return targetClass === "pikemen" ? 0.75 : 1;
  if (heavy) return attackerClass === "crossbowmen" ? 0.7 : attackerClass === "slingers" ? 0.15 : 0.25;
  if (leather) return attackerClass === "crossbowmen" ? 0.95 : 0.7;
  return 1;
}
