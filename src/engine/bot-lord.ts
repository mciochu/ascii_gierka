/** Minimal opponent brain: launch increasingly large raids on the player's Lord. */
export const BOT_RAID_INTERVAL_SECONDS = 120;

export interface BotLordState {
  wave: number;
  nextRaidAtSeconds: number;
}

export interface BotLordAction {
  wave: number;
  unitCount: number;
}

export function createBotLordState(elapsedSeconds = 0): BotLordState {
  const safeElapsed = Number.isFinite(elapsedSeconds) ? Math.max(0, elapsedSeconds) : 0;
  const nextWave = Math.floor(safeElapsed / BOT_RAID_INTERVAL_SECONDS) + 1;
  return {
    wave: nextWave - 1,
    nextRaidAtSeconds: nextWave * BOT_RAID_INTERVAL_SECONDS
  };
}

export function advanceBotLord(state: BotLordState, elapsedSeconds: number): BotLordAction | null {
  if (!Number.isFinite(elapsedSeconds) || elapsedSeconds < state.nextRaidAtSeconds) return null;
  state.wave += 1;
  state.nextRaidAtSeconds = elapsedSeconds + BOT_RAID_INTERVAL_SECONDS;
  return {
    wave: state.wave,
    unitCount: Math.min(14, 4 + state.wave * 2)
  };
}
