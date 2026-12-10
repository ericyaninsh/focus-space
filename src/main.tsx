import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource-variable/noto-sans-sc';
import './style.css';

const surface = new URLSearchParams(location.search).get('surface');
const root = createRoot(document.getElementById('root')!);
if (window.focusSpaceCompact && (surface === 'popover' || surface === 'mini')) {
  void import('./compact').then(({ DesktopSurface }) => root.render(<DesktopSurface surface={surface} />));
} else {
  void import('./dashboard').then(({ App }) => root.render(<App />));
}
