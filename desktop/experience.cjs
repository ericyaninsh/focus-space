const { app, globalShortcut } = require('electron');
const { readFileSync, renameSync, writeFileSync } = require('node:fs');
const path = require('node:path');

const mac = process.platform === 'darwin';
const actions = ['timer', 'window', 'mini'];
const defaults = {
  menuBar: true, keepRunning: true, mini: false, menuOnly: false, login: false, hotkeys: false,
  keys: { timer: 'Control+Alt+T', window: 'Control+Alt+F', mini: 'Control+Alt+M' },
};
const switches = ['menuBar', 'keepRunning', 'mini', 'menuOnly', 'login', 'hotkeys'];

function readPreferences(filename) {
  let stored;
  try { stored = JSON.parse(readFileSync(filename, 'utf8')); } catch { return defaults; }
  return validate(stored) || defaults;
}

function validate(value) {
  if (switches.some(name => typeof value?.[name] !== 'boolean')) return;
  if (actions.some(name => typeof value.keys?.[name] !== 'string' || !/^Control\+Alt\+(?:Shift\+)?[A-Z]$/.test(value.keys[name]))) return;
  if (value.hotkeys && new Set(actions.map(name => value.keys[name])).size !== actions.length) return;
  return {
    menuBar: value.menuBar || (mac && value.menuOnly), keepRunning: value.keepRunning, mini: value.mini,
    menuOnly: mac && value.menuOnly, login: mac && value.login, hotkeys: value.hotkeys,
    keys: Object.fromEntries(actions.map(name => [name, value.keys[name]])),
  };
}

function createExperience(profile, callbacks) {
  const filename = path.join(profile, 'desktop.json');
  let current = readPreferences(filename);
  let problem;
  let shortcutsSuspended = false;

  function register(prefs) {
    globalShortcut.unregisterAll();
    if (!prefs.hotkeys || shortcutsSuspended) return true;
    try {
      if (actions.every(name => globalShortcut.register(prefs.keys[name], () => { if (!shortcutsSuspended) callbacks[name](); }))) return true;
    } catch {}
    globalShortcut.unregisterAll();
    return false;
  }

  function get() { return { prefs: current, problem }; }

  function restore(prefs) {
    if (!register(prefs)) problem = 'shortcutUnavailable';
  }

  function save(value) {
    const next = validate(value);
    if (!next) return { error: 'shortcutInvalid' };
    const original = current;
    const changeKeys = next.hotkeys !== original.hotkeys || actions.some(name => next.keys[name] !== original.keys[name]) || Boolean(problem);
    if (changeKeys && !register(next)) {
      restore(original);
      return { error: 'shortcutUnavailable' };
    }
    try {
      if (next.login !== original.login) {
        app.setLoginItemSettings({ openAtLogin: next.login });
        if (app.getLoginItemSettings().openAtLogin !== next.login) {
          app.setLoginItemSettings({ openAtLogin: original.login });
          if (changeKeys) restore(original);
          return { error: 'loginUnavailable' };
        }
      }
      writeFileSync(filename + '.tmp', JSON.stringify(next), { mode: 0o600 });
      renameSync(filename + '.tmp', filename);
    } catch (error) {
      console.error('Could not update Focus Space desktop settings.', error);
      if (changeKeys) restore(original);
      if (next.login !== original.login) {
        try { app.setLoginItemSettings({ openAtLogin: original.login }); } catch {}
      }
      return { error: 'desktopSaveFailed' };
    }
    current = next;
    problem = undefined;
    callbacks.changed(get());
    return {};
  }

  return {
    get, save,
    start() {
      restore(current);
      callbacks.changed(get());
    },
    setShortcutsSuspended(suspended) {
      if (shortcutsSuspended === suspended) return;
      shortcutsSuspended = suspended;
      if (!current.hotkeys) return;
      if (suspended) globalShortcut.unregisterAll();
      else {
        problem = undefined;
        restore(current);
      }
    },
    stop() { globalShortcut.unregisterAll(); },
    toggleMini() { return save({ ...current, mini: !current.mini }); },
  };
}

module.exports = { createExperience };
