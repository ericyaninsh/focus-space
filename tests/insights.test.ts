import { test } from 'node:test';
import assert from 'node:assert/strict';
import { backupJson, parseData } from '../src/data-format.ts';
import { csvCell, sessionsCsv } from '../src/csv.ts';
import { calendarDays, dayStart, monday, periodFor, statistics, sessionDuration } from '../src/statistics.ts';
import { apply, focusCategory, initial, reconcile, minute, type Session } from '../src/timer.ts';

const now = +new Date(2026, 11, 8, 12);
const focus = (start: number, end: number, categoryId?: string): Session => ({
  id: String(start), finished: end, spans: [{ start, end }], completed: true, categoryId, task: '设计稿',
});

test('recording preserves the selected category and excludes pause and break time', () => {
  let data = apply(initial(), { type: 'select-category', id: 'reading' }, now);
  data = apply(data, { type: 'task', value: '首页设计' }, now);
  data = apply(data, { type: 'primary' }, now);
  data = apply(data, { type: 'primary' }, now + minute);
  data = apply(data, { type: 'primary' }, now + 4 * minute);
  const end = now + 53 * minute;
  data = reconcile(data, end).data;
  assert.equal(data.history.length, 1);
  const record = data.history[0];
  assert.equal(record.categoryId, 'reading');
  assert.equal(record.task, '首页设计');
  assert.equal(record.plannedMs, 50 * minute);
  assert.equal(record.activeMs, 50 * minute);
  assert.equal(record.pausedMs, 3 * minute);
  assert.equal(data.categoryId, undefined);
  assert.equal(data.timer.mode, 'break');
  assert.equal(reconcile(data, end + 20 * minute).data.history.length, 1);
});

test('cross-month intervals allocate to local calendar dates and complete once on the final date', () => {
  const start = +new Date(2026, 11, 31, 23, 45);
  const end = +new Date(2027, 0, 1, 0, 15);
  const data = [focus(start, end, 'work')];
  const december = statistics(data, periodFor('month', start, end, data), 'month');
  const january = statistics(data, periodFor('month', end, end, data), 'month');
  assert.equal(december.ms, 15 * minute);
  assert.equal(december.count, 0);
  assert.equal(january.ms, 15 * minute);
  assert.equal(january.count, 1);
  assert.equal(january.average, 15 * minute);
  assert.deepEqual(january.categories, [{ id: 'work', ms: 15 * minute }]);
  assert.equal(january.activity[0].ms, 15 * minute);
});

test('weekly and all-time averages include elapsed empty dates only', () => {
  const started = monday(now);
  const end = started + 30 * minute;
  const records = [focus(started, end)];
  for (const range of ['week', 'all'] as const) {
    const period = periodFor(range, now, now, records);
    assert.equal(period.elapsed, 2);
    assert.equal(statistics(records, period, range).average, 15 * minute);
  }
});

test('date ranges follow calendar days across daylight saving and retain both repeated hours', () => {
  const zone = process.env.TZ;
  process.env.TZ = 'America/New_York';
  try {
    const fall = +new Date(2026, 10, 1, 12);
    const spring = +new Date(2026, 2, 8, 12);
    for (const [day, hours] of [[fall, 25], [spring, 23]]) {
      const start = dayStart(day);
      const end = calendarDays(start, 1);
      const data = [focus(start, end)];
      const result = statistics(data, periodFor('day', day, day, data), 'day');
      assert.equal(result.activity.length, hours);
      assert.equal(result.ms, hours * 60 * minute);
    }
  } finally {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  }
});

test('legacy structure keeps history and missing timing fields, and rejects corrupt backups', () => {
  const { categories, insightsVersion, ...legacy } = initial();
  const record = focus(now, now + minute);
  const restored = parseData(JSON.stringify({ ...legacy, history: [record] }), true)!;
  assert.equal(restored.categories.length, categories.length);
  assert.equal(restored.insightsVersion, insightsVersion);
  assert.deepEqual(restored.history, JSON.parse(JSON.stringify([record])));
  assert.equal(restored.history[0].plannedMs, undefined);
  assert.equal(parseData('broken JSON', true), undefined);
  assert.equal(parseData(JSON.stringify({ ...legacy, backupVersion: 2 }), true), undefined);
  assert.equal(parseData(JSON.stringify({ ...legacy, history: [record, record] }), true), undefined);
  assert.equal(parseData(JSON.stringify({ ...legacy, history: [{ ...record, spans: [{ start: now + 1, end: now }] }] }), true), undefined);
  assert.deepEqual(parseData(backupJson(restored), true), restored);
});

test('category archive and edits retain measured duration and update breakdown immediately', () => {
  const record = focus(now, now + minute, 'work');
  let data = { ...initial(), history: [record] };
  data = apply(data, { type: 'save-category', category: { ...data.categories[0], archived: true } }, now);
  assert.deepEqual(statistics(data.history, periodFor('day', now, now, data.history), 'day').categories, [{ id: 'work', ms: minute }]);
  data = apply(data, { type: 'edit-session', id: record.id, task: 'Example 首页', categoryId: 'reading' }, now + 2 * minute);
  assert.equal(sessionDuration(data.history[0]), minute);
  assert.equal(data.history[0].finished, record.finished);
  assert.equal(data.history[0].categoryId, 'reading');
  const next = apply(data, { type: 'delete-session', id: record.id }, now);
  assert.equal(next.history.length, 0);
});

test('UTF-8 CSV quotes content and guards against formula evaluation', () => {
  assert.equal(csvCell('  =1+1'), '"\'  =1+1"');
  assert.equal(csvCell('\tcmd'), '"\'\tcmd"');
  assert.equal(csvCell('中,"文"\n内容'), '"中,""文""\n内容"');
  const csv = sessionsCsv([focus(now, now + minute)], ['日期'], () => '工作', () => '完成');
  assert.ok(csv.startsWith('\uFEFF"日期"'));
  assert.match(csv, /设计稿/);
});

test('annual distribution includes leap day and cumulative days do not double count activity', async () => {
  const { annual, cumulative } = await import('../src/statistics.ts');
  const february = +new Date(2024, 1, 29, 23, 55);
  const march = +new Date(2024, 2, 1, 0, 5);
  const another = +new Date(2024, 2, 1, 13);
  const history = [focus(february, march), focus(another, another + minute)];
  const calendar = annual(history, 2024);
  assert.equal(calendar.length, 366);
  const leap = calendar.find(bucket => bucket.start === +new Date(2024, 1, 29))!;
  assert.equal(leap.ms, 5 * minute);
  assert.equal(leap.count, 0);
  assert.deepEqual(cumulative(history, another + minute), { ms: 11 * minute, count: 2, days: 2 });
});

test('wall-clock hour buckets retain a half-hour daylight saving change', () => {
  const zone = process.env.TZ;
  process.env.TZ = 'Australia/Lord_Howe';
  try {
    const current = +new Date(2026, 9, 4, 12);
    const start = dayStart(current);
    const end = calendarDays(start, 1);
    const data = [focus(start, end)];
    const result = statistics(data, periodFor('day', current, current, data), 'day');
    assert.equal(result.activity.reduce((total, bucket) => total + bucket.ms, 0), 23.5 * 60 * minute);
    assert.ok(result.activity.some(bucket => new Date(bucket.start).getHours() === 2 && new Date(bucket.start).getMinutes() === 30));
  } finally {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  }
});

test('new focus sessions default to Work without reclassifying older history or active timers', () => {
  const data = initial();
  assert.equal(focusCategory(data), 'work');
  const running = apply(data, { type: 'primary' }, now);
  assert.equal(reconcile(running, now + 50 * minute).data.history[0].categoryId, 'work');
  const legacy = parseData(JSON.stringify({ ...running, categoryId: undefined }), true)!;
  assert.equal(reconcile(legacy, now + 50 * minute).data.history[0].categoryId, undefined);
  const uncategorized = apply(data, { type: 'select-category' }, now);
  const restored = parseData(backupJson(uncategorized), true)!;
  const custom = apply(restored, { type: 'primary' }, now);
  assert.equal(focusCategory(restored), undefined);
  const ended = reconcile(custom, now + 50 * minute).data;
  assert.equal(ended.history[0].categoryId, undefined);
  const skipped = apply(ended, { type: 'skip', id: ended.timer.id }, now + 51 * minute);
  assert.equal(focusCategory(skipped), 'work');
  const archived = { ...data, categories: data.categories.map(item => item.id === 'work' ? { ...item, archived: true } : item) };
  assert.equal(focusCategory(archived), undefined);
});

test('auto-started focus after a break is classified as Work', () => {
  const data = initial();
  const settings = { ...data.settings, autoFocus: true };
  const rest = { ...data, settings, timer: { ...data.timer, mode: 'break' as const, total: 10 * minute, remaining: 10 * minute } };
  const running = apply(rest, { type: 'primary' }, now);
  const next = reconcile(running, now + 10 * minute).data;
  assert.equal(next.timer.mode, 'focus');
  assert.equal(next.categoryId, 'work');
});
