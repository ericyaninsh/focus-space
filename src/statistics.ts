import type { Session, Span } from './timer.ts';

export type Range = 'day' | 'week' | 'month' | 'all';
export type Period = { start: number; end: number; elapsed: number };
export type Bucket = { start: number; end: number; ms: number; count: number };

export function dayStart(value: number) {
  const date = new Date(value);
  date.setHours(0, 0, 0, 0);
  return +date;
}

export function calendarDays(value: number, days: number) {
  const date = new Date(value);
  date.setDate(date.getDate() + days);
  return +date;
}

export function dateKey(value: number) {
  const date = new Date(value);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(n => String(n).padStart(2, '0')).join('-');
}

export const monday = (value: number) => calendarDays(dayStart(value), -((new Date(value).getDay() + 6) % 7));

function month(value: number, offset = 0) {
  const date = new Date(value);
  return +new Date(date.getFullYear(), date.getMonth() + offset, 1);
}

function year(value: number, offset = 0) {
  return +new Date(new Date(value).getFullYear() + offset, 0, 1);
}

export function navigate(range: Range, anchor: number, amount: number) {
  if (range === 'month') return month(anchor, amount);
  return calendarDays(range === 'week' ? monday(anchor) : dayStart(anchor), range === 'week' ? 7 * amount : amount);
}

const civilDay = (value: number) => {
  const date = new Date(value);
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000;
};

export const sessionStart = (session: Session) => session.startedAt ?? session.spans[0]?.start;
export const spanOverlap = (span: Span, start: number, end: number) => Math.max(0, Math.min(span.end, end) - Math.max(span.start, start));
export const sessionDuration = (session: Session) => session.spans.length
  ? session.spans.reduce((total, span) => total + span.end - span.start, 0) : (session.activeMs ?? 0);

export function sessionBetween(session: Session, start: number, end: number) {
  return session.spans.length
    ? session.spans.reduce((total, span) => total + spanOverlap(span, start, end), 0)
    : session.finished >= start && session.finished < end ? sessionDuration(session) : 0;
}

export function recordedTotals(history: Session[], start: number, end: number) {
  let ms = 0;
  let count = 0;
  for (const session of history) {
    ms += sessionBetween(session, start, end);
    if (session.completed && session.finished >= start && session.finished < end) count++;
  }
  return { ms, count };
}

export function periodFor(range: Range, anchor: number, now: number, history: Session[]): Period {
  const today = dayStart(now);
  const tomorrow = calendarDays(today, 1);
  if (range === 'all') {
    const start = history.reduce((first, session) => Math.min(first, dayStart(sessionStart(session) ?? session.finished)), today);
    return { start, end: tomorrow, elapsed: history.length ? civilDay(tomorrow) - civilDay(start) : 0 };
  }
  const start = range === 'day' ? dayStart(anchor) : range === 'week' ? monday(anchor) : month(anchor);
  const end = range === 'month' ? month(start, 1) : calendarDays(start, range === 'week' ? 7 : 1);
  return { start, end, elapsed: Math.max(0, civilDay(Math.min(end, tomorrow)) - civilDay(start)) };
}

function boundaries(start: number, end: number, next: (date: number) => number) {
  const buckets: Bucket[] = [];
  for (let at = start; at < end;) {
    const after = Math.min(end, next(at));
    if (!Number.isFinite(after) || after <= at) break;
    buckets.push({ start: at, end: after, count: 0, ms: 0 });
    at = after;
  }
  return buckets;
}

function nextLocalHour(at: number, end: number) {
  const previousOffset = new Date(at).getTimezoneOffset();
  for (let boundary = at + 60_000; boundary < end; boundary += 60_000) {
    const time = new Date(boundary);
    if (time.getMinutes() === 0 || time.getTimezoneOffset() !== previousOffset) return boundary;
  }
  return end;
}

function allocate(history: Session[], buckets: Bucket[], hourly = false) {
  function firstEndingAfter(at: number) {
    let low = 0;
    let high = buckets.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (buckets[middle].end <= at) low = middle + 1;
      else high = middle;
    }
    return low;
  }
  for (const session of history) {
    for (const span of session.spans) {
      for (let i = firstEndingAfter(span.start); i < buckets.length && buckets[i].start < span.end; i++) {
        buckets[i].ms += spanOverlap(span, buckets[i].start, buckets[i].end);
      }
    }
    const bucket = buckets[firstEndingAfter(session.finished)];
    if (!bucket || session.finished < bucket.start) continue;
    if (session.completed) bucket.count++;
    if (!hourly && !session.spans.length) bucket.ms += sessionDuration(session);
  }
  return buckets;
}

export function statistics(history: Session[], period: Period, range: Range, categories?: ReadonlySet<string>) {
  const { start, end } = period;
  const totals = recordedTotals(history, start, end);
  const wide = new Date(end).getFullYear() * 12 + new Date(end).getMonth()
    - new Date(start).getFullYear() * 12 - new Date(start).getMonth() > 24;
  const group = range === 'day' ? 'hour' : range === 'all' ? (wide ? 'year' : 'month') : 'day';
  const next = group === 'hour' ? (date: number) => nextLocalHour(date, end) : group === 'year' ? (date: number) => year(date, 1)
    : group === 'month' ? (date: number) => month(date, 1) : (date: number) => calendarDays(date, 1);
  const groups = new Map<string, number>();
  for (const session of history) {
    const ms = sessionBetween(session, start, end);
    const id = session.categoryId && (!categories || categories.has(session.categoryId)) ? session.categoryId : '';
    if (ms > 0) groups.set(id, (groups.get(id) ?? 0) + ms);
  }
  return { ...totals, average: period.elapsed ? totals.ms / period.elapsed : 0, group,
    activity: allocate(history, boundaries(start, end, next), group === 'hour'),
    categories: [...groups].map(([id, ms]) => ({ id, ms })).sort((a, b) => b.ms - a.ms) };
}

export function annual(history: Session[], selectedYear: number) {
  return allocate(history, boundaries(+new Date(selectedYear, 0, 1), +new Date(selectedYear + 1, 0, 1), date => calendarDays(date, 1)));
}

export function cumulative(history: Session[], now: number) {
  const span = periodFor('all', now, now, history);
  const totals = recordedTotals(history, span.start, span.end);
  const days = allocate(history, boundaries(span.start, span.end, date => calendarDays(date, 1)));
  return { ...totals, days: days.filter(bucket => bucket.ms > 0).length };
}
