import type { GameEntity } from "./world.ts";

/** Find the nearest living hostile without allocating, mapping or sorting candidate arrays. */
export function nearestCombatTarget(
  source: Pick<GameEntity, "x" | "y" | "team">,
  candidates: readonly GameEntity[],
  maxRange: number
): GameEntity | undefined {
  const maximumDistanceSquared = maxRange * maxRange;
  let nearest: GameEntity | undefined;
  let bestDistanceSquared = maximumDistanceSquared;

  for (const candidate of candidates) {
    if (candidate.health <= 0 || candidate.team === source.team) continue;
    const dx = candidate.x - source.x;
    const dy = candidate.y - source.y;
    const distanceSquared = dx * dx + dy * dy;
    if (distanceSquared < bestDistanceSquared) {
      bestDistanceSquared = distanceSquared;
      nearest = candidate;
    }
  }
  return nearest;
}
