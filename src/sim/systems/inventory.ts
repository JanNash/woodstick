/**
 * Items the player carries: a sorted list of item ids, one of each (plan M9). Giving
 * something already carried changes nothing, so a repeated dialogue tag is harmless.
 */
export function addItem(items: string[], id: string): boolean {
  if (items.includes(id)) return false;
  items.push(id);
  items.sort();
  return true;
}

export function removeItem(items: string[], id: string): boolean {
  const i = items.indexOf(id);
  if (i < 0) return false;
  items.splice(i, 1);
  return true;
}
