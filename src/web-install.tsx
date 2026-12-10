import { useEffect, useState } from 'react';
import { insightCopy } from './insight-copy';
import type { Language } from './timer';

type InstallPrompt = Event & {
  prompt(): Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

const displayMode = window.matchMedia('(display-mode: standalone)');
const standalone = () => displayMode.matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
let deferredPrompt: InstallPrompt | undefined;
let installed = false;

if (!window.focusSpaceDesktop && document.querySelector('link[rel="manifest"]')) {
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    deferredPrompt = event as InstallPrompt;
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = undefined;
    installed = true;
  });
}

export function WebInstall({ language }: { language: Language }) {
  const t = insightCopy[language];
  const [hidden, setHidden] = useState(() => installed || standalone());
  const [instructions, setInstructions] = useState(false);
  useEffect(() => {
    const update = () => setHidden(installed || standalone());
    window.addEventListener('appinstalled', update);
    displayMode.addEventListener('change', update);
    update();
    return () => {
      window.removeEventListener('appinstalled', update);
      displayMode.removeEventListener('change', update);
    };
  }, []);
  if (hidden) return null;

  async function install() {
    const prompt = deferredPrompt;
    if (!prompt) { setInstructions(value => !value); return; }
    deferredPrompt = undefined;
    try {
      if ((await prompt.prompt()).outcome === 'accepted') {
        installed = true;
        setHidden(true);
      }
    } catch { setInstructions(true); }
  }

  return <div className="web-install-help">
    <div className="data-actions">
      <button type="button" aria-expanded={instructions} aria-controls="web-install-guide" onClick={() => void install()}>{t.installHelp}</button>
    </div>
    <div id="web-install-guide" hidden={!instructions}>
      <p>{t.installFree}</p>
      <ul>
        <li>{t.installChrome}</li>
        <li>{t.installEdge}</li>
        <li>{t.installSafari}</li>
      </ul>
      <p>{t.installSafariData}</p>
      <p>{t.offlineHelp}</p>
    </div>
  </div>;
}
