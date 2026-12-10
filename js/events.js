// Append-only event log. Merging two logs = union by id. Nothing is ever overwritten.
let counter = 0;
export function newId(dev) {
  counter += 1;
  return `${dev}-${Date.now().toString(36)}-${counter.toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}
export function makeEvent(dev, localDayStr, fields, ts = Date.now()) {
  return { id: newId(dev), dev, ts, day: localDayStr, ...fields };
}
export function mergeEvents(a, b) {
  const map = new Map();
  for (const e of a) map.set(e.id, e);
  for (const e of b) if (!map.has(e.id)) map.set(e.id, e);
  return [...map.values()].sort(compareEvents);
}
export function compareEvents(x, y) {
  if (x.ts !== y.ts) return x.ts - y.ts;
  return x.id < y.id ? -1 : x.id > y.id ? 1 : 0;
}
export function shardKey(ev) { return ev.day.slice(0, 7); }
