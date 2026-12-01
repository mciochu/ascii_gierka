import { unitSpawnPosition } from "./unit-spawn.ts";

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Upgrade count-based saves by cloning each legacy squad record into individual soldiers.
 * The root ID remains assigned to the first soldier so old selections/control groups still resolve.
 */
export function expandLegacyUnitRecords(records: Record<string, unknown>[]): Record<string, unknown>[] {
  const legacyGroupId = /^(guard|archers|riders|raiders|bot-(?:raiders|slaves)-\d+|recruit-(?:archers|crossbowmen|spearmen|pikemen|macemen|swordsmen|knights|black-monks|engineers|laddermen|miners|dogs)-\d+|mercenary-(?:arab-archers|slaves|assassins|horse-archers|slingers|arab-swordsmen|fire-throwers)-\d+)$/;
  const expandedRecords: Record<string, unknown>[] = [];
  for (const record of records) {
    const id = String(record.id);
    const oldCount = typeof record.count === "number" && Number.isFinite(record.count)
      ? Math.max(1, Math.min(200, Math.trunc(record.count))) : 1;
    const { count: _legacyCount, ...singleRecord } = record;
    if (oldCount <= 1 || !legacyGroupId.test(id)) {
      expandedRecords.push(singleRecord);
      continue;
    }
    for (let index = 0; index < oldCount; index += 1) {
      const position = unitSpawnPosition(index, Number(record.x), Number(record.y));
      const offsetX = position.x - Number(record.x);
      const offsetY = position.y - Number(record.y);
      const shiftPoint = (value: unknown): unknown => isRecord(value) &&
        typeof value.x === "number" && typeof value.y === "number"
        ? { ...value, x: value.x + offsetX, y: value.y + offsetY } : value;
      const migrated: Record<string, unknown> = {
        ...singleRecord,
        id: index === 0 ? id : id + "-u" + (index + 1),
        x: position.x,
        y: position.y
      };
      if (record.moveTarget !== undefined) migrated.moveTarget = shiftPoint(record.moveTarget);
      if (record.attackMoveTarget !== undefined) migrated.attackMoveTarget = shiftPoint(record.attackMoveTarget);
      if (record.stanceReturnTarget !== undefined) migrated.stanceReturnTarget = shiftPoint(record.stanceReturnTarget);
      if (Array.isArray(record.movementQueue)) migrated.movementQueue = record.movementQueue.map(shiftPoint);
      expandedRecords.push(migrated);
    }
  }
  return expandedRecords;
}
