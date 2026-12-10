import { useRef, useState } from 'react';
import type { Category } from './categories';
import { sessionsCsv } from './csv';
import { categoryName } from './insight-fields';
import { insightCopy } from './insight-copy';
import { recoveryExists, transferData } from './store';
import { active, type Data, type Language, type Session } from './timer';

export function download(text: string, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function exportHistory(history: Session[], categories: Category[], language: Language) {
  const t = insightCopy[language];
  const fields = [t.date, t.taskName, t.category, t.start, t.end, t.planned + ' (' + t.seconds + ')',
    t.actual + ' (' + t.seconds + ')', t.paused + ' (' + t.seconds + ')', t.status];
  const text = sessionsCsv(history, fields, id => categoryName(id, categories, t), completed => completed ? t.complete : t.early);
  if (window.focusSpaceDesktop) return window.focusSpaceDesktop.dataFile('csv', text);
  download(text, 'Focus Space Sessions.csv', 'text/csv;charset=utf-8');
  return true;
}

export function DataPanel({ data, onRestored }: { data: Data; onRestored(): void }) {
  const t = insightCopy[data.language];
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const native = window.focusSpaceDesktop;
  const running = active(data.timer);
  async function run(operation: () => Promise<boolean>, success = '') {
    setBusy(true);
    setMessage('');
    try { if (await operation()) setMessage(success); }
    catch { setMessage(t.failed); }
    finally { setBusy(false); }
  }
  return <section className="settings-section data-panel">
    <h3 className="eyebrow">{t.data}</h3>
    <p>{t.privacy}</p>
    {recoveryExists() && <p role="status">{t.recovery}</p>}
    <div className="data-actions">
      <button type="button" disabled={busy} onClick={() => void run(() => exportHistory(data.history, data.categories, data.language))}>{t.exportCsv}</button>
      <button type="button" disabled={busy} onClick={() => void run(async () => {
        if (native) return native.dataFile('backup');
        download(String(transferData('export')), 'Focus Space Backup.json', 'application/json');
        return true;
      })}>{t.backup}</button>
      <button type="button" disabled={busy || running} title={running ? t.busy : undefined}
        onClick={() => native ? void run(async () => {
          const restored = await native.dataFile('restore');
          if (restored) onRestored();
          return restored;
        }, t.restored) : input.current?.click()}>{t.restore}</button>
      {native && <button type="button" disabled={busy} onClick={() => void run(() => native.dataFile('folder'))}>{t.folder}</button>}
    </div>
    {!native && <input ref={input} type="file" accept=".json,application/json" hidden onChange={event => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = '';
      if (!file) return;
      void run(async () => {
        if (file.size > 20 * 1024 * 1024) { setMessage(t.invalid); return false; }
        const payload = await file.text();
        if (!transferData('validate', payload)) { setMessage(t.invalid); return false; }
        if (!window.confirm(t.replace + '\n' + t.replaceDetail)) return false;
        const result = await transferData('import', payload);
        if (result) onRestored();
        else setMessage(t.failed);
        return result === true;
      }, t.restored);
    }} />}
    {!native && document.querySelector('link[rel="manifest"]') && <details className="web-install-help">
      <summary>{t.installHelp}</summary>
      <p>{t.installInstructions}</p>
      <p>{t.offlineHelp}</p>
    </details>}
    {running && <small>{t.busy}</small>}
    <p role="status">{busy ? t.working : message}</p>
  </section>;
}
