import type { Locale } from './locale';
import type { Timer } from './timer';

export function timerView(timer: Pick<Timer, 'mode' | 'status'>, t: Locale) {
  const focus = timer.mode === 'focus';
  const complete = timer.status === 'completed';
  const primaryLabel = timer.status === 'running' ? t.pause : timer.status === 'paused' ? t.resume
    : focus !== complete ? t.startFocus : t.startBreak;
  const primaryIcon = timer.status === 'running' ? 'pause' : timer.status === 'paused' ? 'resume' : 'start';
  const phaseStatus = {
    ready: focus ? t.readyFocus : t.readyBreak, running: focus ? t.runningFocus : t.runningBreak,
    paused: t.paused, completed: focus ? t.doneFocus : t.doneBreak,
  }[timer.status];
  return { primaryLabel, primaryIcon, phaseStatus };
}
