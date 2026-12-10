import { addDays, daysBetween } from './dates.js';
import { estimate, median } from './state.js';

// Readiness criteria (shown on the Progress screen). A guide, not a gate.
export const PRIORITY_TOPICS = ['Trees', 'Heap / Priority Queue', 'Graphs', 'Backtracking', '1-D Dynamic Programming', 'Intervals', 'Greedy'];

export function solvedSet(st, content) {
  const s = new Set();
  for (const p of content.problems) if (p.solvedBefore) s.add(p.id);
  for (const [id, v] of Object.entries(st.problems)) if (v.outcome === 'solved' || v.outcome === 'hints') s.add(id);
  return s;
}

export function retentionRate(st, events, today, days = 14) {
  const from = addDays(today, -days + 1);
  const rs = events.filter((e) => e.t === 'review' && e.day >= from && e.day <= today && e.rating);
  if (!rs.length) return null;
  const good = rs.filter((e) => e.rating >= 3).length;
  return { rate: good / rs.length, n: rs.length };
}

export function priorityProgress(st, content) {
  const solved = solvedSet(st, content);
  const prio = content.problems.filter((p) => PRIORITY_TOPICS.includes(p.topic));
  const done = prio.filter((p) => solved.has(p.id)).length;
  return { done, total: prio.length };
}

export function readiness(st, content, events, today) {
  const pp = priorityProgress(st, content);
  const ret = retentionRate(st, events, today);
  const checks = st.settings.manual || {};
  const sd = Number(checks.systemDesign || 0);
  const mocks = Number(checks.mocks || 0);
  const items = [
    { id: 'dsa', label: `Priority DSA topics (${pp.done}/${pp.total})`, ok: pp.total > 0 && pp.done >= Math.min(70, pp.total) },
    { id: 'retention', label: ret ? `Recall quality ${Math.round(ret.rate * 100)}% over ${ret.n} reviews (need 80%)` : 'Recall quality (no reviews yet)', ok: !!ret && ret.n >= 20 && ret.rate >= 0.8 },
    { id: 'sd', label: `System design topics explained out loud (${sd}/5)`, ok: sd >= 5, manual: 'systemDesign' },
    { id: 'mocks', label: `Mock interviews (${mocks}/3)`, ok: mocks >= 3, manual: 'mocks' },
  ];
  return { items, ready: items.every((i) => i.ok) };
}

// Estimated date to finish the priority DSA topics at the recent pace. Null when there is not enough data.
export function estimatedFinish(st, content, today) {
  const recent = st.activity.filter((a) => a.track === 'dsa' && a.day > addDays(today, -28) && a.day <= today);
  const activeDays = new Set(recent.map((a) => a.day)).size;
  const mins = recent.reduce((s, a) => s + a.mins, 0);
  if (activeDays < 3 || mins < 60) return null;
  const pp = priorityProgress(st, content);
  const remaining = pp.total - pp.done;
  if (remaining <= 0) return today;
  const minsPerProblem = estimate(st, 'problem');
  const perDay = mins / 28;
  const days = Math.ceil((remaining * minsPerProblem) / perDay);
  return addDays(today, Math.min(days, 730));
}

export function weekSummary(st, today) {
  const from = addDays(today, -6);
  const by = { dsa: 0, revision: 0, js: 0 };
  for (const a of st.activity) if (a.day >= from && a.day <= today) by[a.track] += a.mins;
  return by;
}

// Study-time habit: most common weekday/hour window from session start times.
export function usualWindow(st) {
  if (st.sessions.length < 6) return null;
  const buckets = new Map();
  for (const s of st.sessions) {
    const d = new Date(s.ts);
    const key = `${d.getHours() < 12 ? 'morning' : d.getHours() < 17 ? 'afternoon' : 'evening'}`;
    buckets.set(key, (buckets.get(key) || 0) + 1);
  }
  const best = [...buckets.entries()].sort((a, b) => b[1] - a[1])[0];
  const hours = st.sessions.map((s) => new Date(s.ts).getHours());
  const hour = Math.round(median(hours));
  const dayCounts = new Array(7).fill(0);
  for (const s of st.sessions) dayCounts[new Date(s.ts).getDay()]++;
  const days = dayCounts.map((c, i) => ({ c, i })).sort((a, b) => b.c - a.c).slice(0, 3).map((x) => x.i).sort();
  return { part: best[0], hour, days };
}
