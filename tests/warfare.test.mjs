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
      pikemen: ["pike"],
      macemen: ["mace", "leatherArmor"],
      swordsmen: ["sword", "plateArmor"],
      knights: ["sword", "plateArmor"]
    }
  );
  assert.deepEqual(
    Object.entries(RECRUITMENT_RECIPES).filter(([, value]) => value.source === "mercenary").map(([, value]) => value.requirements),
    [[], [], [], []]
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
