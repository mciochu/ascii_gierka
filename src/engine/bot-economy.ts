/** Small deterministic economy for the opponent's stockpile, recruitment and defensive builds. */
export interface BotLordEconomyState {
  gold: number;
  wood: number;
  stone: number;
  population: number;
  lastElapsedSeconds: number;
  nextBuildAtSeconds: number;
  towerCount: number;
}

export interface BotLordBuildAction {
  kind: "watchtower";
  index: number;
}

export interface BotResourceCost {
  gold: number;
  wood: number;
  stone: number;
}

const WATCHTOWER_COST: BotResourceCost = { gold: 0, wood: 70, stone: 30 };

function safeElapsed(value: number): number {
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}

export function createBotLordEconomyState(elapsedSeconds = 0): BotLordEconomyState {
  const now = safeElapsed(elapsedSeconds);
  return {
    gold: 120,
    wood: 100,
    stone: 60,
    population: 18,
    lastElapsedSeconds: now,
    nextBuildAtSeconds: now + 90,
    towerCount: 0
  };
}

export function restoreBotLordEconomyState(value: unknown, elapsedSeconds = 0): BotLordEconomyState {
  const fallback = createBotLordEconomyState(elapsedSeconds);
  if (!value || typeof value !== "object") return fallback;
  const record = value as Partial<BotLordEconomyState>;
  if (![record.gold, record.wood, record.stone, record.population, record.lastElapsedSeconds,
    record.nextBuildAtSeconds, record.towerCount].every((field) => Number.isFinite(field))) return fallback;
  return {
    gold: Math.max(0, Math.min(100000, record.gold!)),
    wood: Math.max(0, Math.min(100000, record.wood!)),
    stone: Math.max(0, Math.min(100000, record.stone!)),
    population: Math.max(0, Math.min(500, record.population!)),
    lastElapsedSeconds: Math.min(safeElapsed(elapsedSeconds), Math.max(0, record.lastElapsedSeconds!)),
    nextBuildAtSeconds: Math.max(safeElapsed(elapsedSeconds), record.nextBuildAtSeconds!),
    towerCount: Math.max(0, Math.min(100, Math.trunc(record.towerCount!)))
  };
}

export function spendBotResources(state: BotLordEconomyState, cost: BotResourceCost): boolean {
  if (state.gold < cost.gold || state.wood < cost.wood || state.stone < cost.stone) return false;
  state.gold -= cost.gold;
  state.wood -= cost.wood;
  state.stone -= cost.stone;
  return true;
}

export function refundBotResources(state: BotLordEconomyState, cost: BotResourceCost): void {
  state.gold = Math.min(100000, state.gold + cost.gold);
  state.wood = Math.min(100000, state.wood + cost.wood);
  state.stone = Math.min(100000, state.stone + cost.stone);
}

export function advanceBotLordEconomy(
  state: BotLordEconomyState,
  elapsedSeconds: number
): BotLordBuildAction[] {
  const now = safeElapsed(elapsedSeconds);
  const delta = Math.max(0, now - state.lastElapsedSeconds);
  state.lastElapsedSeconds = now;
  state.gold = Math.min(100000, state.gold + delta * 0.26);
  state.wood = Math.min(100000, state.wood + delta * 0.16);
  state.stone = Math.min(100000, state.stone + delta * 0.09);
  state.population = Math.min(40, state.population + delta * 0.02);

  const actions: BotLordBuildAction[] = [];
  let attempts = 0;
  while (now >= state.nextBuildAtSeconds && attempts < 4) {
    attempts += 1;
    state.nextBuildAtSeconds += 60;
    if (!spendBotResources(state, WATCHTOWER_COST)) continue;
    state.towerCount += 1;
    actions.push({ kind: "watchtower", index: state.towerCount });
    state.nextBuildAtSeconds += 120;
  }
  return actions;
}

export const BOT_WATCHTOWER_COST = WATCHTOWER_COST;
