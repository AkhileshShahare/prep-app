// Local-day helpers. Days are 'YYYY-MM-DD' strings in the user's local timezone.
export function localDay(ts = Date.now()) {
  const d = new Date(ts);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}
export function dayToUtcMs(day) {
  const [y, m, d] = day.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}
export function daysBetween(a, b) {
  return Math.round((dayToUtcMs(b) - dayToUtcMs(a)) / 86400000);
}
export function addDays(day, n) {
  const d = new Date(dayToUtcMs(day) + n * 86400000);
  return d.toISOString().slice(0, 10);
}
export function monthOf(day) { return day.slice(0, 7); }
