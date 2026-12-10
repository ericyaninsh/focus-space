import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { format, type Locale } from './locale';
import { clock, type Timer } from './timer';

export function Icon({ name }: { name: string }) {
  return <img src={`${import.meta.env.BASE_URL}assets/${name}.svg`} alt="" draggable={false} />;
}

export function IconButton({ icon, label, onClick, variant = '' }: {
  icon: string; label: string; onClick: () => void; variant?: string;
}) {
  return <button type="button" className={`icon-button ${variant}`} onClick={onClick} aria-label={label} title={label}>
    <Icon name={icon} />
  </button>;
}

export function Switch({ label, hint, value, disabled, tap }: {
  label: string; hint?: string; value: boolean; disabled?: boolean; tap: () => void;
}) {
  return <button type="button" className="switch-row" role="switch" aria-checked={value} aria-label={label}
    aria-description={hint} onClick={tap} disabled={disabled}>
    <span>{label}{hint && <small>{hint}</small>}</span>
    <span className="switch-track" aria-hidden="true" />
  </button>;
}

export function Modal({ children, onClose, kind, description }: {
  children: ReactNode; onClose: () => void; kind: 'settings' | 'confirm'; description?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    const trigger = document.activeElement as HTMLElement | null;
    dialog.showModal();
    return () => {
      dialog.close();
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);
  return <dialog ref={ref} className={`modal ${kind}`} aria-labelledby="dialog-title" aria-describedby={description}
    role={kind === 'confirm' ? 'alertdialog' : undefined}
    onCancel={event => { event.preventDefault(); onClose(); }}>
    {children}
  </dialog>;
}

export function TimerRing({ timer, remaining, status, t }: { timer: Pick<Timer, 'mode' | 'status' | 'total'>; remaining: number; status: string; t: Locale }) {
  const complete = timer.status === 'completed';
  const progress = remaining / timer.total;
  return <div className="timer-ring">
    <div className="ring-scale" aria-hidden="true">
      <span className="ring-layer"><Icon name="track" /></span>
      {timer.mode === 'focus' && (complete || progress === 1)
        ? <span className="ring-layer"><Icon name="ring" /></span>
        : <svg className="ring-layer dynamic-ring" width="264" height="264" viewBox="0 0 264 264">
            <circle cx="132" cy="132" r="130" pathLength="1" fill="none" stroke="currentColor"
              strokeWidth="3.5" strokeDasharray={`${complete ? 1 : progress} 1`} transform="rotate(-90 132 132)" />
          </svg>}
    </div>
    <div className="ring-text">
      <div className="eyebrow ring-heading">
        {complete ? <Icon name="complete" /> : timer.mode === 'focus' ? t.focusLabel : t.breakLabel}
      </div>
      <div className="digits" role="timer" aria-live="off">{clock(remaining)}</div>
      <div className="timer-status" role="status">{status}</div>
    </div>
  </div>;
}

export function Statistics({ minutes, count, t }: { minutes: number; count: number; t: Locale }) {
  return <footer className="daily">
    <h2 className="eyebrow">{t.today}</h2>
    <dl>
      <div><dt>{t.focusTime}</dt><dd>{format(t.total, { hours: Math.floor(minutes / 60), minutes: String(minutes % 60).padStart(2, '0') })}</dd></div>
      <div><dt>{t.sessions}</dt><dd>{count}</dd></div>
    </dl>
  </footer>;
}
