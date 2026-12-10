import { h, mount } from './ui.js';
import { localDay, addDays, daysBetween } from './dates.js';
import { derive, gapDays } from './state.js';
import { planSession, isComeback, waitingCodingTasks, weekStart } from './planner.js';
import { readiness, estimatedFinish, weekSummary, solvedSet, usualWindow, PRIORITY_TOPICS } from './progress.js';
import { suggestRating } from './sm2.js';
import { makeEvent, mergeEvents } from './events.js';
import * as store from './store.js';
import { sync, testConnection } from './sync.js';
import { buildIcs } from './ics.js';

const root = document.getElementById('app');
const ctx = { content: null, events: [], st: null, dev: null, minutes: 20, mode: 'cards', syncMsg: '' };

// ---------- data ----------
async function loadContent() {
  const get = (u) => fetch(u).then((r) => { if (!r.ok) throw new Error('Could not load ' + u); return r.json(); });
  const [pr, dsa, js] = await Promise.all([get('content/problems.json'), get('content/dsa-cards.json'), get('content/js-pack1.json')]);
  const cards = {};
  for (const c of dsa.cards) cards[c.id] = c;
  for (const c of js.cards) cards[c.id] = c;
  return { cards, problems: pr.problems, patterns: dsa.patterns, topicOrder: pr.topicOrder };
}
const today = () => localDay();
function recompute() { ctx.st = derive(ctx.events, ctx.content); }
async function addEvent(fields) {
  const ev = makeEvent(ctx.dev, today(), fields);
  ctx.events.push(ev);
  await store.putEvents([ev]);
  recompute();
  return ev;
}
async function syncConfig() { return store.getKv('sync'); }
async function runSync(silent = false) {
  const cfg = await syncConfig();
  if (!cfg || !cfg.token) return null;
  try {
    const r = await sync(cfg, ctx.events);
    const merged = mergeEvents(ctx.events, r.events);
    await store.putEvents(merged);
    ctx.events = merged;
    recompute();
    await store.setKv('lastSync', Date.now());
    ctx.syncMsg = `Synced just now (sent ${r.pushed}, received ${r.pulled}).`;
    return r;
  } catch (e) {
    ctx.syncMsg = 'Sync problem: ' + e.message;
    if (!silent) throw e;
    return null;
  }
}
const mins1 = (start, lo, hi) => Math.round(Math.min(hi, Math.max(lo, (Date.now() - start) / 60000)) * 10) / 10;

// ---------- shared bits ----------
function banner(text, action) {
  const b = document.getElementById('banner');
  b.hidden = !text;
  b.textContent = text || '';
  if (text && action) b.append(h('button', { onclick: action.fn, text: action.label }));
}
function isStandalone() { return window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches; }
function isIos() { return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); }
function bar(value, total) {
  const span = h('span');
  span.style.width = (total ? Math.min(100, Math.round((100 * value) / total)) : 0) + '%';
  return h('div', { class: 'bar' }, span);
}
function share(url, title) {
  if (navigator.share) return navigator.share({ url, title }).catch(() => {});
  return navigator.clipboard.writeText(url).then(() => banner('Link copied', { label: 'OK', fn: () => banner('') }));
}
const TRACK_LABEL = { dsa: 'DSA problems', revision: 'Revision', js: 'JavaScript' };

// ---------- Home ----------
function home() {
  recompute();
  const st = ctx.st;
  const t = today();
  const comeback = isComeback(st, t);
  const due = Object.entries(st.cards).filter(([, c]) => c.due && c.due <= t).length;
  const waiting = waitingCodingTasks(st, ctx.content);

  const minutesRow = h('div', { class: 'row' }, [10, 20, 30].map((m) => h('button', { class: 'chip', 'aria-pressed': String(ctx.minutes === m), onclick: () => { ctx.minutes = m; home(); }, text: m + ' min' })));
  const modeRow = h('div', { class: 'row' }, [['cards', 'Cards'], ['coding', 'Coding (laptop screen)']].map(([m, label]) => h('button', { class: 'chip', 'aria-pressed': String(ctx.mode === m), onclick: () => { ctx.mode = m; store.setKv('mode', m); home(); }, text: label })));

  const nodes = [
    h('h1', { text: 'Prep' }),
    comeback ? h('div', { class: 'card' }, h('p', { text: 'Welcome back. Today is a short, easy session: a few cards you already know.' })) : null,
    h('div', { class: 'card' }, [
      h('p', { class: 'muted small', text: 'How long do you have?' }), minutesRow,
      h('p', { class: 'muted small', text: 'What can you do right now?' }), modeRow,
      h('div', { class: 'sep' }),
      h('button', { class: 'primary big', onclick: startSession, text: 'Start session' }),
    ]),
    h('p', { class: 'muted small', text: `${due} card${due === 1 ? '' : 's'} due today.` + (ctx.mode === 'cards' && waiting > 0 ? ` ${waiting} coding task${waiting === 1 ? '' : 's'} waiting for a coding session.` : '') }),
    isIos() && !isStandalone() ? h('div', { class: 'card' }, h('p', { class: 'small', text: 'Tip: tap Share, then Add to Home Screen. Installed apps keep their data safely on iPhone and iPad.' })) : null,
    h('div', { class: 'row' }, [h('button', { onclick: details, text: 'Details' })]),
    ctx.syncMsg ? h('p', { class: 'muted small', text: ctx.syncMsg }) : null,
  ];
  mount(root, nodes);
}

// ---------- Session ----------
async function startSession() {
  const st0 = ctx.st;
  const comeback = isComeback(st0, today());
  await addEvent({ t: 'session', minutes: ctx.minutes, mode: ctx.mode, comeback });
  const plan = planSession({ st: ctx.st, content: ctx.content, minutes: ctx.minutes, mode: ctx.mode, today: today() });
  runPlan(plan, { done: 0, mins: 0, comeback: plan.comeback });
}
async function keepGoing(summary) {
  const plan = planSession({ st: ctx.st, content: ctx.content, minutes: 15, mode: ctx.mode, today: today() });
  runPlan(plan, summary);
}
function runPlan(plan, summary) {
  let i = 0;
  const next = (info) => {
    if (info) { summary.done += 1; summary.mins += info.mins || 0; }
    i += 1;
    show();
  };
  const skip = async (task) => { await addEvent({ t: 'skip', key: task.key }); next(); };
  const show = () => {
    if (i >= plan.tasks.length) return finish(plan, summary);
    const task = plan.tasks[i];
    const progress = h('p', { class: 'muted small', text: `Task ${i + 1} of ${plan.tasks.length} · about ${task.est} min` });
    const body = task.kind === 'card' ? cardView(task, next, skip) : task.kind === 'problem' ? problemView(task, next, skip) : task.kind === 'recode' ? recodeView(task, next, skip) : writeView(task, next, skip);
    mount(root, h('div', { class: 'row spread' }, [progress, h('button', { class: 'link', onclick: () => finish(plan, summary, true), text: 'End session' })]), body);
  };
  show();
}
async function finish(plan, summary, early) {
  runSync(true);
  const empty = plan.tasks.length === 0;
  mount(root,
    h('h1', { text: empty ? 'Nothing to do right now' : early ? 'Session ended' : 'Done for today' }),
    h('div', { class: 'card' }, [
      h('p', { text: empty ? (ctx.mode === 'cards' ? 'No cards are due and nothing new is available in cards mode. Try a coding session when you are at a laptop.' : 'You are all caught up.') : `${summary.done} task${summary.done === 1 ? '' : 's'} finished, about ${Math.round(summary.mins)} min.` }),
      plan.comeback ? h('p', { class: 'muted', text: 'Good to see you back. The next sessions will bring more cards in gradually.' }) : null,
      h('div', { class: 'row' }, [
        !plan.comeback ? h('button', { class: 'primary', onclick: () => keepGoing(summary), text: 'Keep going (+15 min)' }) : null,
        h('button', { onclick: home, text: 'Home' }),
      ]),
    ]));
}

function tagsFor(info) {
  return h('div', {}, [info.topic || info.group ? h('span', { class: 'tag', text: info.topic || info.group }) : null, info.difficulty ? h('span', { class: 'tag', text: info.difficulty }) : null]);
}

function cardView(task, next, skip) {
  const info = ctx.content.cards[task.card];
  const start = Date.now();
  const wrap = h('div', { class: 'card' });
  const typed = h('textarea', { placeholder: 'Optional: type your answer. It is not graded.' });
  const front = [
    tagsFor(info),
    h('h2', { text: info.title }),
    info.track === 'dsa'
      ? [h('p', { class: 'prompt', text: '1. What is the brute force, and why does it fail?' }), h('p', { class: 'prompt', text: '2. Which pattern, and what is the key step?' })]
      : h('p', { class: 'prompt', text: info.prompt }),
    h('details', {}, [h('summary', { text: 'Type my answer' }), typed]),
    h('div', { class: 'row' }, [h('button', { class: 'primary', onclick: reveal, text: 'Reveal' }), h('button', { class: 'link', onclick: () => skip(task), text: 'Skip' })]),
  ];
  wrap.append(...front.flat());
  function reveal() {
    const ticks = new Set();
    const total = info.points.length;
    const ratingRow = h('div', { class: 'rate' });
    const labels = [[1, 'Again'], [2, 'Hard'], [3, 'Good'], [4, 'Easy']];
    const buttons = labels.map(([r, l]) => h('button', { disabled: true, onclick: () => rate(r), text: l }));
    ratingRow.append(...buttons);
    const hint = h('p', { class: 'muted small' });
    let unlocked = false;
    const refresh = () => {
      const s = suggestRating(ticks.size, total);
      buttons.forEach((b, idx) => b.classList.toggle('suggested', unlocked && idx + 1 === s));
      hint.textContent = unlocked ? `Suggested: ${labels[s - 1][1]} (${ticks.size} of ${total} points)` : 'Check what you covered. Buttons unlock in a few seconds.';
    };
    let sec = 5;
    const timer = setInterval(() => {
      sec -= 1;
      if (sec <= 0) { clearInterval(timer); unlocked = true; buttons.forEach((b) => { b.disabled = false; }); }
      refresh();
    }, 1000);
    async function rate(r) {
      clearInterval(timer);
      await addEvent({ t: 'review', card: info.id, rating: r, ticks: ticks.size, total, mins: mins1(start, 0.3, 10) });
      next({ mins: mins1(start, 0.3, 10) });
    }
    const points = h('div', { class: 'points' }, info.points.map((p, idx) => h('label', {}, [h('input', { type: 'checkbox', onchange: (e) => { if (e.target.checked) ticks.add(idx); else ticks.delete(idx); refresh(); } }), h('span', { text: p })])));
    const answer = [];
    if (info.track === 'dsa') {
      answer.push(h('h3', { text: 'Brute force' }), h('p', { text: info.brute }), h('h3', { text: 'Key step' }), h('p', { text: info.key }), h('h3', { text: 'Complexity' }), h('p', { text: info.complexity }));
    } else if (info.kind === 'jswrite') {
      answer.push(h('h3', { text: 'Reference solution' }), h('pre', { text: info.answer }));
    } else {
      answer.push(h('h3', { text: 'Answer' }), h('p', { text: info.answer }));
    }
    const notesBtn = h('button', { class: 'link', text: 'Show full notes' });
    const notesBox = h('pre', { class: 'notes', hidden: true });
    const pat = info.track === 'dsa' ? ctx.content.patterns[info.topic] : null;
    if (pat) notesBox.textContent = pat.text;
    notesBtn.addEventListener('click', () => { notesBox.hidden = !notesBox.hidden; notesBtn.textContent = notesBox.hidden ? 'Show full notes' : 'Hide notes'; });
    const noteArea = h('textarea', { placeholder: 'My note for this card' });
    noteArea.value = ctx.st.notes[info.id] || '';
    const extras = h('details', {}, [h('summary', { text: 'My note / report a problem' }), noteArea, h('div', { class: 'row' }, [
      h('button', { onclick: async () => { await addEvent({ t: 'note', card: info.id, text: noteArea.value }); banner('Note saved', { label: 'OK', fn: () => banner('') }); }, text: 'Save note' }),
      h('button', { onclick: async () => { await addEvent({ t: 'flag', card: info.id, text: 'wrong' }); banner('Flagged as wrong', { label: 'OK', fn: () => banner('') }); }, text: 'Report wrong' }),
    ])]);
    const typedShown = typed.value.trim() ? [h('h3', { text: 'Your answer' }), h('p', { text: typed.value })] : [];
    mount(root, h('div', { class: 'card' }, [
      tagsFor(info), h('h2', { text: info.title }),
      ...typedShown, ...answer,
      h('h3', { text: 'What did you cover?' }), points, hint,
      info.track === 'dsa' && info.url ? h('p', {}, h('a', { href: info.url, target: '_blank', rel: 'noopener', text: 'Open problem on NeetCode' })) : null,
      pat ? [notesBtn, notesBox] : null, ratingRow, h('div', { class: 'sep' }), extras,
    ]));
    refresh();
  }
  return wrap;
}

function problemLink(problem) {
  return h('div', { class: 'row' }, [
    h('a', { class: 'btn primary', href: problem.url, target: '_blank', rel: 'noopener', text: 'Open on NeetCode' }),
    h('button', { onclick: () => share(problem.url, problem.title), text: 'Share link to laptop' }),
  ]);
}
function problemView(task, next, skip) {
  const p = ctx.content.problems.find((x) => x.id === task.problem);
  const start = Date.now();
  const outcome = async (o) => {
    const m = mins1(start, 5, 120);
    await addEvent({ t: 'problem', problem: p.id, outcome: o, mins: m });
    next({ mins: m });
  };
  return h('div', { class: 'card' }, [
    tagsFor(p), h('h2', { text: p.title }),
    h('p', { text: 'Solve it on NeetCode (on your laptop), then come back here and record how it went.' }),
    problemLink(p),
    h('div', { class: 'sep' }),
    h('p', { class: 'muted small', text: 'How did it go?' }),
    h('div', { class: 'row' }, [h('button', { class: 'primary', onclick: () => outcome('solved'), text: 'Solved' }), h('button', { onclick: () => outcome('hints'), text: 'Needed hints' }), h('button', { onclick: () => outcome('gaveup'), text: 'Gave up' })]),
    h('button', { class: 'link', onclick: () => skip(task), text: 'Skip for now' }),
  ]);
}
function recodeView(task, next, skip) {
  const p = ctx.content.problems.find((x) => x.id === task.problem);
  const start = Date.now();
  const done = async (clean) => {
    const m = mins1(start, 5, 60);
    await addEvent({ t: 'task', kind: 'recode', ref: p.id, mins: m });
    if (!clean && ctx.content.cards['c-' + p.slug]) await addEvent({ t: 'review', card: 'c-' + p.slug, rating: 1, ticks: 0, total: 0, mins: 0.5 });
    next({ mins: m });
  };
  return h('div', { class: 'card' }, [
    tagsFor(p), h('h2', { text: 'Re-code: ' + p.title }),
    h('p', { text: 'Write it from scratch with no peeking. Aim for 15 to 20 minutes. This tests whether remembering the approach turns into code.' }),
    problemLink(p),
    h('div', { class: 'sep' }),
    h('div', { class: 'row' }, [h('button', { class: 'primary', onclick: () => done(true), text: 'Done, clean' }), h('button', { onclick: () => done(false), text: 'Still shaky' })]),
    h('button', { class: 'link', onclick: () => skip(task), text: 'Skip for now' }),
  ]);
}
function writeView(task, next, skip) {
  const info = ctx.content.cards[task.card];
  const start = Date.now();
  const wrap = h('div', { class: 'card' });
  const finishTask = async () => { const m = mins1(start, 3, 60); await addEvent({ t: 'task', kind: 'jswrite', ref: info.id, mins: m }); next({ mins: m }); };
  wrap.append(tagsFor(info), h('h2', { text: info.title }), h('p', { class: 'prompt', text: info.prompt }),
    h('p', { class: 'muted small', text: 'Write it in an editor or on paper first, then reveal the reference.' }),
    h('div', { class: 'row' }, [h('button', { class: 'primary', onclick: reveal, text: 'Reveal reference' }), h('button', { class: 'link', onclick: () => skip(task), text: 'Skip' })]));
  function reveal() {
    mount(root, h('div', { class: 'card' }, [tagsFor(info), h('h2', { text: info.title }), h('pre', { text: info.answer }), h('h3', { text: 'Did yours have these?' }),
      h('div', { class: 'points' }, info.points.map((p) => h('label', {}, [h('input', { type: 'checkbox' }), h('span', { text: p })]))),
      h('div', { class: 'row' }, [h('button', { class: 'primary', onclick: finishTask, text: 'Done' }), h('button', { onclick: () => skip(task), text: 'Try again later' })])]));
  }
  return wrap;
}

// ---------- Details ----------
function details() {
  recompute();
  const st = ctx.st;
  const t = today();
  const week = weekSummary(st, t);
  const lighter = !!st.lighter[weekStart(t)];
  const solved = solvedSet(st, ctx.content);
  const events = ctx.events;
  const rd = readiness(st, ctx.content, events, t);
  const fin = estimatedFinish(st, ctx.content, t);
  const topics = ctx.content.topicOrder.map((tp) => {
    const list = ctx.content.problems.filter((p) => p.topic === tp);
    const done = list.filter((p) => solved.has(p.id)).length;
    const hasPack = list.some((p) => ctx.content.cards['c-' + p.slug]);
    return { tp, total: list.length, done, hasPack };
  });
  const manual = st.settings.manual || {};
  const setManual = async (k, d) => { const cur = { ...(st.settings.manual || {}) }; cur[k] = Math.max(0, Number(cur[k] || 0) + d); await addEvent({ t: 'setting', key: 'manual', value: cur }); details(); };

  mount(root,
    h('div', { class: 'row spread' }, [h('h1', { text: 'Details' }), h('button', { onclick: home, text: 'Back' })]),
    h('div', { class: 'card' }, [h('h2', { text: 'This week (last 7 days)' }),
      ...['dsa', 'revision', 'js'].map((k) => h('div', { class: 'progress-row' }, [h('div', { class: 'row spread' }, [h('span', { text: TRACK_LABEL[k] }), h('span', { class: 'muted small', text: `${Math.round(week[k])} of ${st.settings.weeklyTargets[k] * (lighter ? 0.5 : 1)} min` })]), bar(week[k], st.settings.weeklyTargets[k] * (lighter ? 0.5 : 1))])),
      h('p', { class: 'muted small', text: 'Targets are floors. Doing more is always fine.' }),
      h('button', { disabled: lighter, onclick: async () => { await addEvent({ t: 'lighter', week: weekStart(t) }); details(); }, text: lighter ? 'Lighter week is on' : 'Take a lighter week' }),
    ]),
    h('div', { class: 'card' }, [h('h2', { text: 'Ready to apply?' }),
      ...rd.items.map((i) => h('p', { class: i.ok ? 'ok' : '', text: (i.ok ? 'Done: ' : 'To do: ') + i.label })),
      h('div', { class: 'row' }, [
        h('button', { onclick: () => setManual('systemDesign', 1), text: 'System design +1' }), h('button', { onclick: () => setManual('systemDesign', -1), text: '-1' }),
        h('button', { onclick: () => setManual('mocks', 1), text: 'Mock +1' }), h('button', { onclick: () => setManual('mocks', -1), text: '-1' }),
      ]),
      h('p', { class: 'muted small', text: fin ? `At your recent pace, priority DSA topics finish around ${fin}.` : 'Not enough activity yet to estimate a finish date.' }),
      rd.ready ? h('p', { class: 'ok', text: 'You meet the criteria. This is a guide, not a gate.' }) : null,
    ]),
    h('div', { class: 'card' }, [h('h2', { text: 'Topics' }),
      ...topics.map((x) => h('div', { class: 'progress-row' }, [h('div', { class: 'row spread' }, [h('span', { text: x.tp + (PRIORITY_TOPICS.includes(x.tp) ? ' *' : '') }), h('span', { class: 'muted small', text: `${x.done}/${x.total}${x.hasPack ? '' : ' · cards coming'}` })]), bar(x.done, x.total)])),
      h('p', { class: 'muted small', text: '* priority topics for the ready check' }),
    ]),
    calendarCard(),
    syncCard(),
    h('div', { class: 'card' }, [h('h2', { text: 'Backup' }),
      h('div', { class: 'row' }, [h('button', { onclick: exportData, text: 'Export data' }), importButton()]),
      h('p', { class: 'muted small', text: `${ctx.events.length} events stored on this device. Import merges, it never replaces.` }),
      Object.keys(st.flags).length ? h('p', { class: 'small', text: `Cards you flagged as wrong: ${Object.keys(st.flags).join(', ')}` }) : null,
    ]),
  );
}

function download(name, type, text) {
  const blob = new Blob([text], { type });
  const file = new File([blob], name, { type });
  if (navigator.canShare && navigator.canShare({ files: [file] }) && isIos()) { navigator.share({ files: [file] }).catch(() => {}); return; }
  const a = h('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
}
function exportData() { download(`prep-data-${today()}.json`, 'application/json', JSON.stringify(ctx.events)); }
function importButton() {
  const input = h('input', { type: 'file', accept: 'application/json', hidden: true });
  input.addEventListener('change', async () => {
    try {
      const list = JSON.parse(await input.files[0].text());
      if (!Array.isArray(list) || !list.every((e) => e && typeof e.id === 'string' && typeof e.t === 'string' && typeof e.day === 'string')) throw new Error('Not a valid export file');
      const merged = mergeEvents(ctx.events, list);
      await store.putEvents(merged);
      ctx.events = merged; recompute();
      banner(`Imported. ${merged.length} events now.`, { label: 'OK', fn: () => { banner(''); details(); } });
    } catch (e) { banner('Import failed: ' + e.message, { label: 'OK', fn: () => banner('') }); }
  });
  return h('span', {}, [input, h('button', { onclick: () => input.click(), text: 'Import data' })]);
}

function syncCard() {
  const owner = h('input', { type: 'text', value: 'AkhileshShahare', 'aria-label': 'GitHub owner' });
  const repo = h('input', { type: 'text', value: 'prep-data', 'aria-label': 'Data repo name' });
  const token = h('input', { type: 'password', placeholder: 'Fine-grained token (contents read and write, prep-data only)', 'aria-label': 'Token', autocomplete: 'off' });
  const msg = h('p', { class: 'muted small', text: ctx.syncMsg || 'Sync is off. Your data is only on this device.' });
  store.getKv('sync').then((c) => { if (c) { owner.value = c.owner; repo.value = c.repo; msg.textContent = (ctx.syncMsg || 'Sync is on.') ; } });
  const save = async () => {
    const cfg = { owner: owner.value.trim(), repo: repo.value.trim(), token: token.value.trim() || ((await syncConfig()) || {}).token };
    if (!cfg.token) { msg.textContent = 'Paste a token first.'; return; }
    try { await testConnection(cfg); await store.setKv('sync', cfg); token.value = ''; msg.textContent = 'Connected. Syncing...'; await runSync(); msg.textContent = ctx.syncMsg; }
    catch (e) { msg.textContent = e.message; }
  };
  return h('div', { class: 'card' }, [h('h2', { text: 'Sync (GitHub)' }),
    h('p', { class: 'small muted', text: 'Private repo only. The token stays on this device.' }), owner, h('div', { class: 'sep' }), repo, h('div', { class: 'sep' }), token,
    h('div', { class: 'row' }, [h('button', { class: 'primary', onclick: save, text: 'Save and sync' }), h('button', { onclick: async () => { try { await runSync(); } catch (e) { /* shown below */ } msg.textContent = ctx.syncMsg || 'Set up sync first.'; }, text: 'Sync now' })]), msg]);
}

function calendarCard() {
  const win = usualWindow(ctx.st);
  const days = win ? win.days : [1, 3, 5];
  const hour = h('input', { type: 'number', min: '0', max: '23', value: String(win ? win.hour : 20), 'aria-label': 'Hour (0-23)' });
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const boxes = names.map((n, i) => ({ n, i, el: h('input', { type: 'checkbox', checked: days.includes(i) }) }));
  const make = async () => {
    const chosen = boxes.filter((b) => b.el.checked).map((b) => b.i);
    if (!chosen.length) return;
    const seq = ((await store.getKv('icsSeq')) || 0) + 1;
    await store.setKv('icsSeq', seq);
    download('prep-study-slot.ics', 'text/calendar', buildIcs({ weekdays: chosen, hour: Math.min(23, Math.max(0, Number(hour.value) || 20)), url: location.href.split('#')[0], sequence: seq }));
  };
  return h('div', { class: 'card' }, [h('h2', { text: 'Calendar slot (optional)' }),
    win ? h('p', { class: 'small', text: `You mostly study in the ${win.part}, around ${win.hour}:00. Suggested slot pre-filled.` }) : h('p', { class: 'small muted', text: 'After about 6 sessions I will suggest a time from when you actually study. You can also pick one now.' }),
    h('div', { class: 'row' }, boxes.map((b) => h('label', { class: 'row' }, [b.el, b.n]))),
    h('div', { class: 'row' }, [h('label', {}, 'Hour (24h) '), hour]),
    h('button', { onclick: make, text: 'Download 4-week calendar file' }),
    h('p', { class: 'muted small', text: 'One recurring event that ends by itself after 4 weeks. Import it into a separate "Prep" calendar so you can delete it in one step.' })]);
}

// ---------- init ----------
async function registerSw() {
  if (!('serviceWorker' in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.register('sw.js');
    const prompt = () => banner('A new version is ready.', { label: 'Update', fn: () => { reg.waiting && reg.waiting.postMessage('SKIP_WAITING'); } });
    if (reg.waiting && navigator.serviceWorker.controller) prompt();
    reg.addEventListener('updatefound', () => { const w = reg.installing; if (w) w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) prompt(); }); });
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (!reloaded) { reloaded = true; location.reload(); } });
  } catch { /* offline support is optional */ }
}

async function init() {
  try {
    ctx.dev = await store.getDeviceId();
    ctx.content = await loadContent();
    ctx.events = await store.allEvents();
    const savedMode = await store.getKv('mode');
    ctx.mode = savedMode || (window.matchMedia('(pointer: coarse)').matches ? 'cards' : 'coding');
    store.requestPersistence();
    recompute();
    home();
    registerSw();
    const last = await store.getKv('lastSync');
    const cfg = await syncConfig();
    if (cfg && cfg.token) {
      await runSync(true);
      home();
      if (last && daysBetween(localDay(last), today()) > 3) banner('Not synced for a few days. Open Details to check sync.');
    }
  } catch (e) {
    mount(root, h('h1', { text: 'Something went wrong' }), h('p', { text: String(e.message || e) }), h('button', { onclick: () => location.reload(), text: 'Reload' }));
  }
}
init();
