import test from 'node:test';
import assert from 'node:assert/strict';
import { newCardState, review, suggestRating, CONSTANTS, baseInterval } from '../js/sm2.js';
import { mergeEvents, makeEvent } from '../js/events.js';
import { derive, estimate, DEFAULT_MINUTES } from '../js/state.js';
import { planSession, isComeback, weekStart, waitingCodingTasks } from '../js/planner.js';
import { addDays, daysBetween } from '../js/dates.js';
import { buildIcs } from '../js/ics.js';
import { readiness, estimatedFinish } from '../js/progress.js';

const T = '2026-12-10';

function fixture() {
  const cards = {};
  const problems = [];
  const add = (slug, i, solvedBefore, deferred = false) => {
    problems.push({ id: 'p-' + slug, slug, title: slug, topic: 'Arrays & Hashing', solvedBefore, deferred, order: i });
    cards['c-' + slug] = { id: 'c-' + slug, track: 'dsa', problemId: 'p-' + slug, order: i, title: slug };
  };
  for (let i = 0; i < 20; i++) add('s' + i, i, true);
  add('new1', 100, false);
  add('new2', 101, false);
  for (let i = 0; i < 6; i++) cards['j' + i] = { id: 'j' + i, track: 'js', order: i, title: 'j' + i };
  cards.w1 = { id: 'w1', track: 'js', kind: 'jswrite', codeOnly: true, order: 50, title: 'debounce' };
  return { cards, problems };
}
const ev = (fields, day = T, ts = Date.parse(day + 'T10:00:00Z')) => makeEvent('t', day, fields, ts);

test('sm2: first Good = 1 day, then 3, then grows by ease', () => {
  let s = newCardState();
  s = review(s, 3, '2026-01-01', 'x');
  assert.equal(s.interval, 1);
  s = review(s, 3, '2026-01-02', 'x');
  assert.equal(s.interval, 3);
  s = review(s, 3, '2026-01-05', 'x');
  assert.ok(s.interval >= 6 && s.interval <= 9, 'interval ' + s.interval);
});

test('sm2: Again resets and lowers ease with a floor', () => {
  let s = newCardState();
  for (let i = 0; i < 20; i++) s = review(s, 1, addDays('2026-01-01', i), 'x');
  assert.equal(s.interval, 1);
  assert.equal(s.ease, CONSTANTS.minEase);
  assert.equal(s.reps, 0);
});

test('sm2: early review grows less than on-time review', () => {
  let a = review(review(newCardState(), 3, '2026-01-01', 'x'), 3, '2026-01-02', 'x'); // interval 3, last 01-02
  const early = review(a, 3, '2026-01-03', 'x'); // 1 day elapsed of 3
  const onTime = review(a, 3, '2026-01-05', 'x'); // 3 days elapsed
  assert.ok(early.interval < onTime.interval);
});

test('sm2: interval is capped', () => {
  let s = newCardState();
  let day = '2026-01-01';
  for (let i = 0; i < 40; i++) { s = review(s, 4, day, 'x'); day = s.due; }
  assert.ok(s.interval <= CONSTANTS.maxInterval);
});

test('sm2: suggested rating from ticks', () => {
  assert.equal(suggestRating(0, 4), 1);
  assert.equal(suggestRating(2, 4), 2);
  assert.equal(suggestRating(3, 4), 3);
  assert.equal(suggestRating(4, 4), 3);
});

test('merge: idempotent and commutative', () => {
  const a = [ev({ t: 'skip', key: 'a' }), ev({ t: 'skip', key: 'b' }, T, 5)];
  const b = [ev({ t: 'skip', key: 'c' }, T, 7), a[0]];
  const ab = mergeEvents(a, b);
  const ba = mergeEvents(b, a);
  assert.deepEqual(ab, ba);
  assert.deepEqual(mergeEvents(ab, ab), ab);
  assert.equal(ab.length, 3);
});

test('derive: review events build card state, problem events start schedule', () => {
  const content = fixture();
  const st = derive([
    ev({ t: 'review', card: 'c-s1', rating: 3 }),
    ev({ t: 'problem', problem: 'p-new1', outcome: 'solved' }),
  ], content);
  assert.equal(st.cards['c-s1'].interval, 1);
  assert.equal(st.cards['c-new1'].due, addDays(T, 1));
  assert.equal(st.intros.length, 1, 'only legacy cards count as intros');
});

test('derive: failed problem card and hints queue a re-code task', () => {
  const content = fixture();
  let st = derive([ev({ t: 'review', card: 'c-s1', rating: 1 })], content);
  assert.ok(st.recodePending['p-s1']);
  st = derive([ev({ t: 'review', card: 'c-s1', rating: 1 }), ev({ t: 'task', kind: 'recode', ref: 'p-s1', mins: 15 }, T, Date.parse(T + 'T11:00:00Z'))], content);
  assert.ok(!st.recodePending['p-s1']);
});

test('estimate: defaults on cold start, median once enough samples', () => {
  const content = fixture();
  let st = derive([], content);
  assert.equal(estimate(st, 'problem'), DEFAULT_MINUTES.problem);
  const evs = [];
  for (let i = 0; i < 6; i++) evs.push(ev({ t: 'problem', problem: 'p-new' + (i % 2 + 1), outcome: 'solved', mins: 20 }, addDays(T, -i), 1000 + i));
  st = derive(evs, content);
  assert.equal(estimate(st, 'problem'), 20);
});

test('planner: cards mode never offers coding tasks; coding mode offers a problem when time allows', () => {
  const content = fixture();
  const st = derive([ev({ t: 'review', card: 'c-s1', rating: 3 }, addDays(T, -1))], content);
  const cards = planSession({ st, content, minutes: 30, mode: 'cards', today: T });
  assert.ok(cards.tasks.every((t) => t.kind === 'card'));
  const coding = planSession({ st, content, minutes: 30, mode: 'coding', today: T });
  assert.ok(coding.tasks.some((t) => t.kind === 'problem'));
  const short = planSession({ st, content, minutes: 10, mode: 'coding', today: T });
  assert.ok(short.tasks.every((t) => t.kind !== 'problem'), 'no 30 min problem in a 10 min box');
});

test('planner: total estimated time fits the box', () => {
  const content = fixture();
  const st = derive([], content);
  for (const m of [10, 20, 30]) {
    const p = planSession({ st, content, minutes: m, mode: 'coding', today: T });
    assert.ok(p.tasks.reduce((s, t) => s + t.est, 0) <= m);
  }
});

test('planner: intro budget limits how many legacy cards appear per week', () => {
  const content = fixture();
  const st = derive([ev({ t: 'review', card: 'c-s0', rating: 3 }, addDays(T, -20))], content);
  const p = planSession({ st, content, minutes: 30, mode: 'cards', today: T });
  const intros = p.tasks.filter((t) => t.intro).length;
  assert.ok(intros <= st.settings.introPerWeek);
});

test('comeback: gap >= 7 days caps session at 10 min, cards only, easiest first, no coding', () => {
  const content = fixture();
  const old = addDays(T, -30);
  const events = [
    ev({ t: 'review', card: 'c-s1', rating: 4 }, old),
    ev({ t: 'review', card: 'c-s2', rating: 1 }, old),
    ev({ t: 'review', card: 'c-s3', rating: 3 }, old),
  ];
  const st = derive(events, content);
  assert.ok(isComeback(st, T));
  const p = planSession({ st, content, minutes: 30, mode: 'coding', today: T });
  assert.ok(p.comeback);
  assert.ok(p.tasks.every((t) => t.kind === 'card'));
  assert.ok(p.tasks.reduce((s, t) => s + t.est, 0) <= 10);
  const dueTasks = p.tasks.filter((t) => ['c-s1', 'c-s2', 'c-s3'].includes(t.card));
  assert.equal(dueTasks[0].card, 'c-s1', 'highest ease first');
});

test('comeback: smaller weekly intro budget after a gap', () => {
  const content = fixture();
  const old = addDays(T, -30);
  const st = derive([ev({ t: 'review', card: 'c-s1', rating: 3 }, old), ev({ t: 'session', minutes: 10, mode: 'cards', comeback: true }, T)], content);
  const p = planSession({ st, content, minutes: 30, mode: 'cards', today: T });
  assert.ok(p.tasks.filter((t) => t.intro).length <= st.settings.comebackIntroPerWeek);
});

test('planner: skipped tasks are deprioritised when alternatives exist', () => {
  const content = fixture();
  const st0 = derive([], content);
  const first = planSession({ st: st0, content, minutes: 10, mode: 'cards', today: T }).tasks[0];
  const st = derive([ev({ t: 'skip', key: first.key })], content);
  const again = planSession({ st, content, minutes: 10, mode: 'cards', today: T }).tasks[0];
  assert.notEqual(again.key, first.key);
});

test('planner: waiting coding tasks are counted', () => {
  const content = fixture();
  const st = derive([], content);
  assert.equal(waitingCodingTasks(st, content), 3); // 2 new problems + 1 jswrite
});

test('weekStart is Monday and timezone independent', () => {
  assert.equal(weekStart('2026-12-10'), '2026-12-07'); // Thursday -> Monday
  assert.equal(weekStart('2026-12-07'), '2026-12-07');
  assert.equal(weekStart('2026-12-13'), '2026-12-07'); // Sunday
});

test('dates: daysBetween across DST-like boundaries is exact', () => {
  assert.equal(daysBetween('2026-03-07', '2026-03-09'), 2);
  assert.equal(daysBetween('2026-10-31', '2026-11-02'), 2);
});

test('progress: finish date is null without data, readiness lists items', () => {
  const content = fixture();
  const st = derive([], content);
  assert.equal(estimatedFinish(st, content, T), null);
  const r = readiness(st, content, [], T);
  assert.equal(r.ready, false);
  assert.equal(r.items.length, 4);
});

test('ics: stable UID, bounded count, floating time', () => {
  const ics = buildIcs({ weekdays: [1, 3, 5], hour: 20, weeks: 4, sequence: 2, now: new Date('2026-12-10T10:00:00') });
  assert.match(ics, /UID:prep-app-study-slot@/);
  assert.match(ics, /SEQUENCE:2/);
  assert.match(ics, /COUNT=12/);
  assert.match(ics, /BYDAY=MO,WE,FR/);
  assert.ok(!/TZID/.test(ics));
  assert.match(ics, /\r\n/);
});
