import { addDays, daysBetween } from './dates.js';

// Ratings: 1 Again, 2 Hard, 3 Good, 4 Easy
export const CONSTANTS = {
  startEase: 2.5,
  minEase: 1.3,
  maxInterval: 180,
  hardFactor: 1.2,
  easyBonus: 1.3,
  firstGood: 1,
  secondGood: 3,
  firstEasy: 4,
  lateCreditCap: 2, // a late-but-remembered review counts up to 2x the scheduled interval
};

export function newCardState() {
  return { ease: CONSTANTS.startEase, interval: 0, reps: 0, lapses: 0, lastDay: null, due: null, seen: false };
}

// Deterministic +-5% fuzz so cards created together do not all return on the same day.
export function fuzz(interval, seedStr) {
  if (interval < 8) return interval;
  let h = 0;
  for (let i = 0; i < seedStr.length; i++) h = (h * 31 + seedStr.charCodeAt(i)) >>> 0;
  const f = 0.95 + (h % 11) / 100; // 0.95 .. 1.05
  return Math.max(1, Math.round(interval * f));
}

// Effective interval used as the base for growth.
// Early review: growth is based on the elapsed time (so early reviews grow less).
// Late review: some credit for remembering, capped.
export function baseInterval(state, today) {
  if (!state.seen || state.interval === 0) return 0;
  const elapsed = Math.max(0, daysBetween(state.lastDay, today));
  if (elapsed >= state.interval) {
    return Math.min(state.interval + 0.5 * (elapsed - state.interval), state.interval * CONSTANTS.lateCreditCap);
  }
  return Math.max(1, elapsed);
}

export function review(state, rating, today, cardId = '') {
  const s = { ...state, seen: true };
  const base = baseInterval(state, today);
  let interval;
  if (rating === 1) {
    s.lapses += 1;
    s.reps = 0;
    s.ease = Math.max(CONSTANTS.minEase, s.ease - 0.2);
    interval = 1;
  } else if (rating === 2) {
    s.ease = Math.max(CONSTANTS.minEase, s.ease - 0.15);
    interval = state.reps === 0 ? 1 : Math.max(1, Math.round(base * CONSTANTS.hardFactor));
    s.reps = Math.max(1, state.reps);
  } else if (rating === 3) {
    if (state.reps === 0) interval = CONSTANTS.firstGood;
    else if (state.reps === 1) interval = Math.max(CONSTANTS.secondGood, Math.round(base * 1.5));
    else interval = Math.round(base * s.ease);
    s.reps = state.reps + 1;
  } else {
    s.ease = s.ease + 0.15;
    if (state.reps === 0) interval = CONSTANTS.firstEasy;
    else interval = Math.round(Math.max(base, 1) * s.ease * CONSTANTS.easyBonus);
    s.reps = state.reps + 1;
  }
  interval = Math.min(CONSTANTS.maxInterval, Math.max(1, interval));
  interval = Math.min(CONSTANTS.maxInterval, fuzz(interval, cardId + ':' + s.reps));
  s.interval = interval;
  s.lastDay = today;
  s.due = addDays(today, interval);
  return s;
}

// Suggested rating from ticked key points.
export function suggestRating(ticked, total) {
  if (!total) return 3;
  const r = ticked / total;
  if (r < 0.5) return 1;
  if (r < 0.75) return 2;
  if (r < 1) return 3;
  return 3; // all ticked: Good; Easy is always the user's choice
}
