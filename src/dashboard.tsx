import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { copy, format } from './locale';
import { Icon, IconButton, Modal, Statistics, TimerRing } from './components';
import { SettingsDialog } from './settings';
import { unlockSound } from './notifications';
import { dispatch, getSnapshot, hasWriteFailure, subscribe, transferData } from './store';
import { active, clock, daily, focusCategory, minute, remainingAt, type Action } from './timer';
import { startOwnerClock } from './owner-clock';
import { Insights } from './insights';
import { CategorySelect } from './insight-fields';
import { insightCopy } from './insight-copy';
import { calendarDays, dayStart, recordedTotals } from './statistics';
import { TaskInput } from './task-input';
import { timerView } from './timer-view';

type Confirmation = Extract<Action, { type: 'mode' } | { type: 'reset' | 'end' | 'skip' }>;

export function App() {
  const data = useSyncExternalStore(subscribe, getSnapshot);
  const { language, timer, settings, task } = data;
  const [now, setNow] = useState(Date.now);
  const [view, setView] = useState<'timer' | 'overview' | 'history'>('timer');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [confirm, setConfirm] = useState<Confirmation>();
  const [announcement, setAnnouncement] = useState('');
  const t = copy[language];
  const focus = timer.mode === 'focus';
  const current = active(timer);
  const complete = timer.status === 'completed';
  const remaining = remainingAt(timer, now);
  const today = dayStart(now);
  const recorded = useMemo(() => recordedTotals(data.history, today, calendarDays(today, 1)), [data.history, today]);
  const stat = daily(data, now, recorded);
  const it = insightCopy[language];
  const { primaryLabel, primaryIcon, phaseStatus } = timerView(timer, t);
  const title = complete ? (focus ? t.focusDoneTitle : t.breakDoneTitle) : focus ? t.focusTitle : t.breakTitle;
  const subtitle = complete ? (focus ? t.focusDoneSubtitle : t.breakDoneSubtitle) : focus ? t.focusSubtitle : t.breakSubtitle;
  useEffect(() => startOwnerClock(setNow), []);

  useEffect(() => window.focusSpaceDesktop?.onAction(action => { void dispatch(action); }), []);
  useEffect(() => window.focusSpaceDesktop?.onSettings(() => setSettingsOpen(true)), []);
  useEffect(() => window.focusSpaceDesktop?.onTransfer(transferData), []);
  useEffect(() => {
    const { id, mode, status, deadline, remaining, total } = timer;
    window.focusSpaceDesktop?.publish({ timer: { id, mode, status, deadline, remaining, total }, language, focusMinutes: settings.focus });
  }, [timer, language, settings.focus]);

  useEffect(() => { if (window.focusSpaceDesktop && settings.sound) unlockSound(); }, [settings.sound]);

  useEffect(() => {
    document.documentElement.lang = language;
    document.title = current ? `${clock(remaining)} · ${t[timer.mode]} | ${t.app}` : t.app;
  }, [current, language, remaining, t, timer.mode]);

  useEffect(() => {
    const message = (event: Event) => {
      const mode = (event as CustomEvent<'focus' | 'break'>).detail;
      setAnnouncement(copy[getSnapshot().language][mode === 'focus' ? 'focusNoticeTitle' : 'breakNoticeTitle']);
    };
    window.addEventListener('focus-space:completed', message);
    return () => window.removeEventListener('focus-space:completed', message);
  }, []);

  function guarded(action: Confirmation) {
    if (focus && current) setConfirm(action);
    else void dispatch(action);
  }

  const confirmKind = confirm?.type === 'reset' ? 'reset' : confirm?.type === 'end' ? 'end' : 'switch';
  const resetCopy = format(t.resetBody, { time: clock(remaining), target: clock(settings.focus * minute) });

  return <div className={`site ${focus ? 'focus-mode' : 'break-mode'} ${view !== 'timer' ? 'with-insights' : ''} ${settingsOpen ? 'settings-open' : confirm ? 'confirm-open' : ''}`}
    onPointerDown={() => { if (settings.sound) unlockSound(); }}
    onKeyDown={() => { if (settings.sound) unlockSound(); }}>
    <header className="site-header">
      {view === 'timer' ? <div className="brand"><Icon name="brand" />{t.brand}</div> : <div className="insight-brand">
        <button type="button" className="quiet-button" onClick={() => setView('timer')}>{it.back}</button>
        {current && <span className="insights-live" aria-label={`${phaseStatus} ${clock(remaining)}`} role="timer">{t[timer.mode]} · {clock(remaining)}</span>}
      </div>}
      <div className="header-actions">
        <div className="language" role="group" aria-label={t.language}>
          {(['en', 'zh-CN'] as const).map(value => <button key={value} lang={value} type="button"
            aria-pressed={language === value} onClick={() => void dispatch({ type: 'language', language: value })}>
            {value === 'en' ? 'EN' : '中文'}
          </button>)}
        </div>
        {view === 'timer' && <button type="button" className="icon-button insights-trigger" title={it.insights} aria-label={it.insights}
          onClick={() => setView('overview')}><span className="chart-icon" aria-hidden="true"><i /><i /><i /></span></button>}
        <IconButton icon="settings" label={t.settings} variant="settings-button" onClick={() => setSettingsOpen(true)} />
      </div>
    </header>

    {view === 'timer' ? <><main className="main">
      <section className="workspace" aria-label={t.mode}>
        <div className="intro"><h1>{title}</h1><p>{subtitle}</p></div>
        <div className="modes" role="group" aria-label={t.mode}>
          {(['focus', 'break'] as const).map(mode => <button key={mode} type="button" aria-pressed={timer.mode === mode}
            onClick={() => { if (timer.mode !== mode) guarded({ type: 'mode', mode, id: timer.id }); }}>
            {t[mode]}
          </button>)}
        </div>
        <TimerRing timer={timer} remaining={remaining} status={phaseStatus} t={t} />
        <div className="timer-actions">
          <div className="control-row">
            <IconButton icon="reset" label={t.reset} onClick={() => guarded({ type: 'reset', id: timer.id })} />
            <button type="button" className={`primary timer-primary ${focus && !complete || !focus && complete ? '' : 'cool'}`}
              onClick={() => { setAnnouncement(''); if (settings.sound) unlockSound(); void dispatch({ type: 'primary', expected: { id: timer.id, status: timer.status } }); }}>
              <Icon name={primaryIcon} />{primaryLabel}
            </button>
            <IconButton icon="skip" label={focus ? t.skipToBreak : t.skip} onClick={() => guarded({ type: 'skip', id: timer.id })} />
          </div>
          <p className="rhythm">{format(t.rhythm, { focus: focus && current ? timer.total / minute : settings.focus,
            break: !focus && current ? timer.total / minute : settings.break })}</p>
          <div className="task-slot">
            {focus && !complete && <div className="task-row">
              <TaskInput label={t.task} value={task} />
              <span className="task-category">
                <CategorySelect categories={data.categories} language={language} value={focusCategory(data) ?? ''}
                  change={id => { void dispatch({ type: 'select-category', id: id || undefined }); }} />
              </span>
            </div>}
            {focus && current && <button type="button" className="end-action" onClick={() => guarded({ type: 'end', id: timer.id })}>{t.end}</button>}
          </div>
        </div>
        <span className="sr-only" role="status">{announcement}</span>
      </section>
    </main>

    <Statistics {...stat} t={t} /></> : <Insights data={data} today={today} view={view} navigateTo={setView} />}

    {hasWriteFailure() && <p className="insights-storage-error" role="alert">{it.writeError}</p>}
    {settingsOpen && <SettingsDialog data={data} current={settings} t={t} onClose={() => setSettingsOpen(false)} onSave={value => {
      void dispatch({ type: 'settings', settings: value });
      setSettingsOpen(false);
    }} />}
    {confirm && <Modal kind="confirm" description="confirm-description" onClose={() => setConfirm(undefined)}>
      <h2 id="dialog-title">{t[`${confirmKind}Title`]}</h2>
      <p id="confirm-description">{confirmKind === 'reset' ? resetCopy : t[`${confirmKind}Body`]}</p>
      <footer className="dialog-actions">
        <button type="button" autoFocus onClick={() => setConfirm(undefined)}>{t.keep}</button>
        <button type="button" className="primary" onClick={() => { void dispatch(confirm); setConfirm(undefined); }}>
          {confirmKind === 'reset' ? t.reset : confirmKind === 'end' ? t.end : t.skipToBreak}
        </button>
      </footer>
    </Modal>}
  </div>;
}

