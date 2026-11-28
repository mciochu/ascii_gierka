/** Recruitment recipes and end-of-game rules shared by the DOMINIUM interface and simulation. */
import type { ResourceId } from "./logistics.ts";

export type BarracksUnitClass = "archers" | "crossbowmen" | "pikemen" | "macemen" | "swordsmen" | "knights";
export type MercenaryUnitClass = "arab-archers" | "slaves" | "assassins" | "horse-archers";
export type RecruitableUnitClass = BarracksUnitClass | MercenaryUnitClass;
export type RecruitSource = "barracks" | "mercenary";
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
  archers: { label: "Łucznik", source: "barracks", goldCost: 12, health: 40, damage: 8, range: 260, speed: 82, variant: 1, requirements: ["bow"] },
  crossbowmen: { label: "Kusznik", source: "barracks", goldCost: 20, health: 65, damage: 22, range: 208, speed: 72, variant: 4, requirements: ["crossbow", "leatherArmor"] },
  pikemen: { label: "Włócznik", source: "barracks", goldCost: 8, health: 45, damage: 10, range: 26, speed: 94, variant: 0, requirements: ["pike"] },
  macemen: { label: "Pałkarz", source: "barracks", goldCost: 20, health: 90, damage: 24, range: 26, speed: 112, variant: 5, requirements: ["mace", "leatherArmor"] },
  swordsmen: { label: "Zbrojny", source: "barracks", goldCost: 40, health: 180, damage: 32, range: 26, speed: 40, variant: 5, requirements: ["sword", "plateArmor"] },
  knights: { label: "Rycerz", source: "barracks", goldCost: 40, health: 170, damage: 30, range: 26, speed: 150, variant: 2, requirements: ["sword", "plateArmor"] },
  "arab-archers": { label: "Łucznik arabski", source: "mercenary", goldCost: 75, health: 45, damage: 9, range: 260, speed: 82, variant: 1, requirements: [] },
  slaves: { label: "Niewolnik", source: "mercenary", goldCost: 5, health: 15, damage: 6, range: 26, speed: 120, variant: 0, requirements: [] },
  assassins: { label: "Asasyn", source: "mercenary", goldCost: 60, health: 80, damage: 22, range: 26, speed: 104, variant: 5, requirements: [] },
  "horse-archers": { label: "Konny łucznik", source: "mercenary", goldCost: 80, health: 95, damage: 9, range: 234, speed: 138, variant: 2, requirements: [] }
};

export function canRecruitUnit(
  unitClass: RecruitableUnitClass,
  unemployed: number,
  weaponStock: number,
  outcome: GameOutcome = "playing",
  availableGold = Number.MAX_SAFE_INTEGER
): boolean {
  const recipe = RECRUITMENT_RECIPES[unitClass];
  return outcome === "playing" && recipe?.source === "barracks" &&
    Number.isFinite(unemployed) && unemployed >= 1 &&
    Number.isFinite(weaponStock) && weaponStock >= 1 &&
    Number.isFinite(availableGold) && availableGold >= recipe.goldCost;
}

export function canHireMercenary(
  unitClass: MercenaryUnitClass,
  availableGold: number,
  outcome: GameOutcome = "playing"
): boolean {
  const recipe = RECRUITMENT_RECIPES[unitClass];
  return outcome === "playing" && recipe?.source === "mercenary" &&
    Number.isFinite(availableGold) && availableGold >= recipe.goldCost;
}

/** Lord death is the decisive game condition; simultaneous deaths are a draw. */
export function resolveLordOutcome(playerLordAlive: boolean, enemyLordAlive: boolean): GameOutcome {
  if (playerLordAlive && enemyLordAlive) return "playing";
  if (!playerLordAlive && !enemyLordAlive) return "draw";
  return playerLordAlive ? "victory" : "defeat";
}
