import test from "node:test";
import assert from "node:assert/strict";
import { canHireMercenary, canRecruitUnit, resolveLordOutcome, RECRUITMENT_RECIPES } from "../src/engine/warfare.ts";

test("rekrutacja wymaga aktywnej rozgrywki, chłopa i właściwej broni", () => {
  assert.equal(canRecruitUnit("archers", 1, 1), true);
  assert.equal(canRecruitUnit("crossbowmen", 1, 1), true);
  assert.equal(canRecruitUnit("pikemen", 1, 1), true);
  assert.equal(canRecruitUnit("swordsmen", 1, 1), true);
  assert.equal(canRecruitUnit("knights", 1, 1), true);
  assert.equal(canRecruitUnit("archers", 1, 1, "playing", 11), false);
  assert.equal(canRecruitUnit("archers", 1, 1, "playing", 12), true);
  assert.equal(canRecruitUnit("archers", 0, 1), false);
  assert.equal(canRecruitUnit("archers", 1, 0), false);
  assert.equal(canRecruitUnit("archers", 1, 1, "victory"), false);
  assert.equal(canRecruitUnit("archers", 1, 1, "defeat"), false);
});

test("receptury rozdzielają wyposażenie koszar i najemników", () => {
  assert.deepEqual(
    Object.fromEntries(Object.entries(RECRUITMENT_RECIPES).filter(([, value]) => value.source === "barracks").map(([key, value]) => [key, value.requirements])),
    {
      archers: ["bow"],
      crossbowmen: ["crossbow", "leatherArmor"],
      spearmen: ["spear"],
      pikemen: ["pike", "plateArmor"],
      macemen: ["mace", "leatherArmor"],
      swordsmen: ["sword", "plateArmor"],
      knights: ["sword", "plateArmor"]
    }
  );
  assert.deepEqual(
    Object.entries(RECRUITMENT_RECIPES).filter(([, value]) => value.source === "mercenary").map(([, value]) => value.requirements),
    [[], [], [], [], [], [], []]
  );
});

test("najemnicy wymagają złota i aktywnej rozgrywki", () => {
  assert.equal(canHireMercenary("slaves", 5), true);
  assert.equal(canHireMercenary("slaves", 4), false);
  assert.equal(canHireMercenary("arab-archers", 75), true);
  assert.equal(canHireMercenary("assassins", 60, "victory"), false);
});

test("śmierć Lorda rozstrzyga zwycięstwo, porażkę lub remis", () => {
  assert.equal(resolveLordOutcome(true, true), "playing");
  assert.equal(resolveLordOutcome(true, false), "victory");
  assert.equal(resolveLordOutcome(false, true), "defeat");
  assert.equal(resolveLordOutcome(false, false), "draw");
});

test("all four ranged classes use whole-tile ranges rounded from the balance targets", async () => {
  const { unitCombatStats } = await import("../src/engine/warfare.ts");
  assert.equal(unitCombatStats("archers").range, 425);
  assert.equal(unitCombatStats("arab-archers").range, 425);
  assert.equal(unitCombatStats("horse-archers").range, 375);
  assert.equal(unitCombatStats("crossbowmen").range, 500);
  for (const key of ["archers","arab-archers","horse-archers","crossbowmen"]) assert.equal(unitCombatStats(key).range % 25, 0);
  assert.equal(unitCombatStats("pikemen").range,26);
});

test("old saved units use canonical stats without healing or reviving", async () => {
  const { unitCombatState } = await import("../src/engine/warfare.ts");
  const fresh = unitCombatState("archers");
  assert.equal(fresh.health,40);
  assert.deepEqual(unitCombatState("archers",{health:100,maxHealth:100}),fresh);
  assert.equal(unitCombatState("archers",{health:50,maxHealth:100}).health,20);
  assert.equal(unitCombatState("archers",{health:0,maxHealth:100}).health,0);
  assert.equal(unitCombatState("crossbowmen",{health:32.5,maxHealth:65}).attackRange,500);
  assert.equal(unitCombatState("scouts").moveSpeed,142);
});

test("wszystkie typy wojska przechodzą zapis i odczyt identyfikatora", async () => {
  const { parseRecruitId } = await import("../src/engine/warfare.ts");
  for (const [unitClass, recipe] of Object.entries(RECRUITMENT_RECIPES)) {
    const prefix = recipe.source === "barracks" ? "recruit" : "mercenary";
    for (const suffix of ["", "-u3"]) assert.deepEqual(parseRecruitId(prefix + "-" + unitClass + "-12" + suffix), { unitClass, index: 12 });
  }
  assert.equal(parseRecruitId("mercenary-knights-1"), undefined);
  assert.equal(parseRecruitId("recruit-unknown-1"), undefined);
});
test("konie, piki, pancerz i kusze mają odrębne role", async () => {
  const { freeWarhorses, attackMultiplier } = await import("../src/engine/warfare.ts");
  assert.equal(freeWarhorses(0, 3), 0);
  assert.equal(freeWarhorses(2, 5), 3);
  assert.ok(attackMultiplier("pikemen", "knights") > attackMultiplier("spearmen", "knights"));
  assert.ok(attackMultiplier("crossbowmen", "pikemen") > attackMultiplier("archers", "pikemen"));
  assert.equal(attackMultiplier("slingers", "villagers"), 1);
});
