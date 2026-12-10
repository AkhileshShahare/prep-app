import { newCardState, review } from './sm2.js';
import { compareEvents } from './events.js';
import { daysBetween, addDays } from './dates.js';

export const DEFAULT_SETTINGS = {
  weeklyTargets: { dsa: 60, revision: 30, js: 30 }, // minutes per week
  introPerWeek: 8,
  comebackIntroPerWeek: 5,
  comebackDays: 7,
};

export const TRACK_OF_KIND = { problem: 'dsa', recode: 'dsa', card_dsa: 'revision', card_js: 'js', jswrite: 'js' };

// Replay the event log into the current state. Pure function.
export function derive(events, content) {
  const evs = [...events].sort(compareEvents);
  const st = {
    cards: {},          // cardId -> sm2 state
    problems: {},       // problemId -> {outcome, day}
    recodePending: {},  // problemId -> true
    settings: { ...DEFAULT_SETTINGS },
    sessions: [],
    skips: [],          // {key, day}
    notes: {},
    flags: {},
    activity: [],       // {day, track, kind, mins}
    intros: [],         // days on which a legacy card was first reviewed
    lighter: {},        // weekStartDay -> true
    lastActivityDay: null,
    firstActivityDay: null,
    done: {},           // 'recode:ref' / 'jswrite:ref' -> day
  };
  const cardInfo = (id) => content.cards[id];
  for (const e of evs) {
    switch (e.t) {
      case 'review': {
        const info = cardInfo(e.card);
        if (!info) break;
        const prev = st.cards[e.card] || newCardState();
        const wasNew = !prev.seen;
        st.cards[e.card] = review(prev, e.rating, e.day, e.card);
        if (wasNew && info.track === 'dsa') st.intros.push(e.day);
        const track = info.track === 'dsa' ? 'revision' : 'js';
        st.activity.push({ day: e.day, track, kind: 'card', mins: e.mins ?? 2 });
        if (e.rating === 1 && info.track === 'dsa' && info.problemId) st.recodePending[info.problemId] = true;
        touch(st, e.day);
        break;
      }
      case 'problem': {
        st.problems[e.problem] = { outcome: e.outcome, day: e.day };
        const cid = e.cardId || 'c-' + String(e.problem).replace(/^p-/, '');
        if (cardInfo(cid) && !st.cards[cid]) {
          // solving a new problem starts its review schedule (first review tomorrow)
          st.cards[cid] = review(newCardState(), e.outcome === 'solved' ? 3 : e.outcome === 'hints' ? 2 : 1, e.day, cid);
        }
        if (e.outcome !== 'solved') st.recodePending[e.problem] = true;
        st.activity.push({ day: e.day, track: 'dsa', kind: 'problem', mins: e.mins ?? 30 });
        touch(st, e.day);
        break;
      }
      case 'task': {
        st.done[`${e.kind}:${e.ref}`] = e.day;
        if (e.kind === 'recode') delete st.recodePending[e.ref];
        st.activity.push({ day: e.day, track: e.kind === 'recode' ? 'dsa' : 'js', kind: e.kind, mins: e.mins ?? 20 });
        touch(st, e.day);
        break;
      }
      case 'session': st.sessions.push({ day: e.day, ts: e.ts, minutes: e.minutes, mode: e.mode, comeback: !!e.comeback }); break;
      case 'skip': st.skips.push({ key: e.key, day: e.day }); break;
      case 'note': st.notes[e.card] = e.text; break;
      case 'flag': st.flags[e.card] = e.text || true; break;
      case 'setting': {
        if (e.key.startsWith('weeklyTargets.')) st.settings.weeklyTargets = { ...st.settings.weeklyTargets, [e.key.split('.')[1]]: e.value };
        else st.settings[e.key] = e.value;
        break;
      }
      case 'lighter': st.lighter[e.week] = true; break;
      default: break;
    }
  }
  return st;
}

function touch(st, day) {
  if (!st.lastActivityDay || day > st.lastActivityDay) st.lastActivityDay = day;
  if (!st.firstActivityDay || day < st.firstActivityDay) st.firstActivityDay = day;
}

export function gapDays(st, today) {
  if (!st.lastActivityDay) return 0;
  return Math.max(0, daysBetween(st.lastActivityDay, today));
}

export function minutesByTrack(st, today, windowDays = 14) {
  const from = addDays(today, -windowDays + 1);
  const out = { dsa: 0, revision: 0, js: 0 };
  for (const a of st.activity) if (a.day >= from && a.day <= today) out[a.track] += a.mins;
  return out;
}

export function median(values) {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export const DEFAULT_MINUTES = { card: 2, problem: 30, recode: 20, jswrite: 15 };
const MIN_SAMPLES = 5;

// Rolling median of real durations, falling back to defaults on cold start.
export function estimate(st, kind) {
  const samples = st.activity.filter((a) => a.kind === kind && a.mins > 0 && a.mins < 180).slice(-20).map((a) => a.mins);
  if (samples.length < MIN_SAMPLES) return DEFAULT_MINUTES[kind];
  return Math.max(1, Math.round(median(samples)));
}
