/** Old singleplayer formats were retired by explicit project-owner decision.
 * Delete only the three historical save slots, never checkpoints or preferences.
 */
export const RETIRED_SAVE_KEYS = [
 "dominium.save.v1",
 "dominium.save.map1.v1",
 "dominium.save.map1.terrain2.v1"
] as const;

export function removeRetiredSaves(storage: Pick<Storage,"removeItem">): void {
 for(const key of RETIRED_SAVE_KEYS) storage.removeItem(key);
}
