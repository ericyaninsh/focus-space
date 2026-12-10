import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apply, clock, daily, initial, minute, reconcile, remainingAt } from '../src/timer.ts';

const noon = new Date(2026, 11, 8, 12).getTime();
const start = (time = noon) => apply(initial(), { type: 'primary' }, time);

test('defaults, duration display, and countdown based on absolute time', () => {
  const data = initial();
  assert.equal(data.language, 'en');
  assert.equal(clock(data.timer.remaining), '50:00');
  assert.equal(data.settings.break, 10);
  assert.equal(clock(remainingAt(start().timer, noon + 17 * minute + 20_000)), '32:40');
  assert.equal(clock(179 * minute), '179:00');
});

test('pause preserves remaining time and resume uses a fresh deadline', () => {
  const paused = apply(start(), { type: 'primary' }, noon + 75_250);
  assert.equal(remainingAt(paused.timer, noon + 500_000), 50 * minute - 75_250);
  const resumed = apply(paused, { type: 'primary' }, noon + 500_000);
  assert.equal(remainingAt(resumed.timer, noon + 501_000), 50 * minute - 76_250);
});

test('focus completion starts a break and break completion returns to manual focus', () => {
  const readyBreak = reconcile(start(), noon + 50 * minute);
  assert.equal(readyBreak.ended.length, 1);
  assert.equal(readyBreak.data.timer.mode, 'break');
  assert.equal(readyBreak.data.timer.status, 'running');
  assert.equal(readyBreak.data.timer.deadline, noon + 60 * minute);
  assert.deepEqual(daily(readyBreak.data, noon + 50 * minute), { minutes: 50, count: 1 });
  assert.equal(reconcile(readyBreak.data, noon + 60 * minute).data.timer.status, 'completed');
  const settled = reconcile(readyBreak.data, noon + 60 * minute + 2_000).data;
  assert.equal(settled.timer.mode, 'focus');
  assert.equal(settled.timer.status, 'ready');
  assert.equal(settled.history.length, 1);
});

test('manual break settings preserve the focus-completed screen', () => {
  let data = start();
  data = apply(data, { type: 'settings', settings: { ...data.settings, autoBreak: false } }, noon + 1_000);
  data = reconcile(data, noon + 50 * minute).data;
  assert.equal(data.timer.status, 'completed');
  assert.equal(data.timer.mode, 'focus');
  assert.equal(apply(data, { type: 'primary' }, noon + 55 * minute).timer.mode, 'break');
});

test('auto-start focus works after a supervised break', () => {
  let data = start();
  data = apply(data, { type: 'settings', settings: { ...data.settings, autoFocus: true } }, noon + 1000);
  data = reconcile(data, noon + 50 * minute).data;
  data = reconcile(data, noon + 60 * minute).data;
  assert.equal(data.timer.mode, 'focus');
  assert.equal(data.timer.status, 'running');
});

test('hours away reconcile elapsed phases without generating unattended sessions', () => {
  let data = start();
  data = apply(data, { type: 'settings', settings: { ...data.settings, autoFocus: true } }, noon + 1000);
  const settled = reconcile(data, noon + 4 * 60 * minute).data;
  assert.equal(settled.timer.status, 'ready');
  assert.equal(settled.history.length, 1);
  assert.equal(reconcile(settled, noon + 4 * 60 * minute + 1_000).ended.length, 0);
});

test('early end records active time, preserves the task and excludes pauses', () => {
  let data = apply(start(), { type: 'task', value: 'Read' }, noon);
  data = apply(data, { type: 'primary' }, noon + 2 * minute);
  data = apply(data, { type: 'primary' }, noon + 9 * minute);
  data = apply(data, { type: 'end', id: data.timer.id }, noon + 10 * minute);
  assert.deepEqual(daily(data, noon + 10 * minute), { minutes: 3, count: 0 });
  assert.equal(data.history[0].task, 'Read');
  assert.equal(data.history[0].completed, false);
});

test('midnight divides active time and attributes the count to the completion date', () => {
  const midnight = new Date(2026, 11, 9).getTime();
  const data = reconcile(start(midnight - 20 * minute), midnight + 31 * minute).data;
  assert.deepEqual(daily(data, midnight - 1), { minutes: 20, count: 0 });
  assert.deepEqual(daily(data, midnight + 31 * minute), { minutes: 30, count: 1 });
});

test('settings apply to the next session and resetting discards unfinished time', () => {
  let data = start();
  data = apply(data, { type: 'settings', settings: { ...data.settings, focus: 1, break: 2 } }, noon + 2 * minute);
  assert.equal(data.timer.total, 50 * minute);
  data = apply(data, { type: 'reset', id: data.timer.id }, noon + 2 * minute);
  assert.equal(data.timer.total, minute);
  assert.equal(data.history.length, 0);
});

test('a stale confirmation cannot modify an automatically advanced timer', () => {
  const data = start();
  const next = reconcile(data, noon + 50 * minute).data;
  assert.equal(apply(next, { type: 'reset', id: data.timer.id }, noon + 50 * minute), next);
});

test('switching focus modes discards the current interval and skip readies focus', () => {
  let data = start();
  data = apply(data, { type: 'mode', mode: 'break', id: data.timer.id }, noon + minute);
  assert.equal(data.timer.status, 'ready');
  assert.equal(data.timer.mode, 'break');
  assert.equal(data.history.length, 0);
  data = apply(data, { type: 'skip', id: data.timer.id }, noon + minute);
  assert.equal(data.timer.mode, 'focus');
  assert.equal(data.timer.status, 'ready');
});

test('repeated Start actions from different tabs cannot pause the new timer', () => {
  const ready = initial();
  const action = { type: 'primary', expected: { id: ready.timer.id, status: ready.timer.status } } as const;
  const running = apply(ready, action, noon);
  assert.equal(apply(running, action, noon + 50), running);
});

test('the task limit preserves a whole Unicode grapheme at the boundary', () => {
  const prefix = '界'.repeat(159);
  const data = apply(initial(), { type: 'task', value: prefix + '📚' }, 0);
  assert.equal(data.task, prefix);
  const mixed = 'Example 首頁 UX 优化、阅读 📚';
  assert.equal(apply(data, { type: 'task', value: mixed }, 0).task, mixed);
});
