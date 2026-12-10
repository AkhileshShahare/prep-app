import { addDays, daysBetween } from './dates.js';
import { estimate, gapDays, minutesByTrack } from './state.js';

// A plan is a list of tasks: {key, kind, track, est, card?, problem?}
// kind: 'card' | 'problem' | 'recode' | 'jswrite'
// track: 'dsa' | 'revision' | 'js'

const SKIP_DECAY_DAYS = 7;

export function isComeback(st, today) {
  return st.lastActivityDay != null && gapDays(st, today) >= st.settings.comebackDays;
}

export function weekStart(day) {
  // Monday-start week, computed in UTC on the date string (timezone safe)
  const [y, m, d] = day.split('-').map(Number);
  const dow = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
  return addDays(day, -dow);
}

function introBudgetLeft(st, today, comeback) {
  const recentComeback = comeback || st.sessions.some((s) => s.comeback && daysBetween(s.day, today) < 14);
  const budget = recentComeback ? st.settings.comebackIntroPerWeek : st.settings.introPerWeek;
  const from = addDays(today, -6);
  const used = st.intros.filter((d) => d >= from && d <= today).length;
  return Math.max(0, budget - used);
}

export function skipPenalty(st, key, today) {
  let p = 0;
  for (const s of st.skips) {
    if (s.key !== key) continue;
    const age = daysBetween(s.day, today);
    if (age >= 0 && age < SKIP_DECAY_DAYS) p += (SKIP_DECAY_DAYS - age) / SKIP_DECAY_DAYS;
  }
  return p;
}

function dueCards(st, content, today, comeback) {
  const list = [];
  for (const [id, c] of Object.entries(st.cards)) {
    const info = content.cards[id];
    if (!info || !c.due || c.due > today) continue;
    list.push({ id, info, state: c, overdue: daysBetween(c.due, today) });
  }
  if (comeback) {
    // easiest first: highest ease, then longest interval
    list.sort((a, b) => b.state.ease - a.state.ease || b.state.interval - a.state.interval);
  } else {
    list.sort((a, b) => b.overdue - a.overdue || a.state.ease - b.state.ease);
  }
  return list;
}

function unseenCards(st, content, track) {
  return Object.values(content.cards)
    .filter((c) => c.track === track && !c.codeOnly && !st.cards[c.id])
    .sort((a, b) => a.order - b.order);
}

function cardTask(info, est) {
  return { key: 'card:' + info.id, kind: 'card', track: info.track === 'dsa' ? 'revision' : 'js', est, card: info.id };
}

export function planSession({ st, content, minutes, mode, today }) {
  const comeback = isComeback(st, today);
  let budget = minutes;
  if (comeback) {
    budget = Math.min(budget, 10);
    mode = 'cards';
  }
  const cardEst = estimate(st, 'card');
  const tasks = [];
  const used = new Set();
  const planned = { dsa: 0, revision: 0, js: 0 };
  const push = (t) => {
    tasks.push(t);
    used.add(t.key);
    budget -= t.est;
    planned[t.track] += t.est;
  };

  const due = dueCards(st, content, today, comeback);
  let introLeft = introBudgetLeft(st, today, comeback);

  // 1. Warm-up: due cards, capped at about 5 minutes.
  let warm = 5;
  for (const d of due) {
    if (warm < cardEst || budget < cardEst) break;
    push(cardTask(d.info, cardEst));
    warm -= cardEst;
  }

  // 2. Main work, balanced by which track is furthest behind its target share.
  const done = minutesByTrack(st, today, 14);
  const lighter = !!st.lighter[weekStart(today)];
  const target = (t) => st.settings.weeklyTargets[t] * 2 * (lighter ? 0.5 : 1);
  const remainingDue = () => due.filter((d) => !used.has('card:' + d.id));
  const unseen = { revision: unseenCards(st, content, 'dsa'), js: unseenCards(st, content, 'js') };
  const newProblems = content.problems.filter((p) => !p.deferred && !p.solvedBefore && content.cards['c-' + p.slug]);

  const candidate = (track) => {
    if (track === 'dsa') {
      if (mode !== 'coding') return null;
      const recodeEst = estimate(st, 'recode');
      for (const p of content.problems) {
        if (st.recodePending[p.id] && !used.has('recode:' + p.id) && budget >= 15) {
          return { key: 'recode:' + p.id, kind: 'recode', track: 'dsa', est: Math.min(recodeEst, budget), problem: p.id };
        }
      }
      const est = estimate(st, 'problem');
      if (budget < 20) return null;
      for (const p of newProblems) {
        if (st.problems[p.id] || used.has('problem:' + p.id)) continue;
        return { key: 'problem:' + p.id, kind: 'problem', track: 'dsa', est: Math.min(est, budget), problem: p.id };
      }
      return null;
    }
    if (track === 'revision') {
      const d = remainingDue().find((x) => x.info.track === 'dsa');
      if (d && cardEst <= budget) return cardTask(d.info, cardEst);
      if (introLeft > 0) {
        const c = unseen.revision.find((x) => !used.has('card:' + x.id));
        if (c && cardEst <= budget) return { ...cardTask(c, cardEst), intro: true };
      }
      return null;
    }
    if (track === 'js') {
      const d = remainingDue().find((x) => x.info.track === 'js');
      if (d && cardEst <= budget) return cardTask(d.info, cardEst);
      const c = unseen.js.find((x) => !used.has('card:' + x.id));
      if (c && cardEst <= budget) return cardTask(c, cardEst);
      if (mode === 'coding') {
        const w = Object.values(content.cards)
          .filter((x) => x.kind === 'jswrite' && !st.done['jswrite:' + x.id] && !used.has('jswrite:' + x.id))
          .sort((a, b) => a.order - b.order)[0];
        const est = estimate(st, 'jswrite');
        if (w && est <= budget) return { key: 'jswrite:' + w.id, kind: 'jswrite', track: 'js', est, card: w.id };
      }
      return null;
    }
    return null;
  };

  let guard = 0;
  while (budget >= cardEst && guard++ < 80) {
    const order = ['dsa', 'revision', 'js']
      .map((t) => ({ t, deficit: target(t) - done[t] - planned[t] }))
      .sort((a, b) => b.deficit - a.deficit);
    const cands = order.map((o) => candidate(o.t)).filter(Boolean);
    if (!cands.length) break;
    // skipped tasks wait: prefer a candidate that was not skipped recently
    const fresh = cands.find((c) => skipPenalty(st, c.key, today) < 0.5);
    const picked = fresh || cands[0];
    if (picked.intro) introLeft -= 1;
    push(picked);
  }
  return { tasks, comeback, mode, minutes };
}

// Coding tasks that exist but cannot be offered in cards mode.
export function waitingCodingTasks(st, content) {
  let n = 0;
  for (const p of content.problems) if (st.recodePending[p.id]) n++;
  for (const p of content.problems) {
    if (!p.deferred && !p.solvedBefore && !st.problems[p.id] && content.cards['c-' + p.slug]) n++;
  }
  for (const c of Object.values(content.cards)) if (c.kind === 'jswrite' && !st.done['jswrite:' + c.id]) n++;
  return n;
}
