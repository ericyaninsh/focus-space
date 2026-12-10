const { app, BrowserWindow, dialog, ipcMain, Menu, net, Notification, powerMonitor, protocol, screen, session, shell } = require('electron');
const { createExperience } = require('./experience.cjs');
const { createSurfaces } = require('./surfaces.cjs');
const { projection, intent } = require('./ipc-schema.cjs');
const { randomUUID } = require('node:crypto');
const { readFile, rename, stat, writeFile } = require('node:fs/promises');
const { mkdirSync, readFileSync, renameSync, writeFileSync } = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const mac = process.platform === 'darwin';
const origin = 'focus-space://app';
const home = origin + '/';
const webRoot = path.join(__dirname, 'web');
const maxBackupBytes = 20 * 1024 * 1024;
app.setName('Focus Space');
if (process.platform === 'win32') {
  app.setAppUserModelId('app.focusspace.desktop');
  app.setToastActivatorCLSID('6ad527e1-8311-4fa6-85ed-c25806376dbc');
}
const profileOverride = app.commandLine.getSwitchValue('user-data-dir');
const profile = path.isAbsolute(profileOverride) ? profileOverride : path.join(app.getPath('appData'), 'Focus Space');
mkdirSync(profile, { recursive: true, mode: 0o700 });
app.setPath('userData', profile);

protocol.registerSchemesAsPrivileged([{
  scheme: 'focus-space',
  privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true },
}]);

let window;
let quitting = false;
let saveBoundsTimer;
let language = 'en';
let lastNotification;
let pendingTransfer;
let pendingSettings = false;
let approvedQuit = false;
let quitPrompt;
let surfaces;
let experience;
let loadedMain = false;
let taskComposing = false;
const auxiliaryPartition = 'focus-space-auxiliary';

const labels = {
  en: {
    file: 'File', show: 'Show Focus Space', open: 'Open Focus Space', settings: 'Settings…', quit: 'Quit Focus Space',
    showMini: 'Show mini timer', hideMini: 'Hide mini timer',
    quitTitle: 'Quit Focus Space?', quitDetail: 'The timer will be restored when you reopen Focus Space. Completion reminders cannot be delivered while the app is quit.', import: 'Import Focus Space Data…', export: 'Export Focus Space Data…',
    replace: 'Replace desktop data?', replaceDetail: 'This will replace the current desktop settings, timer and history with the selected backup.',
    replaceButton: 'Replace Data', cancel: 'Cancel', error: 'The Focus Space data could not be transferred.',
    invalid: 'Choose a valid Focus Space version 1 JSON backup (up to 20 MB).',
    done: 'Focus Space data imported.', busy: 'Finish or end the current timer before restoring a backup.',
    csv: 'Export CSV',
  },
  'zh-CN': {
    file: '文件', show: '显示专注空间', open: '打开 Focus Space', settings: '设置…', quit: '退出 Focus Space',
    showMini: '显示悬浮计时器', hideMini: '隐藏悬浮计时器',
    quitTitle: '退出 Focus Space？', quitDetail: '再次打开 Focus Space 时会恢复计时。应用退出期间无法发送完成提醒。', import: '导入专注空间数据…', export: '导出专注空间数据…',
    replace: '替换桌面应用数据？', replaceDetail: '当前桌面应用的设置、计时器和历史记录将被所选备份替换。',
    replaceButton: '替换数据', cancel: '取消', error: '无法传输专注空间数据。',
    invalid: '请选择有效的专注空间版本 1 JSON 备份（最多 20 MB）。',
    done: '已导入专注空间数据。', busy: '请先完成或结束当前计时，再恢复备份。',
    csv: '导出 CSV',
  },
};

function loadBounds() {
  try {
    const bounds = JSON.parse(readFileSync(path.join(profile, 'window.json'), 'utf8'));
    if (![bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isSafeInteger)
      || bounds.width < 390 || bounds.height < 560 || bounds.width > 10000 || bounds.height > 10000) return {};
    const { workArea } = screen.getDisplayMatching(bounds);
    const width = Math.max(390, Math.min(bounds.width, workArea.width));
    const height = Math.max(560, Math.min(bounds.height, workArea.height));
    return {
      width, height,
      x: Math.max(workArea.x, Math.min(bounds.x, workArea.x + workArea.width - width)),
      y: Math.max(workArea.y, Math.min(bounds.y, workArea.y + workArea.height - height)),
    };
  } catch { return {}; }
}

function saveBounds() {
  clearTimeout(saveBoundsTimer);
  if (!window || window.isDestroyed() || window.isFullScreen() || window.isMinimized()) return;
  try {
    const target = path.join(profile, 'window.json');
    writeFileSync(target + '.tmp', JSON.stringify(window.getNormalBounds()), { mode: 0o600 });
    renameSync(target + '.tmp', target);
  } catch (error) { console.error('Could not save Focus Space window geometry.', error); }
}

function toggleMain() {
  if (window?.isVisible() && window.isFocused() && !window.isMinimized()) window.hide();
  else showWindow();
}

function showWindow() {
  if (quitting) return;
  surfaces?.setMainForeground(true);
  if (!window || window.isDestroyed()) createWindow();
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

function send(target, channel, ...args) {
  if (target && !target.isDestroyed() && !target.webContents.isDestroyed()) target.webContents.send(channel, ...args);
}

function makeWindow(surface, options) {
  const url = surface === 'main' ? home : home + '?surface=' + surface;
  const target = new BrowserWindow({
    title: 'Focus Space', backgroundColor: '#f7f6f0', show: false,
    ...(mac ? {} : { icon: path.join(__dirname, 'app-icon.png') }),
    ...options,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true,
      partition: surface === 'main' ? undefined : auxiliaryPartition,
      backgroundThrottling: surface !== 'main', autoplayPolicy: 'no-user-gesture-required',
    },
  });
  target.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  target.webContents.on('will-navigate', (event, destination) => { if (destination !== url) event.preventDefault(); });
  target.webContents.on('will-attach-webview', event => event.preventDefault());
  void target.loadURL(url).catch(error => console.error('Could not load Focus Space.', error));
  return target;
}

function updateShortcutSuspension() {
  experience?.setShortcutsSuspended(Boolean(taskComposing && window?.isFocused()));
}

function clearTaskComposition() {
  taskComposing = false;
  updateShortcutSuspension();
}

function ownerVisibility() {
  const visible = Boolean(window?.isVisible() && !window.isMinimized());
  send(window, 'focus-space:visibility', visible);
  if (loadedMain && !quitting) surfaces?.setMainForeground(visible && window.isFocused());
}

function openSettings() {
  if (!surfaces?.projection()) pendingSettings = true;
  showWindow();
  if (!pendingSettings) send(window, 'focus-space:settings');
}

function createWindow() {
  window = makeWindow('main', {
    width: 1120, height: 890, minWidth: 390, minHeight: 560, ...loadBounds(),
  });
  window.once('ready-to-show', () => {
    loadedMain = true;
    const login = mac && !profileOverride && app.getLoginItemSettings().wasOpenedAtLogin;
    if (!experience.get().prefs.menuOnly && !login) window.show();
    ownerVisibility();
  });
  for (const event of ['show', 'hide', 'minimize', 'restore']) window.on(event, ownerVisibility);
  for (const event of ['focus', 'blur']) {
    window.on(event, () => {
      updateShortcutSuspension();
      ownerVisibility();
    });
  }
  window.webContents.on('did-start-loading', clearTaskComposition);
  window.webContents.on('render-process-gone', clearTaskComposition);
  window.on('page-title-updated', event => event.preventDefault());
  for (const event of ['resize', 'move']) {
    window.on(event, () => {
      clearTimeout(saveBoundsTimer);
      saveBoundsTimer = setTimeout(saveBounds, 250);
    });
  }
  window.on('close', event => {
    saveBounds();
    if (!quitting) {
      event.preventDefault();
      const { keepRunning, menuBar } = experience.get().prefs;
      if (keepRunning && (mac || menuBar)) window.hide();
      else setImmediate(() => app.quit());
    }
  });
  window.on('closed', () => { window = undefined; if (!quitting) clearTaskComposition(); });
}

function isTrusted(event, target = window, url = home) {
  return Boolean(target && !target.isDestroyed() && event.sender === target.webContents
    && event.senderFrame?.url === url && event.senderFrame === target.webContents.mainFrame);
}

function requestQuit(event) {
  const state = surfaces?.projection()?.timer.status;
  if (!approvedQuit && (state === 'running' || state === 'paused')) {
    event.preventDefault();
    if (!quitPrompt) {
      surfaces.closePopup();
      const t = labels[language];
      const options = { type: 'warning', message: t.quitTitle, detail: t.quitDetail,
        buttons: [t.cancel, t.quit], defaultId: 0, cancelId: 0 };
      quitPrompt = (window?.isVisible() && !window.isMinimized()
        ? dialog.showMessageBox(window, options) : dialog.showMessageBox(options)).then(({ response }) => {
        if (response === 1) { approvedQuit = true; app.quit(); }
      }).catch(error => console.error('Could not show the quit confirmation.', error))
        .finally(() => { quitPrompt = undefined; });
    }
    return;
  }
  quitting = true;
  session.defaultSession.flushStorageData();
  experience?.stop();
  surfaces?.saveMiniPosition();
  saveBounds();
}

function transfer(operation, payload) {
  if (!window || pendingTransfer) return Promise.reject(new Error('A transfer is already in progress.'));
  return new Promise((resolve, reject) => {
    const id = randomUUID();
    const timeout = setTimeout(() => {
      pendingTransfer = undefined;
      reject(new Error('The application did not respond.'));
    }, 5000);
    pendingTransfer = { id, resolve, timeout };
    window.webContents.send('focus-space:transfer', id, operation, payload);
  });
}

function timerIsActive() {
  return ['running', 'paused'].includes(surfaces?.projection()?.timer.status);
}

async function transferFile(operation) {
  showWindow();
  const t = labels[language];
  const filters = [{ name: 'JSON', extensions: ['json'] }];
  try {
    if (operation === 'export') {
      const result = await dialog.showSaveDialog(window, { title: t.export, defaultPath: 'Focus Space Backup.json', filters });
      if (result.canceled || !result.filePath) return false;
      const data = await transfer('export');
      if (typeof data !== 'string' || Buffer.byteLength(data) > maxBackupBytes) throw new Error(t.invalid);
      await writeFile(result.filePath, data, { mode: 0o600 });
      return true;
    }
    if (timerIsActive()) throw new Error(t.busy);
    const result = await dialog.showOpenDialog(window, { title: t.import, properties: ['openFile'], filters });
    if (result.canceled || !result.filePaths.length) return false;
    const file = result.filePaths[0];
    const metadata = await stat(file);
    if (!metadata.isFile() || metadata.size > maxBackupBytes) throw new Error(t.invalid);
    const payload = await readFile(file, 'utf8');
    if (!await transfer('validate', payload)) throw new Error(t.invalid);
    const confirmation = await dialog.showMessageBox(window, {
      type: 'warning', message: t.replace, detail: t.replaceDetail, buttons: [t.cancel, t.replaceButton], defaultId: 0, cancelId: 0,
    });
    if (confirmation.response !== 1) return false;
    if (timerIsActive()) throw new Error(t.busy);
    const backup = await transfer('export');
    const savedBackup = path.join(profile, 'Before Import.json');
    await writeFile(savedBackup + '.tmp', backup, { mode: 0o600 });
    await rename(savedBackup + '.tmp', savedBackup);
    if (!await transfer('import', payload)) throw new Error(t.error);
    await dialog.showMessageBox(window, { type: 'info', message: t.done });
    return true;
  } catch (error) {
    await dialog.showMessageBox(window, { type: 'error', message: t.error,
      detail: [t.invalid, t.busy].includes(error.message) ? error.message : undefined });
    return false;
  }
}

function updateMenu() {
  const t = labels[language];
  const zh = language === 'zh-CN';
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Focus Space', submenu: [
      { role: 'about', label: language === 'en' ? 'About Focus Space' : '关于 Focus Space' },
      { type: 'separator' },
      { label: t.settings, accelerator: 'CommandOrControl+,', click: openSettings },
      { type: 'separator' },
      ...(mac ? [{ role: 'hide', label: language === 'en' ? 'Hide Focus Space' : '隐藏 Focus Space' },
      { role: 'hideOthers', label: language === 'en' ? 'Hide Others' : '隐藏其他应用' },
      { role: 'unhide', label: language === 'en' ? 'Show All' : '全部显示' }] : []),
      { type: 'separator' },
      { label: t.quit, accelerator: 'CommandOrControl+Q', click: () => app.quit() },
    ] },
    { label: t.file, submenu: [
      { label: t.show, accelerator: 'CommandOrControl+0', click: showWindow },
      { type: 'separator' },
      { label: t.import, click: () => void transferFile('import') },
      { label: t.export, click: () => void transferFile('export') },
      { type: 'separator' },
      { role: 'close', label: zh ? '关闭窗口' : 'Close Window' },
    ] },
    { label: zh ? '编辑' : 'Edit', submenu: [
      { role: 'undo', label: zh ? '撤销' : 'Undo' }, { role: 'redo', label: zh ? '重做' : 'Redo' },
      { type: 'separator' },
      { role: 'cut', label: zh ? '剪切' : 'Cut' }, { role: 'copy', label: zh ? '复制' : 'Copy' },
      { role: 'paste', label: zh ? '粘贴' : 'Paste' }, { role: 'selectAll', label: zh ? '全选' : 'Select All' },
    ] },
    { label: zh ? '窗口' : 'Window', submenu: [
      { role: 'minimize', label: zh ? '最小化' : 'Minimise' },
      ...(mac ? [{ role: 'zoom', label: zh ? '缩放' : 'Zoom' }] : []),
      { role: 'togglefullscreen', label: zh ? '切换全屏' : 'Toggle Full Screen' },
      { type: 'separator' }, ...(mac ? [{ role: 'front', label: zh ? '全部置于前台' : 'Bring All to Front' }] : []),
    ] },
  ]));
}

function serve(request) {
  const url = new URL(request.url);
  const permitted = url.pathname === '/' || /^\/assets\/[a-zA-Z0-9._-]+$/.test(url.pathname);
  if (request.method !== 'GET' || url.hostname !== 'app' || url.port || !permitted) return new Response(null, { status: 404 });
  const filename = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
  // The framework's file loader serves only the packaged Vite build.
  return net.fetch(pathToFileURL(path.join(webRoot, filename)).href).then(response => {
    if (filename !== 'index.html') return response;
    const headers = new Headers(response.headers);
    headers.set('content-security-policy',
      "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    return new Response(response.body, { status: response.status, headers });
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => { if (app.isReady()) showWindow(); });
  app.on('activate', () => { if (loadedMain) showWindow(); });
  app.on('before-quit', requestQuit);
  void app.whenReady().then(() => {
    protocol.handle('focus-space', serve);
    const auxiliarySession = session.fromPartition(auxiliaryPartition);
    auxiliarySession.protocol.handle('focus-space', serve);
    for (const profileSession of [session.defaultSession, auxiliarySession]) {
      profileSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
        (_details, callback) => callback({ cancel: true }));
      profileSession.setPermissionCheckHandler(() => false);
      profileSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    }
    ipcMain.on('focus-space:notify', (event, title, body) => {
      if (!isTrusted(event) || !Notification.isSupported() || typeof title !== 'string' || typeof body !== 'string'
        || title.length > 100 || body.length > 280) return;
      lastNotification = new Notification({ title, body, silent: true });
      lastNotification.on('click', showWindow);
      lastNotification.show();
    });
    surfaces = createSurfaces({ makeWindow, send, profile, controls: {
      labels: () => labels[language], open: showWindow, settings: openSettings, quit: () => app.quit(),
      mini: () => experience.toggleMini(),
    } });
    let dockHidden = false;
    experience = createExperience(profile, {
      timer() {
        const timer = surfaces.projection()?.timer;
        if (timer) send(window, 'focus-space:action', { type: 'primary', expected: { id: timer.id, status: timer.status } });
      },
      window: toggleMain,
      mini: () => experience.toggleMini(),
      changed(state) {
        surfaces.preferences(state);
        send(window, 'focus-space:preferences', state);
        if (mac && state.prefs.menuOnly !== dockHidden) {
          dockHidden = state.prefs.menuOnly;
          if (dockHidden) app.dock.hide();
          else void app.dock.show().catch(error => console.error('Could not restore the Dock icon.', error));
        }
      },
    });
    const surfaceWindow = event => {
      if (isTrusted(event, surfaces.popup() ?? null, home + '?surface=popover')) return surfaces.popup();
      if (isTrusted(event, surfaces.mini() ?? null, home + '?surface=mini')) return surfaces.mini();
    };
    ipcMain.on('focus-space:publish', (event, value) => {
      if (!isTrusted(event)) return;
      const next = projection(value);
      if (!next) return;
      if (language !== next.language) { language = next.language; updateMenu(); }
      surfaces.update(next);
      if (pendingSettings) {
        pendingSettings = false;
        send(window, 'focus-space:settings');
      }
    });
    ipcMain.on('focus-space:task-composition', (event, active) => {
      if (!isTrusted(event) || typeof active !== 'boolean' || quitting) return;
      taskComposing = active;
      updateShortcutSuspension();
    });
    ipcMain.on('focus-space:owner-ready', event => { if (isTrusted(event)) ownerVisibility(); });
    ipcMain.on('focus-space:subscribe', event => {
      const target = surfaceWindow(event);
      if (target) {
        send(target, 'focus-space:projection', surfaces.projection());
        send(target, 'focus-space:preferences', experience.get());
      }
    });
    ipcMain.handle('focus-space:data-file', async (event, operation, contents) => {
      if (!isTrusted(event)) return false;
      if (operation === 'folder') return !(await shell.openPath(profile));
      if (operation === 'backup' || operation === 'restore') return transferFile(operation === 'backup' ? 'export' : 'import');
      if (operation !== 'csv' || typeof contents !== 'string' || Buffer.byteLength(contents) > maxBackupBytes) {
        throw new Error('Invalid export request');
      }
      const result = await dialog.showSaveDialog(window, {
        title: labels[language].csv, defaultPath: 'Focus Space Sessions.csv',
        filters: [{ name: 'CSV', extensions: ['csv'] }],
      });
      if (result.canceled || !result.filePath) return false;
      await writeFile(result.filePath, contents, { mode: 0o600 });
      return true;
    });
    ipcMain.handle('focus-space:get-preferences', event => isTrusted(event) ? experience.get() : undefined);
    ipcMain.handle('focus-space:save-preferences', (event, value) =>
      isTrusted(event) ? experience.save(value) : { error: 'desktopSaveFailed' });
    ipcMain.on('focus-space:intent', (event, input) => {
      const target = surfaceWindow(event);
      if (!target || (target === surfaces.mini() && input?.type !== 'primary')) return;
      const action = intent(input, surfaces.projection()?.timer);
      if (action) send(window, 'focus-space:action', action);
    });
    ipcMain.on('focus-space:resize', (event, height) => {
      if (surfaceWindow(event) === surfaces.popup() && surfaces.popup()) surfaces.resizePopup(height);
    });
    ipcMain.on('focus-space:command', (event, command) => {
      const target = surfaceWindow(event);
      if (!target) return;
      if (command === 'mini') experience.toggleMini();
      if (target === surfaces.mini() && command === 'open' && !quitting) {
        app.focus({ steal: true });
        showWindow();
        return;
      }
      if (target !== surfaces.popup() || !['open', 'settings', 'quit', 'dismiss'].includes(command)) return;
      surfaces.closePopup();
      if (command === 'open') showWindow();
      if (command === 'settings') openSettings();
      if (command === 'quit') app.quit();
    });
    for (const event of ['display-added', 'display-removed', 'display-metrics-changed']) {
      screen.on(event, () => surfaces.displayChanged());
    }
    ipcMain.on('focus-space:transfer-result', (event, id, result) => {
      if (!isTrusted(event) || pendingTransfer?.id !== id || !['string', 'boolean'].includes(typeof result)) return;
      clearTimeout(pendingTransfer.timeout);
      pendingTransfer.resolve(result);
      pendingTransfer = undefined;
    });
    powerMonitor.on('resume', () => {
      send(window, 'focus-space:wake');
      surfaces.update(surfaces.projection());
    });
    updateMenu();
    if (!window) createWindow();
    experience.start();
  });
}
