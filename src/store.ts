import { backupJson, parseData } from './data-format';
import { active, apply, initial, ready, reconcile } from './timer.ts';
import type { Action, Data } from './timer.ts';
import { notify } from './notifications';

export const storageKey = 'focus-space.v1';
const listeners = new Set<() => void>();
function read() {
  try { return localStorage.getItem(storageKey); } catch { return null; }
}

let raw = read();
let snapshot = parseData(raw) ?? initial();

export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export const getSnapshot = () => snapshot;

function publish(data: Data) {
  if (data === snapshot) return;
  snapshot = data;
  listeners.forEach(listener => listener());
}

const recoveryKey = storageKey + '.recovery';
const beforeRestoreKey = storageKey + '.before-restore';
let checkedRaw: string | null | undefined;
let corrupt = false;
let writeFailed = false;
export const hasWriteFailure = () => writeFailed;

function needsRecovery() {
  if (raw !== checkedRaw) {
    checkedRaw = raw;
    corrupt = raw !== null && !parseData(raw, true);
  }
  return corrupt;
}

function persist(data: Data) {
  // Preserve the exact original bytes before replacing data that needed recovery.
  if (raw !== null && needsRecovery()) {
    const previous = localStorage.getItem(recoveryKey);
    if (previous !== raw) localStorage.setItem(previous === null ? recoveryKey : recoveryKey + '.' + crypto.randomUUID(), raw);
  }
  const stored = JSON.stringify(data);
  localStorage.setItem(storageKey, stored);
  raw = checkedRaw = stored;
  corrupt = false;
  writeFailed = false;
}

export function recoveryExists() {
  try { return localStorage.getItem(recoveryKey) !== null || needsRecovery(); }
  catch { return false; }
}

function locked<T>(operation: () => T): Promise<T> {
  return navigator.locks ? navigator.locks.request(storageKey, operation) : Promise.resolve().then(operation);
}

export function transferData(operation: 'import' | 'export' | 'validate', payload?: string) {
  if (operation === 'export') return backupJson(snapshot);
  const data = parseData(payload ?? null, true);
  if (!data) return false;
  if (operation === 'validate') return true;
  return locked(() => {
    sync();
    if (active(snapshot.timer)) return false;
    const restored = active(data.timer) || data.timer.advanceAt !== null
      ? { ...data, timer: ready(data.timer.mode, data.settings) } : data;
    try {
      localStorage.setItem(beforeRestoreKey, backupJson(snapshot));
      persist(restored);
      publish(restored);
      return true;
    } catch { return false; }
  });
}

export function sync() {
  const stored = read();
  if (stored === raw) return;
  raw = stored;
  publish(parseData(stored) ?? initial());
}

export function dispatch(action: Action) {
  const update = () => {
    sync();
    const now = Date.now();
    const { data, ended } = reconcile(snapshot, now);
    const next = apply(data, action, now);
    if (next !== snapshot) {
      try {
        persist(next);
      } catch { writeFailed = true; }
      publish(next);
    }
    const last = ended.at(-1);
    if (last && now - last.at < 5_000) {
      notify(data, last);
      window.dispatchEvent(new CustomEvent('focus-space:completed', { detail: last.mode }));
    }
  };
  return locked(update);
}
