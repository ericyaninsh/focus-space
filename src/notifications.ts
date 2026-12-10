import { copy } from './locale';
import type { Data, Mode } from './timer';

let audio: AudioContext | undefined;

export function unlockSound() {
  try {
    audio ??= new AudioContext();
    if (audio.state === 'suspended') void audio.resume().catch(() => {});
  } catch {
    // Audio availability is independent of the timer.
  }
}

export function permission(): NotificationPermission | 'unsupported' {
  if (window.focusSpaceDesktop) return 'granted';
  return typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;
}

export async function requestPermission() {
  if (permission() === 'default') {
    try { await Notification.requestPermission(); } catch { /* Browser may disable the prompt. */ }
  }
  return permission();
}

export function notify(data: Data, event: { id: string; mode: Mode }) {
  const t = copy[data.language];
  const focus = event.mode === 'focus';
  if (data.settings.desktop && permission() === 'granted') {
    const title = focus ? t.focusNoticeTitle : t.breakNoticeTitle;
    const body = focus ? t.focusNotice : t.breakNotice;
    if (window.focusSpaceDesktop) window.focusSpaceDesktop.showNotification(title, body);
    else {
      const options = { body, tag: event.id, lang: data.language };
      try { new Notification(title, options); }
      catch {
        // Some browsers allow notifications only through an installed service worker.
        void navigator.serviceWorker?.getRegistration()
          .then(registration => registration?.showNotification(title, options)).catch(() => {});
      }
    }
  }
  const context = audio;
  if (!data.settings.sound || !context || context.state !== 'running') return;
  const notes = focus ? [523.25, 659.25, 783.99] : [659.25, 523.25];
  notes.forEach((frequency, index) => {
    const at = context.currentTime + index * 0.14;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(0.045, at + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.001, at + 0.38);
    gain.gain.linearRampToValueAtTime(0, at + 0.42);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(at);
    oscillator.stop(at + 0.43);
  });
}
