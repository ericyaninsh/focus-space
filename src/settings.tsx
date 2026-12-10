import { useEffect, useState } from 'react';
import { IconButton, Modal, Switch } from './components';
import { getSnapshot } from './store';
import { DataPanel } from './data-panel';
import { DesktopSettings } from './desktop-settings';
import type { DesktopProblem, Preferences } from './desktop';
import { format, type Locale } from './locale';
import { permission, requestPermission, unlockSound } from './notifications';
import { limits, presets, type Mode, type Settings, type Data } from './timer';

type Duration = { custom: boolean; value: string };
type Toggle = 'autoBreak' | 'autoFocus' | 'sound' | 'desktop';
const duration = (mode: Mode, value: number): Duration => ({ custom: !presets[mode].includes(value), value: String(value) });

function DurationField({ mode, value, change, error, t }: {
  mode: Mode; value: Duration; change: (value: Duration) => void; error: boolean; t: Locale;
}) {
  const customLabel = mode === 'focus' ? t.customFocus : t.customBreak;
  return <fieldset className="duration-field">
    <legend>{mode === 'focus' ? t.focusDuration : t.breakDuration}</legend>
    <div className="presets">
      {presets[mode].map(preset => <button key={preset} type="button" aria-pressed={!value.custom && Number(value.value) === preset}
        onClick={() => change(duration(mode, preset))}>{format(t.minutes, { value: preset })}</button>)}
      <button type="button" aria-pressed={value.custom} onClick={() => change({ ...value, custom: true })}>{t.custom}</button>
    </div>
    {value.custom && <label className="custom-field">
      {customLabel}
      <input name={mode} value={value.value} onChange={event => change({ custom: true, value: event.target.value })} inputMode="numeric"
        aria-invalid={error || undefined} aria-describedby={error ? `${mode}-error` : undefined} maxLength={12} />
    </label>}
    {error && <p className="error" id={`${mode}-error`} role="alert">{format(t.invalid, { max: limits[mode] })}</p>}
  </fieldset>;
}

export function SettingsDialog({ data, current, t, onClose, onSave }: {
  data: Data; current: Settings; t: Locale; onClose: () => void; onSave: (value: Settings) => void;
}) {
  const [draft, setDraft] = useState(current);
  const [durations, setDurations] = useState({ focus: duration('focus', current.focus), break: duration('break', current.break) });
  const [submitted, setSubmitted] = useState(false);
  const [status, setStatus] = useState(permission);
  const [requesting, setRequesting] = useState(false);
  const desktop = window.focusSpaceDesktop;
  const [desktopDraft, setDesktopDraft] = useState<Preferences>();
  const [desktopError, setDesktopError] = useState<DesktopProblem>();
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let open = true;
    void desktop?.getPreferences().then(state => {
      if (open) { setDesktopDraft(state.prefs); setDesktopError(state.problem); }
    }).catch(() => { if (open) setDesktopError('desktopSaveFailed'); });
    return () => { open = false; };
  }, [desktop]);
  const modes = ['focus', 'break'] as const;
  const invalid = (mode: Mode) => {
    const value = durations[mode].value.trim();
    return !/^\d+$/.test(value) || Number(value) < 1 || Number(value) > limits[mode];
  };

  async function toggle(key: Toggle) {
    if (key === 'sound' && !draft.sound) unlockSound();
    if (key === 'desktop' && !draft.desktop) {
      setRequesting(true);
      const updated = await requestPermission();
      setStatus(updated);
      setRequesting(false);
      setDraft(previous => ({ ...previous, desktop: updated === 'granted' }));
      return;
    }
    setDraft(previous => ({ ...previous, [key]: !previous[key] }));
  }

  return <Modal onClose={onClose} kind="settings" description="settings-hint">
    <form onSubmit={async event => {
      event.preventDefault();
      setSubmitted(true);
      if (modes.some(invalid)) {
        event.currentTarget.querySelector<HTMLInputElement>(`input[name="${modes.find(invalid)}"]`)?.focus();
        return;
      }
      if (desktop && desktopDraft) {
        setSaving(true);
        try {
          const { error } = await desktop.savePreferences(desktopDraft);
          if (error) { setDesktopError(error); return; }
        } catch { setDesktopError('desktopSaveFailed'); return; }
        finally { setSaving(false); }
      }
      onSave({ ...draft, focus: Number(durations.focus.value), break: Number(durations.break.value),
        desktop: draft.desktop && permission() === 'granted' });
    }}>
      <header className="dialog-header">
        <div><h2 id="dialog-title">{t.settings}</h2><p id="settings-hint">{t.settingsHint}</p></div>
        <IconButton icon="close" variant="close-button" label={t.closeSettings} onClick={onClose} />
      </header>
      <div className="settings-body">
        {modes.map(mode => <DurationField key={mode} mode={mode} value={durations[mode]} t={t}
          change={value => setDurations(previous => ({ ...previous, [mode]: value }))} error={submitted && invalid(mode)} />)}
        <section className="settings-section">
          <h3 className="eyebrow">{t.automation}</h3>
          <Switch label={t.autoBreak} value={draft.autoBreak} tap={() => void toggle('autoBreak')} />
          <Switch label={t.autoFocus} value={draft.autoFocus} tap={() => void toggle('autoFocus')} />
        </section>
        <section className="settings-section">
          <h3 className="eyebrow">{t.notifications}</h3>
          <Switch label={t.sound} value={draft.sound} tap={() => void toggle('sound')} />
          <Switch label={t.desktop} value={draft.desktop && status === 'granted'} hint={desktop ? (desktop.platform === 'win32' ? t.winNotificationHint : t.macNotificationHint) : t[status]}
            disabled={status === 'unsupported' || requesting} tap={() => void toggle('desktop')} />
        </section>
        <DataPanel data={data} onRestored={() => {
          const restored = getSnapshot().settings;
          setDraft(restored);
          setDurations({ focus: duration('focus', restored.focus), break: duration('break', restored.break) });
          setSubmitted(false);
        }} />
        {desktopDraft && <DesktopSettings t={t} value={desktopDraft} change={setDesktopDraft} error={desktopError} />}
        {desktopError && !desktopDraft && <p className="error" role="alert">{t[desktopError]}</p>}
      </div>
      <footer className="dialog-actions"><button type="button" onClick={onClose}>{t.cancel}</button><button className="primary" disabled={requesting || saving}>{t.save}</button></footer>
    </form>
  </Modal>;
}
