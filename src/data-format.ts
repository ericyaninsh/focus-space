import { mergeCategories, validCategory } from './categories.ts';
import { limitTask } from './task-text.ts';
import { initial, limits, minute } from './timer.ts';
import type { Data, Span } from './timer.ts';

const validTime = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 253402300799999;
const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

function isSpan(span: Span) {
  return span && validTime(span.start) && validTime(span.end) && span.end >= span.start;
}

export function parseData(raw: string | null, strict = false): Data | undefined {
  try {
    const value = JSON.parse(raw ?? 'null') as Data | null;
    if (!value || value.version !== 1) return undefined;
    const meta = value as Partial<Data> & { backupVersion?: number };
    if ((meta.backupVersion !== undefined && meta.backupVersion !== 1)
      || (value.insightsVersion !== undefined && value.insightsVersion !== 1)) return undefined;
    const defaults = initial();
    const { settings, timer, history } = value;
    const safeSettings = { ...defaults.settings };
    for (const mode of ['focus', 'break'] as const) {
      const amount = settings?.[mode];
      if (Number.isInteger(amount) && amount >= 1 && amount <= limits[mode]) safeSettings[mode] = amount;
    }
    for (const key of ['autoBreak', 'autoFocus', 'sound', 'desktop'] as const) {
      if (typeof settings?.[key] === 'boolean') safeSettings[key] = settings[key];
    }
    const validMode = timer?.mode === 'focus' || timer?.mode === 'break';
    const validTimer = validMode && typeof timer.id === 'string' && ['ready', 'running', 'paused', 'completed'].includes(timer.status)
      && isFiniteNumber(timer.total) && timer.total >= minute && timer.total <= limits[timer.mode] * minute
      && Number.isInteger(timer.total / minute) && isFiniteNumber(timer.remaining)
      && timer.remaining >= 0 && timer.remaining <= timer.total
      && Array.isArray(timer.spans) && timer.spans.every(isSpan)
      && (timer.status === 'running'
        ? isFiniteNumber(timer.started) && isFiniteNumber(timer.deadline) && timer.deadline === timer.started + timer.remaining
        : timer.started === null && timer.deadline === null)
      && (timer.advanceAt === null || (timer.status === 'completed' && isFiniteNumber(timer.advanceAt)));
    const seen = new Set<string>();
    const numbers = ['startedAt', 'plannedMs', 'activeMs', 'pausedMs', 'createdAt', 'modifiedAt'] as const;
    const categoryIds = new Set<string>();
    const rawCategories = value.categories;
    const validCategories = Array.isArray(rawCategories) ? rawCategories.filter(item => {
      if (!validCategory(item) || categoryIds.has(item.id)) return false;
      categoryIds.add(item.id);
      return true;
    }) : [];
    const categories = mergeCategories(validCategories);
    if (strict && ((rawCategories !== undefined && (!Array.isArray(rawCategories) || rawCategories.length !== validCategories.length))
      || (value.categoryId !== undefined && typeof value.categoryId !== 'string'))) return undefined;
    const safeHistory = Array.isArray(history) ? history.flatMap(session => {
      const spans = session?.spans ?? (session?.activeMs !== undefined ? [] : undefined);
      if (!session || typeof session.id !== 'string' || !validTime(session.finished)
        || typeof session.completed !== 'boolean' || (session.task !== undefined && typeof session.task !== 'string')
        || !Array.isArray(spans) || !spans.every((span, i) => isSpan(span) && span.end <= session.finished
          && (i === 0 || spans[i - 1].end <= span.start)) || seen.has(session.id)
        || (session.categoryId !== undefined && typeof session.categoryId !== 'string')
        || numbers.some(key => session[key] !== undefined && !validTime(session[key]))) return [];
      seen.add(session.id);
      return [{ ...session, spans, task: session.task ?? '' }];
    }) : [];
    if (strict && (!validTimer || !Array.isArray(history) || safeHistory.length !== history.length
      || (value.task !== undefined && typeof value.task !== 'string') || (value.language !== 'en' && value.language !== 'zh-CN')
      || !Object.entries(safeSettings).every(([key, setting]) => settings?.[key as keyof typeof settings] === setting))) return undefined;
    return { ...defaults, language: value.language === 'zh-CN' ? 'zh-CN' : 'en', settings: safeSettings,
      timer: validTimer ? timer : { ...defaults.timer, total: safeSettings.focus * minute, remaining: safeSettings.focus * minute },
      task: typeof value.task === 'string' ? limitTask(value.task) : '', history: safeHistory, categories, categoryId: typeof value.categoryId === 'string' ? value.categoryId : undefined };
  } catch { return undefined; }
}

export function backupJson(data: Data, now = Date.now()) {
  return JSON.stringify({ ...data, backupVersion: 1, backedUpAt: new Date(now).toISOString() }, null, 2);
}
