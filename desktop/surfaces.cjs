const { BrowserWindow, Menu, nativeImage, screen, Tray } = require('electron');
const path = require('node:path');
const { readFileSync, renameSync, writeFileSync } = require('node:fs');

const mac = process.platform === 'darwin';
const panelOptions = mac ? { type: 'panel' } : {};
const miniSize = { width: 222, height: 82 };
const initialSize = { width: 306, height: 432 };
const trayImages = {};
const toSeconds = ms => Math.ceil(Math.max(0, ms) / 1000);
function clock(ms) {
  const seconds = toSeconds(ms);
  return [Math.floor(seconds / 60), seconds % 60].map(value => String(value).padStart(2, '0')).join(':');
}

function bound(value, min, max) { return Math.max(min, Math.min(value, max)); }

function popoverBounds(anchor, size = initialSize) {
  const display = anchor ? screen.getDisplayMatching(anchor) : screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const area = display.workArea;
  const centre = anchor?.width ? anchor.x + anchor.width / 2 : screen.getCursorScreenPoint().x;
  const width = Math.min(size.width, area.width - 12);
  const height = Math.min(size.height, area.height - 12);
  const bottom = anchor?.height ? anchor.y + anchor.height : area.y;
  return {
    width, height,
    x: bound(Math.round(centre - width / 2), area.x + 6, area.x + area.width - width - 6),
    y: bound(bottom + 5, area.y + 4, area.y + area.height - height - 6),
  };
}

function createSurfaces({ makeWindow, send, controls, profile }) {
  let tray;
  let mini;
  let miniMove;
  let miniShow;
  let miniReady = false;
  let mainForeground = true;
  let desktopPreferences;
  const miniFile = path.join(profile, 'mini-window.json');
  let popup;
  let anchor;
  let current;
  let refresh;
  let lastIcon;
  let lastTitle;
  let suppressClickUntil = 0;
  let popupSize = initialSize;

  function drawTray() {
    clearTimeout(refresh);
    if (!tray) return;
    const timer = current?.timer;
    const active = timer?.status === 'running' || timer?.status === 'paused';
    const icon = timer?.status === 'paused' ? 'Pause' : active && timer.mode === 'break' ? 'Rest' : 'Timer';
    const remaining = timer?.status === 'running'
      ? Math.max(0, Math.min(timer.remaining, timer.deadline - Date.now())) : timer?.remaining;
    const title = active ? clock(remaining) : '';
    if (icon !== lastIcon) { tray.setImage(trayImages[icon]); lastIcon = icon; }
    if (title !== lastTitle) {
      if (mac) tray.setTitle(title, { fontType: 'monospacedDigit' });
      lastTitle = title;
    }
    const label = controls.labels().open;
    tray.setToolTip(mac || !title ? label : label + ' · ' + title);
    if (timer?.status === 'running' && remaining > 0) {
      refresh = setTimeout(drawTray, (remaining % 1000 || 1000) + 5);
    }
  }

  function closePopup(suppressClick = false) {
    if (suppressClick) suppressClickUntil = Date.now() + 210;
    if (popup?.isVisible()) popup.hide();
  }

  function nativeMenu() {
    const t = controls.labels();
    tray?.popUpContextMenu(Menu.buildFromTemplate([
      { label: t.open, click: controls.open },
      { label: t.settings, click: controls.settings },
      { label: desktopPreferences?.prefs.mini ? t.hideMini : t.showMini, click: controls.mini },
      { type: 'separator' },
      { label: t.quit, click: controls.quit },
    ]));
  }

  function togglePopup(bounds) {
    if (popup?.isVisible()) { closePopup(); return; }
    if (Date.now() < suppressClickUntil) return;
    anchor = bounds?.width ? bounds : tray?.getBounds();
    try {
      if (!popup) {
        popup = makeWindow('popover', {
          ...popoverBounds(anchor), frame: false, resizable: false, minimizable: false, maximizable: false,
          fullscreenable: false, skipTaskbar: true, alwaysOnTop: true, ...panelOptions,
        });
        popup.on('blur', () => { if (popup?.isVisible()) closePopup(true); });
        popup.on('closed', () => { popup = undefined; popupSize = initialSize; });
        popup.webContents.on('before-input-event', (event, input) => {
          if (input.type === 'keyDown' && input.key === 'Escape' && !input.isAutoRepeat) {
            // A confirmation inside the popover gets the first Escape in the renderer.
            if (!popup.webContents.isFocused()) { event.preventDefault(); closePopup(); }
          }
        });
      }
      popup.setBounds(popoverBounds(anchor, popupSize));
      popup.show();
      send(popup, 'focus-space:projection', current);
      send(popup, 'focus-space:shown');
    } catch (error) {
      console.error('Could not open the Focus Space popover.', error);
      nativeMenu();
    }
  }

  function setTray(enabled) {
    if (!enabled) {
      closePopup();
      clearTimeout(refresh);
      tray?.destroy();
      tray = undefined;
      return;
    }
    if (tray) return;
    for (const kind of ['Timer', 'Pause', 'Rest']) {
      const image = nativeImage.createFromPath(mac ? path.join(__dirname, 'status-icons', kind + 'Template.png') : path.join(__dirname, 'app-icon.png'));
      if (mac) image.setTemplateImage(true);
      trayImages[kind] = mac ? image : image.resize({ width: 24 });
    }
    tray = new Tray(trayImages.Timer);
    if (mac) tray.setIgnoreDoubleClickEvents(true);
    tray.on('click', (_event, bounds) => togglePopup(bounds));
    tray.on('right-click', () => { closePopup(); nativeMenu(); });
    lastIcon = lastTitle = undefined;
    drawTray();
  }

  function placeMini(position) {
    const primary = screen.getPrimaryDisplay().workArea;
    const hasPosition = Number.isSafeInteger(position?.x) && Number.isSafeInteger(position?.y);
    const { workArea } = hasPosition ? screen.getDisplayMatching({ ...miniSize, x: position.x, y: position.y })
      : { workArea: primary };
    return {
      ...miniSize,
      x: bound(hasPosition ? position.x : workArea.x + workArea.width - miniSize.width - 24,
        workArea.x, workArea.x + workArea.width - miniSize.width),
      y: bound(hasPosition ? position.y : workArea.y + 20, workArea.y, workArea.y + workArea.height - miniSize.height),
    };
  }

  function saveMiniPosition() {
    clearTimeout(miniMove);
    if (!mini || mini.isDestroyed()) return;
    try {
      writeFileSync(miniFile + '.tmp', JSON.stringify(mini.getBounds()), { mode: 0o600 });
      renameSync(miniFile + '.tmp', miniFile);
    } catch (error) { console.error('Could not save the floating timer position.', error); }
  }

  function updateMiniVisibility() {
    clearTimeout(miniShow);
    if (!mini || !miniReady || mini.isDestroyed()) return;
    if (mainForeground) {
      if (mini.isVisible()) mini.hide();
    } else if (!mini.isVisible()) {
      // Focus can pass briefly through no window during a restore.
      miniShow = setTimeout(() => {
        if (!mainForeground && miniReady && mini && !mini.isDestroyed()) mini.showInactive();
      }, 100);
    }
  }

  function setMini(enabled) {
    if (!enabled) {
      clearTimeout(miniShow);
      if (mini) { saveMiniPosition(); mini.destroy(); }
      return;
    }
    if (mini) return;
    let position;
    try { position = JSON.parse(readFileSync(miniFile, 'utf8')); } catch {}
    mini = makeWindow('mini', {
      ...placeMini(position), frame: false, resizable: false, minimizable: false, maximizable: false,
      fullscreenable: false, skipTaskbar: true, alwaysOnTop: true, focusable: false, ...(mac ? { acceptFirstMouse: true } : {}), ...panelOptions,
    });
    const target = mini;
    target.setAlwaysOnTop(true, 'floating');
    if (mac) target.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
    target.once('ready-to-show', () => {
      if (mini !== target || target.isDestroyed()) return;
      miniReady = true;
      updateMiniVisibility();
    });
    target.on('move', () => { clearTimeout(miniMove); miniMove = setTimeout(saveMiniPosition, 250); });
    target.on('closed', () => {
      clearTimeout(miniMove);
      clearTimeout(miniShow);
      miniReady = false;
      mini = undefined;
    });
  }

  return {
    setTray,
    closePopup,
    popup: () => popup,
    mini: () => mini,
    setMainForeground(foreground) {
      if (mainForeground === foreground) return;
      mainForeground = foreground;
      updateMiniVisibility();
    },
    saveMiniPosition,
    preferences(state) {
      desktopPreferences = state;
      setTray(state.prefs.menuBar);
      setMini(state.prefs.mini);
      send(popup, 'focus-space:preferences', state);
      send(mini, 'focus-space:preferences', state);
    },
    projection: () => current,
    update(projection) {
      current = projection;
      drawTray();
      send(popup, 'focus-space:projection', current);
      send(mini, 'focus-space:projection', current);
    },
    resizePopup(height) {
      if (!Number.isFinite(height) || !popup) return;
      popupSize = { width: initialSize.width, height: bound(Math.ceil(height), 296, 480) };
      if (popup.isVisible()) popup.setBounds(popoverBounds(anchor, popupSize));
    },
    displayChanged() {
      if (popup?.isVisible()) popup.setBounds(popoverBounds(anchor, popupSize));
      if (mini && !mini.isDestroyed()) mini.setBounds(placeMini(mini.getBounds()));
    },
  };
}

module.exports = { createSurfaces };
