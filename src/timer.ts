import { defaults as categoryDefaults, validCategory, type Category } from './categories.ts';
import { dayStart, calendarDays, recordedTotals, spanOverlap } from './statistics.ts';
import { limitTask } from './task-text.ts';

export type Mode = 'focus' | 'break';
export type Language = 'en' | 'zh-CN';
export type Status = 'ready' | 'running' | 'paused' | 'completed';
export type Settings = Record<Mode, number> & {
  autoBreak: boolean; autoFocus: boolean; sound: boolean; desktop: boolean;
};
export type Span = { start: number; end: number };
export type Timer = {
  id: string; mode: Mode; status: Status; total: number; remaining: number;
  started: number | null; deadline: number | null; spans: Span[];
  advanceAt: number | null; automated: boolean;
};
export type Session = {
  id: string; finished: number; completed: boolean; spans: Span[]; task: string; categoryId?: string;
  startedAt?: number; plannedMs?: number; activeMs?: number; pausedMs?: number; createdAt?: number; modifiedAt?: number;
};
export type Data = { version: 1; language: Language; settings: Settings; timer: Timer; history: Session[]; task: string; categoryId?: string; categories: Category[]; insightsVersion: 1 };
export type Action =
  | { type: 'tick' }
  | { type: 'primary'; expected?: Pick<Timer, 'id' | 'status'> }
  | { type: 'reset' | 'end' | 'skip'; id: string; status?: Status }
  | { type: 'mode'; mode: Mode; id: string; status?: Status }
  | { type: 'language'; language: Language }
  | { type: 'settings'; settings: Settings }
  | { type: 'task'; value: string }
  | { type: 'select-category'; id?: string }
  | { type: 'save-category'; category: Category }
  | { type: 'edit-session'; id: string; task: string; categoryId?: string }
  | { type: 'delete-session'; id: string };

export const minute = 60_000;
export const presets = { focus: [25, 50, 60], break: [5, 10, 15] };
export const limits = { focus: 180, break: 60 };
const defaults: Settings = { focus: 50, break: 10, autoBreak: true, autoFocus: false, sound: true, desktop: false };

export function ready(mode: Mode, settings: Settings): Timer {
  const total = settings[mode] * minute;
  return { id: crypto.randomUUID(), mode, status: 'ready', total, remaining: total,
    started: null, deadline: null, spans: [], advanceAt: null, automated: false };
}

export function initial(): Data {
  const settings = { ...defaults };
  return { version: 1, language: 'en', settings, timer: ready('focus', settings), history: [], task: '', categories: categoryDefaults, insightsVersion: 1 };
}

export function remainingAt(timer: Pick<Timer, 'deadline' | 'remaining'>, now: number) {
  return timer.deadline === null ? timer.remaining : Math.min(timer.remaining, Math.max(0, timer.deadline - now));
}

function defaultFocusCategory(categories: Category[]) {
  return categories.some(category => category.id === 'work' && !category.archived) ? 'work' : undefined;
}

export function focusCategory(data: Pick<Data, 'categoryId' | 'categories' | 'timer'>) {
  // Undefined follows the default on a ready timer. An empty string means the user chose Uncategorized.
  if (data.categoryId === undefined && data.timer.mode === 'focus' && data.timer.status === 'ready') {
    return defaultFocusCategory(data.categories);
  }
  return data.categoryId || undefined;
}

function start(timer: Timer, now: number, automated = false): Timer {
  return { ...timer, status: 'running', started: now, deadline: now + timer.remaining, automated };
}

function spansAt(timer: Timer, now: number) {
  if (timer.started === null || timer.deadline === null) return timer.spans;
  const end = Math.min(now, timer.deadline);
  return end > timer.started ? [...timer.spans, { start: timer.started, end }] : timer.spans;
}

function record(data: Data, finished: number, completed: boolean, recordedAt = finished): Data {
  const { timer, history } = data;
  if (timer.mode !== 'focus' || history.some(session => session.id === timer.id)) return data;
  const spans = spansAt(timer, finished);
  if (!spans.length) return data;
  const startedAt = spans[0].start;
  const activeMs = spans.reduce((total, span) => total + span.end - span.start, 0);
  return { ...data, history: [...history, {
    id: timer.id, finished, completed, spans, task: data.task.trim(), categoryId: data.categoryId || undefined, startedAt,
    plannedMs: timer.total, activeMs, pausedMs: Math.max(0, finished - startedAt - activeMs),
    createdAt: recordedAt, modifiedAt: recordedAt,
  }] };
}

export function reconcile(data: Data, now: number) {
  const ended: { id: string; mode: Mode; at: number }[] = [];
  for (let transitions = 0; transitions < 4; transitions++) {
    const { timer, settings } = data;
    if (timer.advanceAt !== null && now >= timer.advanceAt) {
      data = { ...data, timer: ready('focus', settings), task: '', categoryId: undefined };
      continue;
    }
    if (timer.deadline === null || now < timer.deadline) break;
    const at = timer.deadline;
    const mode = timer.mode === 'focus' ? 'break' : 'focus';
    ended.push({ id: timer.id, mode: timer.mode, at });
    data = record(data, at, true, now);
    const next = ready(mode, settings);
    const auto = timer.mode === 'focus' ? settings.autoBreak : settings.autoFocus;
    // Catch up at most one overdue automatic phase. A phase completed in real time
    // can still continue the configured rhythm, including when both preferences are on.
    if (auto && (!timer.automated || now - at < 5_000)) {
      data = { ...data, timer: start(next, at, true), task: '',
        categoryId: mode === 'focus' ? defaultFocusCategory(data.categories) ?? '' : undefined };
    } else {
      const advanceAt = timer.mode === 'break' || (auto && timer.automated) ? at + 2_000 : null;
      data = { ...data, timer: { ...timer, status: 'completed', remaining: 0, started: null,
        deadline: null, spans: spansAt(timer, at), advanceAt } };
    }
  }
  return { data, ended };
}

export function active(timer: Pick<Timer, 'status'>) {
  return timer.status === 'running' || timer.status === 'paused';
}

export function apply(data: Data, action: Action, now: number): Data {
  const { timer, settings } = data;
  if ('status' in action && action.status !== undefined && action.status !== timer.status) return data;
  switch (action.type) {
    case 'tick': return data;
    case 'language': return { ...data, language: action.language };
    case 'task': return data.task === action.value ? data : { ...data, task: limitTask(action.value) };
    case 'select-category': return action.id && !data.categories.some(item => item.id === action.id && !item.archived)
      ? data : { ...data, categoryId: action.id ?? '' };
    case 'save-category': {
      if (!validCategory(action.category)) return data;
      const category = { ...action.category, name: limitTask(action.category.name.trim()) };
      const categories = data.categories.some(item => item.id === category.id)
        ? data.categories.map(item => item.id === category.id ? category : item) : [...data.categories, category];
      return { ...data, categories, categoryId: category.archived && data.categoryId === category.id && !active(timer)
        ? undefined : data.categoryId };
    }
    case 'edit-session': {
      if (!data.history.some(item => item.id === action.id)
        || (action.categoryId && !data.categories.some(item => item.id === action.categoryId))) return data;
      return { ...data, history: data.history.map(item => item.id === action.id
        ? { ...item, task: limitTask(action.task.trim()), categoryId: action.categoryId, modifiedAt: now } : item) };
    }
    case 'delete-session': return { ...data, history: data.history.filter(item => item.id !== action.id) };
    case 'settings': return { ...data, settings: action.settings,
      timer: timer.status === 'ready' ? ready(timer.mode, action.settings) : timer };
    case 'primary':
      if (action.expected && (action.expected.id !== timer.id || action.expected.status !== timer.status)) return data;
      if (timer.status === 'completed') {
        const mode = timer.mode === 'focus' ? 'break' : 'focus';
        const next = ready(mode, settings);
        return { ...data, timer: start(next, now), task: '',
          categoryId: mode === 'focus' ? defaultFocusCategory(data.categories) ?? '' : undefined };
      }
      if (timer.status === 'running') {
        return { ...data, timer: { ...timer, status: 'paused', remaining: remainingAt(timer, now),
          spans: spansAt(timer, now), started: null, deadline: null } };
      }
      return { ...data, timer: start(timer, now),
        categoryId: timer.mode === 'focus' && timer.status === 'ready' ? focusCategory(data) ?? '' : data.categoryId };
    case 'reset':
      if (action.id !== timer.id) return data;
      return { ...data, timer: ready(timer.mode, settings), categoryId: data.categoryId === '' || data.categories.some(item => item.id === data.categoryId && !item.archived)
        ? data.categoryId : undefined };
    case 'end':
      if (action.id !== timer.id || timer.mode !== 'focus' || !active(timer)) return data;
      return { ...record(data, now, false), timer: ready('focus', settings), task: '', categoryId: undefined };
    case 'mode':
      if (action.id !== timer.id || action.mode === timer.mode) return data;
      return { ...data, timer: ready(action.mode, settings), task: timer.mode === 'focus' && active(timer) ? '' : data.task,
        categoryId: timer.mode === 'focus' && active(timer) ? undefined : data.categoryId };
    case 'skip':
      if (action.id !== timer.id) return data;
      return { ...data, timer: ready(timer.mode === 'break' ? 'focus' : 'break', settings), task: '', categoryId: undefined };
  }
}

export function daily(data: Data, now: number, recorded = recordedTotals(data.history, dayStart(now), calendarDays(dayStart(now), 1))) {
  const start = dayStart(now);
  const end = calendarDays(start, 1);
  const live = data.timer.mode === 'focus' && active(data.timer)
    ? spansAt(data.timer, now).reduce((total, span) => total + spanOverlap(span, start, end), 0) : 0;
  return { minutes: Math.floor((recorded.ms + live) / minute), count: recorded.count };
}

export function clock(ms: number) {
  const seconds = Math.ceil(ms / 1000);
  return [Math.floor(seconds / 60), seconds % 60].map(value => String(value).padStart(2, '0')).join(':');
}
