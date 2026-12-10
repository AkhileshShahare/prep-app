import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => JSON.parse(fs.readFileSync(new URL('../content/' + p, import.meta.url), 'utf8'));
const problems = read('problems.json').problems;
const dsa = read('dsa-cards.json');
const js = read('js-pack1.json');

test('content: all card ids are unique', () => {
  const ids = [...dsa.cards, ...js.cards].map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('content: dsa cards map to real problems and have key points', () => {
  const byId = new Map(problems.map((p) => [p.id, p]));
  for (const c of dsa.cards) {
    assert.ok(byId.has(c.problemId), 'missing problem for ' + c.id);
    assert.ok(c.points.length >= 2 && c.points.length <= 5, c.id + ' points');
    assert.ok(c.brute && c.key && c.complexity, c.id + ' fields');
    assert.ok(dsa.patterns[c.topic], 'pattern text for ' + c.topic);
  }
});

test('content: every previously solved problem has a card, plus the 3 Linked List leftovers', () => {
  const have = new Set(dsa.cards.map((c) => c.problemId));
  for (const p of problems.filter((x) => x.solvedBefore)) assert.ok(have.has(p.id), 'no card for ' + p.title);
  assert.equal(dsa.cards.length, 44);
});

test('content: js cards have prompts, answers, points', () => {
  assert.equal(js.cards.length, 21);
  for (const c of js.cards) { assert.ok(c.prompt && c.answer && c.points.length >= 3, c.id); }
});

test('content: reference solutions for write-from-scratch cards work', async () => {
  const get = (id) => js.cards.find((c) => c.id === id).answer;
  const debounce = new Function(get('jw-debounce') + ';return debounce')();
  let n = 0, last;
  const d = debounce((x) => { n++; last = x; }, 20); d(1); d(2); d(3);
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(n, 1); assert.equal(last, 3);

  const throttle = new Function(get('jw-throttle') + ';return throttle')();
  const calls = []; const t = throttle((x) => calls.push(x), 40); t(1); t(2); t(3);
  await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual(calls, [1, 3]);

  const promiseAll = new Function(get('jw-promise-all') + ';return promiseAll')();
  assert.deepEqual(await promiseAll([1, Promise.resolve(2), new Promise((r) => setTimeout(() => r(3), 5))]), [1, 2, 3]);
  assert.deepEqual(await promiseAll([]), []);
  await assert.rejects(promiseAll([1, Promise.reject(new Error('x'))]));

  const deepClone = new Function(get('jw-deep-clone') + ';return deepClone')();
  const o = { a: [1, { b: 2 }], d: new Date(0), m: new Map([[1, { z: 1 }]]), s: new Set([1]) }; o.self = o;
  const c = deepClone(o);
  assert.ok(c !== o && c.self === c && c.a[1] !== o.a[1] && c.m.get(1) !== o.m.get(1) && c.d.getTime() === 0);

  const bind = new Function(get('jw-bind') + ';return Function.prototype.myBind')();
  function f(a, b) { return [this.x, a, b]; }
  assert.deepEqual(bind.call(f, { x: 1 }, 2)(3), [1, 2, 3]);

  const Emitter = new Function(get('jw-event-emitter') + ';return Emitter')();
  const e = new Emitter(); let k = 0;
  e.once('x', () => k++); e.emit('x'); e.emit('x');
  const off = e.on('y', () => { k += 10; }); e.emit('y'); off(); e.emit('y');
  assert.equal(k, 11);
});
