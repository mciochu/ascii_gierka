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

test("Crusader roster: seven barracks units and seven mercenaries", async () => {
  const { unitCombatStats, canWorkMoat, canShootWhileMoving, unitAttackInterval, armorDamageMultiplier } = await import("../src/engine/warfare.ts");
  assert.equal(Object.values(RECRUITMENT_RECIPES).filter(r=>r.source==="barracks").length,7);
  assert.equal(Object.values(RECRUITMENT_RECIPES).filter(r=>r.source==="mercenary").length,7);
  assert.equal(RECRUITMENT_RECIPES.spearmen.goldCost,8);
  assert.equal(RECRUITMENT_RECIPES.pikemen.goldCost,20);
  assert.ok(unitCombatStats("pikemen").health > unitCombatStats("spearmen").health);
  assert.ok(unitCombatStats("pikemen").speed < unitCombatStats("spearmen").speed);
  for (const [type,cost] of [["slingers",12],["arab-swordsmen",80],["fire-throwers",100]]) {
    assert.equal(canHireMercenary(type,cost),true);
    assert.equal(canHireMercenary(type,cost-1),false);
  }
  for(const key of ["spearmen","archers","pikemen","macemen","engineers","slaves"]) assert.equal(canWorkMoat(key),true);
  for(const key of ["knights","crossbowmen","horse-archers","assassins"]) assert.equal(canWorkMoat(key),false);
  assert.equal(canShootWhileMoving("horse-archers"),true);
  assert.equal(canShootWhileMoving("archers"),false);
  assert.ok(unitAttackInterval("crossbowmen")>unitAttackInterval("archers"));
  assert.ok(armorDamageMultiplier("crossbowmen","pikemen",true)>armorDamageMultiplier("archers","pikemen",true));
  assert.equal(armorDamageMultiplier("fire-throwers","pikemen",true),1);
});

test("czarni mnisi wymagają chłopa i 10 zł, nie wymagają uzbrojenia; najemnicy wymagają chłopa", () => {
  assert.equal(RECRUITMENT_RECIPES["black-monks"].source,"cathedral");
  assert.equal(canRecruitUnit("black-monks",1,0,"playing",10),true);
  assert.equal(canRecruitUnit("black-monks",0,0,"playing",10),false);
  assert.equal(canRecruitUnit("black-monks",1,0,"playing",9),false);
  assert.equal(canHireMercenary("slaves",5,"playing",0),false);
  assert.equal(canHireMercenary("slaves",5,"playing",1),true);
});
test("asasyn ukryty poza promieniem wykrywania; konny łucznik nie ściga automatycznie", async () => {
  const { CombatSpatialIndex, isRangedUnit } = await import("../src/engine/unit-ai.ts");
  const grid={tileWidth:25,tileHeight:25};
  const assassin={id:"a",x:200,y:200,kind:"unit",team:"enemy",health:80,unitClass:"assassins"};
  const observer={id:"p",x:99,y:200,kind:"unit",team:"player",health:40,unitClass:"archers"};
  assert.equal(new CombatSpatialIndex([assassin,observer]).visibleTo(grid,assassin,"player"),false);
  assert.equal(new CombatSpatialIndex([assassin,{...observer,x:100}]).visibleTo(grid,assassin,"player"),true);
  assert.equal(new CombatSpatialIndex([assassin,{...observer,x:100,health:0}]).visibleTo(grid,assassin,"player"),false);
  assert.equal(new CombatSpatialIndex([assassin,observer]).visibleTo(grid,assassin,"enemy"),true);
  assert.equal(isRangedUnit({unitClass:"slingers"}),true);
  assert.equal(isRangedUnit({unitClass:"fire-throwers"}),true);
});
