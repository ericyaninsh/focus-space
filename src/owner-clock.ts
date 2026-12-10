import { dispatch, getSnapshot, storageKey, subscribe, sync } from './store';
import { remainingAt } from './timer';

export function startOwnerClock(render: (now: number) => void) {
  const desktop = window.focusSpaceDesktop;
  let visible = !desktop || !document.hidden;
  let timeout: number;

  function refresh() {
    clearTimeout(timeout);
    const now = Date.now();
    const { timer } = getSnapshot();
    const due = timer.deadline ?? timer.advanceAt;
    if (due !== null && now >= due) {
      void dispatch({ type: 'tick' });
      return;
    }
    let delay = due === null ? Infinity : due - now;
    if (visible) {
      render(now);
      const midnight = new Date(now);
      midnight.setHours(24, 0, 0, 0);
      delay = Math.min(delay, +midnight - now);
      if (timer.status === 'running') delay = Math.min(delay, (remainingAt(timer, now) % 1000 || 1000) + 2);
    }
    if (Number.isFinite(delay)) timeout = window.setTimeout(refresh, Math.max(10, delay));
  }
  function resync() { sync(); refresh(); }
  function onStorage(event: StorageEvent) { if (event.key === storageKey || event.key === null) resync(); }
  function setVisible(value: boolean) { visible = value; resync(); }
  function documentVisibility() { if (!desktop) resync(); }
  const stopUpdate = subscribe(refresh);
  const stopWake = desktop?.onWake(resync);
  const stopVisibility = desktop?.onVisibility(setVisible);
  window.addEventListener('focus', resync);
  window.addEventListener('pageshow', resync);
  window.addEventListener('storage', onStorage);
  document.addEventListener('visibilitychange', documentVisibility);
  resync();
  return () => {
    stopUpdate();
    stopWake?.();
    stopVisibility?.();
    clearTimeout(timeout);
    window.removeEventListener('focus', resync);
    window.removeEventListener('pageshow', resync);
    window.removeEventListener('storage', onStorage);
    document.removeEventListener('visibilitychange', documentVisibility);
  };
}
