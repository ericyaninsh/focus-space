import { useEffect, useRef, useState } from 'react';
import { Icon, IconButton, Modal, TimerRing } from './components';
import type { CompactAction, PreferenceState, Projection } from './desktop';
import { copy, format } from './locale';
import { active, clock, minute, remainingAt, type Mode } from './timer';
import { timerView } from './timer-view';
import './compact.css';

type Confirmation = Exclude<CompactAction, { type: 'primary' }>;
const desktop = window.focusSpaceCompact;

export function DesktopSurface({ surface }: { surface: 'popover' | 'mini' }) {
  const [prefs, setPrefs] = useState<PreferenceState>();
  const [model, setModel] = useState<Projection>();
  const [now, setNow] = useState(Date.now);
  const [confirm, setConfirm] = useState<Confirmation>();
  const root = useRef<HTMLElement>(null);

  useEffect(() => desktop?.onProjection(projection => {
    setModel(projection);
    setConfirm(previous => previous?.id === projection.timer.id && previous.status === projection.timer.status ? previous : undefined);
    setNow(Date.now());
  }), []);

  useEffect(() => desktop?.onPreferences(setPrefs), []);

  useEffect(() => desktop?.onShown(() => {
    setConfirm(undefined);
    setNow(Date.now());
  }), []);

  useEffect(() => {
    const element = root.current;
    if (!element || surface !== 'popover') return;
    const observer = new ResizeObserver(() => desktop?.resize(element.offsetHeight));
    observer.observe(element);
    return () => observer.disconnect();
  }, [Boolean(model), surface]);

  const timer = model?.timer;
  useEffect(() => {
    if (!timer || timer.status !== 'running') return;
    let handle: number;
    function update() {
      clearTimeout(handle);
      if (document.hidden) return;
      const time = Date.now();
      setNow(time);
      const remaining = remainingAt(timer!, time);
      if (remaining) handle = window.setTimeout(update, (remaining % 1000 || 1000) + 3);
    }
    document.addEventListener('visibilitychange', update);
    update();
    return () => { clearTimeout(handle); document.removeEventListener('visibilitychange', update); };
  }, [timer]);

  useEffect(() => {
    document.documentElement.lang = model?.language ?? 'en';
  }, [model?.language]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (surface === 'popover' && event.key === 'Escape' && !confirm && !event.defaultPrevented) desktop?.command('dismiss');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [confirm, surface]);

  if (!model || !timer) return null;
  const t = copy[model.language];
  const { primaryLabel, primaryIcon, phaseStatus } = timerView(timer, t);
  const focus = timer.mode === 'focus';
  const current = active(timer);
  const remaining = remainingAt(timer, now);
  const qualifier = { id: timer.id, status: timer.status };
  const style = focus ? 'focus-mode' : 'break-mode';
  const confirmation = confirm?.id === timer.id && confirm.status === timer.status ? confirm : undefined;
  const confirmKind = confirmation?.type === 'reset' ? 'reset' : confirmation?.type === 'end' ? 'end' : 'switch';
  const guard = (action: Confirmation) => focus && current ? setConfirm(action) : desktop?.intent(action);
  const primary = () => desktop?.intent({ type: 'primary', expected: qualifier });

  if (surface === 'mini') return <main className={`compact-mini ${style}`} data-surface={surface}>
    <button type="button" className="mini-reading" aria-label={t.openDesktop} title={t.openDesktop}
      onClick={() => desktop?.command('open')}>
      <span className="eyebrow">{t[timer.mode]}{timer.status === 'paused' ? ` · ${t.desktopPaused}` : ''}</span>
      <span className="digits" role="timer" aria-live="off">{clock(remaining)}</span>
      <progress max={timer.total} value={remaining} aria-label={phaseStatus} />
    </button>
    <IconButton icon={primaryIcon} label={primaryLabel} onClick={primary} />
    <IconButton icon="close" label={t.miniClose} variant="mini-close" onClick={() => desktop?.command('mini')} />
  </main>;

  return <main ref={root} className={`compact-popover ${style}`} data-surface={surface}>
    <header className="compact-header">
      <div className="brand"><Icon name="brand" />{t.brand}</div>
      <IconButton icon="settings" label={t.settings} onClick={() => desktop?.command('settings')} />
    </header>
    <div className="modes" role="group" aria-label={t.mode}>
      {(['focus', 'break'] as const).map((mode: Mode) => <button key={mode} type="button"
        aria-pressed={timer.mode === mode}
        onClick={() => { if (timer.mode !== mode) guard({ type: 'mode', mode, ...qualifier }); }}>{t[mode]}</button>)}
    </div>
    <TimerRing timer={timer} remaining={remaining} status={phaseStatus} t={t} />
    <div className="compact-controls">
      <IconButton icon="reset" label={t.reset} onClick={() => guard({ type: 'reset', ...qualifier })} />
      <button type="button" className={`primary timer-primary ${focus !== (timer.status === 'completed') ? '' : 'cool'}`}
        onClick={primary}><Icon name={primaryIcon} />{primaryLabel}</button>
      {focus && current
        ? <button type="button" className="icon-button" aria-label={t.end} title={t.end}
          onClick={() => guard({ type: 'end', ...qualifier })}><span className="stop-icon" aria-hidden="true" /></button>
        : <IconButton icon="skip" label={focus ? t.skipToBreak : t.skip}
          onClick={() => guard({ type: 'skip', ...qualifier })} />}
    </div>
    <footer className="compact-links">
      <button type="button" onClick={() => desktop?.command('open')}>{t.openDesktop}</button>
      <button type="button" onClick={() => desktop?.command('mini')}>{prefs?.prefs.mini ? t.hideMini : t.showMini}</button>
      <button type="button" onClick={() => desktop?.command('quit')}>{t.quitDesktop}</button>
    </footer>
    {confirmation && <Modal kind="confirm" description="compact-confirm-description" onClose={() => setConfirm(undefined)}>
      <h2 id="dialog-title">{t[`${confirmKind}Title`]}</h2>
      <p id="compact-confirm-description">{confirmKind === 'reset'
        ? format(t.resetBody, { time: clock(remaining), target: clock(model.focusMinutes * minute) }) : t[`${confirmKind}Body`]}</p>
      <footer className="dialog-actions">
        <button type="button" autoFocus onClick={() => setConfirm(undefined)}>{t.cancel}</button>
        <button type="button" className="primary" onClick={() => {
          desktop?.intent(confirmation);
          setConfirm(undefined);
        }}>{confirmKind === 'reset' ? t.reset : confirmKind === 'end' ? t.end : t.skipToBreak}</button>
      </footer>
    </Modal>}
  </main>;
}
