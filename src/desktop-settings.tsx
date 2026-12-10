import { Switch } from './components';
import type { DesktopProblem, Preferences, Shortcut } from './desktop';
import type { Locale } from './locale';

const toggles = ['menuBar', 'keepRunning', 'mini', 'menuOnly', 'login', 'hotkeys'] as const;
const shortcuts: { action: Shortcut; label: 'hotkeyTimer' | 'hotkeyWindow' | 'hotkeyMini' }[] = [
  { action: 'timer', label: 'hotkeyTimer' }, { action: 'window', label: 'hotkeyWindow' }, { action: 'mini', label: 'hotkeyMini' },
];

function showShortcut(value: string) {
  return value.replace('Control+Alt+', '⌃⌥').replace('Shift+', '⇧');
}

export function DesktopSettings({ t, value, change, error }: {
  t: Locale; value: Preferences; change(value: Preferences): void; error?: DesktopProblem;
}) {
  return <section className="settings-section desktop-settings">
    <h3 className="eyebrow">{t.desktopExperience}</h3>
    {toggles.map(key => <Switch key={key} label={t[key]} hint={t[`${key}Hint`]} value={value[key]}
      disabled={key === 'menuBar' && value.menuOnly} tap={() => change({
        ...value, [key]: !value[key],
        ...(key === 'menuOnly' && !value.menuOnly ? { menuBar: true } : {}),
      })} />)}
    {value.hotkeys && <div className="shortcut-fields">
      <p id="shortcut-hint">{t.shortcutHint}</p>
      {shortcuts.map(({ action, label }) => <label className="custom-field" key={action}>
        {t[label]}
        <input readOnly value={showShortcut(value.keys[action])} aria-describedby="shortcut-hint"
          onKeyDown={event => {
            if (!event.ctrlKey || !event.altKey || event.metaKey || !/^Key[A-Z]$/.test(event.code)) return;
            event.preventDefault();
            event.stopPropagation();
            const key = 'Control+Alt+' + (event.shiftKey ? 'Shift+' : '') + event.code.slice(-1);
            change({ ...value, keys: { ...value.keys, [action]: key } });
          }} />
      </label>)}
    </div>}
    {error && <p className="error" role="alert">{t[error]}</p>}
  </section>;
}
