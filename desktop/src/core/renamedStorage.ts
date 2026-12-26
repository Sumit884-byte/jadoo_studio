/**
 * Read a localStorage value saved under the app's old name, Jadoo Studio, if the new key is unset.
 * Writes go to the new key only, so the old value is used at most until the next save.
 */
export function readRenamed(key: string, oldKey: string): string | null {
  return localStorage.getItem(key) ?? localStorage.getItem(oldKey);
}
