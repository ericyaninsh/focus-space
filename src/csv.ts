import { dateKey, sessionDuration, sessionStart } from './statistics.ts';
import type { Session } from './timer.ts';

export function csvCell(value: string | number) {
  let text = String(value);
  if (typeof value === 'string' && /^(?:\s*[=+\-@\uFF1D\uFF0B\uFF0D\uFF20]|\s*[\t\r\n])/u.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}

export function sessionsCsv(records: Session[], headings: string[], category: (id?: string) => string, status: (completed: boolean) => string) {
  const iso = (time?: number) => time === undefined ? '' : new Date(time).toISOString();
  const seconds = (ms?: number) => ms === undefined ? '' : ms / 1000;
  const rows = records.map(item => [dateKey(item.finished), item.task, category(item.categoryId),
    iso(sessionStart(item)), iso(item.finished), seconds(item.plannedMs), seconds(sessionDuration(item)), seconds(item.pausedMs), status(item.completed)]);
  return '\uFEFF' + [headings, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
