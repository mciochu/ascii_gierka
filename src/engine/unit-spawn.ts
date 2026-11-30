/** Stable spiral placement keeps spawned individuals apart while preserving the first unit's anchor. */
export function unitSpawnPosition(index: number, x: number, y: number): { x: number; y: number } {
  if (!Number.isInteger(index) || index <= 0) return { x, y };
  let col = 0;
  let row = 0;
  let dx = 1;
  let dy = 0;
  let segmentLength = 1;
  let segmentProgress = 0;
  let turns = 0;
  for (let step = 0; step < index; step += 1) {
    col += dx;
    row += dy;
    segmentProgress += 1;
    if (segmentProgress === segmentLength) {
      segmentProgress = 0;
      [dx, dy] = [-dy, dx];
      turns += 1;
      if (turns % 2 === 0) segmentLength += 1;
    }
  }
  return { x: x + col * 30, y: y + row * 28 };
}

