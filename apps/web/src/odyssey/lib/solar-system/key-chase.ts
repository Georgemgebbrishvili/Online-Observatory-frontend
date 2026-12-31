// Whether Jupiter's keys are after the crew: said by the surface, heard by the
// score, which has a piece for it.

const listeners = new Set<(on: boolean) => void>();
let chasing = false;

export function setKeyChase(on: boolean) {
  if (chasing === on) return;
  chasing = on;
  for (const fn of listeners) fn(on);
}

export function onKeyChase(fn: (on: boolean) => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
