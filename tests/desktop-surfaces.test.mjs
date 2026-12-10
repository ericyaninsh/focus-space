import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { _electron as electron } from 'playwright';

const bundle = path.resolve(process.env.FOCUS_SPACE_TEST_APP || 'outputs/Focus Space 1.3.0/Focus Space.app');
const button = (page, name) => page.getByRole('button', { name, exact: true });

async function eventually(check, timeout = 5000) {
  const expiry = Date.now() + timeout;
  while (!await check()) {
    if (Date.now() >= expiry) throw new Error('Expected the native window or status item to update.');
    await new Promise(resolve => setTimeout(resolve, 45));
  }
}

test('native tray, personalised popover and hidden owner use the same timer', { timeout: 45_000 }, async t => {
  const profile = await mkdtemp(path.resolve('work/surfaces-test-'));
  const app = await electron.launch({
    executablePath: path.join(bundle, 'Contents/MacOS/Focus Space'),
    args: [`--user-data-dir=${profile}`],
  });
  try {
    const main = await app.firstWindow();
    const errors = [];
    main.on('pageerror', error => errors.push(error.message));
    await button(main, 'Start focus').waitFor();

    const seed = await app.evaluate(({ Tray, dialog }) => {
      const title = Tray.prototype.setTitle;
      const setImage = Tray.prototype.setImage;
      globalThis.focusSpaceTest = { titles: [], images: [], quitPrompts: [], quitReply: 0 };
      const test = globalThis.focusSpaceTest;
      Tray.prototype.setTitle = function (value, options) {
        test.tray = this;
        test.titles.push(value);
        return title.call(this, value, options);
      };
      Tray.prototype.setImage = function (image) {
        test.images.push({ template: image.isTemplateImage(), size: image.getSize() });
        return setImage.call(this, image);
      };
      dialog.showMessageBox = async (...args) => {
        const options = args.at(-1);
        test.quitPrompts.push(options.message);
        return { response: test.quitReply };
      };
      return true;
    });
    assert.equal(seed, true);

    await button(main, 'Start focus').click();
    await button(main, 'Pause').waitFor();
    const title = () => app.evaluate(() => globalThis.focusSpaceTest.titles.at(-1));
    await eventually(async () => /^\d\d:\d\d$/.test(await title()));
    const firstTitle = await title();
    await eventually(async () => await title() !== firstTitle);

    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
    const openStatusItem = () => app.evaluate(() => {
      const tray = globalThis.focusSpaceTest.tray;
      tray.emit('click', {}, tray.getBounds());
    });
    const [popup] = await Promise.all([app.waitForEvent('window'), openStatusItem()]);
    popup.on('pageerror', error => errors.push(error.message));
    await button(popup, 'Pause').waitFor();
    assert.equal(await popup.evaluate(() => typeof window.focusSpaceDesktop), 'undefined');
    assert.equal(await popup.evaluate(() => !!window.focusSpaceCompact), true);
    assert.equal(await popup.evaluate(() => localStorage.getItem('focus-space.v1') === null), true);
    assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(window =>
      !window.webContents.getURL().includes('surface=')).isVisible()), false);

    await button(popup, 'Pause').click();
    await button(main, 'Resume').waitFor();
    await button(popup, 'Resume').waitFor();
    await eventually(async () => await popup.getByRole('timer').textContent() === await main.getByRole('timer').textContent());
    await button(popup, 'Resume').click();
    await button(main, 'Pause').waitFor();
    await button(popup, 'Reset').click();
    await popup.getByRole('alertdialog').waitFor();
    await popup.getByRole('alertdialog').getByRole('button', { name: 'Reset', exact: true }).click();
    await button(popup, 'Start focus').waitFor();
    await button(main, 'Start focus').waitFor();

    await button(popup, 'Break').click();
    await button(popup, 'Start break').click();
    await button(main, 'Pause').waitFor();
    await button(popup, 'Skip break').click();
    await button(popup, 'Start focus').waitFor();
    await button(main, 'Start focus').waitFor();

    await openStatusItem();
    const popupVisible = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(window =>
      window.webContents.getURL().endsWith('surface=popover')).isVisible());
    await eventually(async () => !await popupVisible());
    await new Promise(resolve => setTimeout(resolve, 250));
    await openStatusItem();
    await eventually(popupVisible);
    await popup.keyboard.press('Escape');
    await eventually(async () => !await popupVisible());
    await new Promise(resolve => setTimeout(resolve, 250));
    await openStatusItem();
    await button(popup, 'Open Focus Space').click();
    await eventually(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(window =>
      !window.webContents.getURL().includes('surface=')).isVisible()));
    await button(main, '中文').click();
    await button(main, '开始专注').click();
    await button(main, '暂停').waitFor();
    await new Promise(resolve => setTimeout(resolve, 250));
    await openStatusItem();
    await button(popup, '暂停').waitFor();
    await button(popup, '退出 Focus Space').click();
    await eventually(() => app.evaluate(() => globalThis.focusSpaceTest.quitPrompts.at(-1) === '退出 Focus Space？'));
    assert.ok(await main.getByRole('timer').textContent());

    const templates = await app.evaluate(() => globalThis.focusSpaceTest.images);
    assert.ok(templates.length >= 3 && templates.every(icon => icon.template && icon.size.width > 0));
    assert.deepEqual(errors, []);
    t.diagnostic('The real native Tray used nonempty template assets. Clicks were exercised through its Electron click event.');
  } finally {
    await app.evaluate(() => { if (globalThis.focusSpaceTest) globalThis.focusSpaceTest.quitReply = 1; }).catch(() => {});
    await app.close();
    await rm(profile, { recursive: true, force: true });
  }
});

test('desktop preferences, mini timer, Dock visibility and shortcuts in the packaged app', {
  timeout: 60_000,
  skip: process.env.CI === 'true' && 'Requires an interactive macOS desktop and repeatable window focus.',
}, async t => {
  const profile = await mkdtemp(path.resolve('work/desktop-options-'));
  const app = await electron.launch({
    executablePath: path.join(bundle, 'Contents/MacOS/Focus Space'),
    args: [`--user-data-dir=${profile}`],
  });
  try {
    const main = await app.firstWindow();
    await button(main, 'Start focus').waitFor();
    const select = main.getByLabel('Category', { exact: true });
    await select.selectOption('work');
    assert.deepEqual(await select.evaluate(el => ({
      appearance: getComputedStyle(el).appearance,
      arrowInset: getComputedStyle(el.parentElement, '::after').insetInlineEnd,
      clickable: getComputedStyle(el.parentElement, '::after').pointerEvents,
    })), { appearance: 'none', arrowInset: '14px', clickable: 'none' });
    await select.selectOption('');
    await app.evaluate(({ app, dialog, globalShortcut, Tray }) => {
      const register = globalShortcut.register;
      const setToolTip = Tray.prototype.setToolTip;
      const test = globalThis.focusOptionsTest = { login: false, callbacks: {}, loginChanges: [], quitCalls: 0 };
      globalShortcut.register = (key, callback) => {
        if (key === 'Control+Alt+Z') return false;
        test.callbacks[key] = callback;
        return register.call(globalShortcut, key, callback);
      };
      Tray.prototype.setToolTip = function (...args) {
        test.tray = this;
        return setToolTip.apply(this, args);
      };
      app.setLoginItemSettings = settings => {
        test.login = settings.openAtLogin;
        test.loginChanges.push(test.login);
      };
      app.getLoginItemSettings = () => ({ openAtLogin: test.login, wasOpenedAtLogin: false });
      dialog.showMessageBox = async () => { test.quitCalls++; return { response: 0 }; };
    });

    const showSettings = () => button(main, 'Settings').click();
    const settings = main.getByRole('dialog');
    const option = name => settings.getByRole('switch', { name, exact: true });
    await showSettings();
    for (const name of ['Floating mini timer', 'Menu bar only', 'Launch at login', 'Global keyboard shortcuts']) {
      assert.equal(await option(name).getAttribute('aria-checked'), 'false');
    }
    for (const name of ['Show timer in menu bar', 'Keep running when window is closed']) {
      assert.equal(await option(name).getAttribute('aria-checked'), 'true');
    }
    assert.equal(await app.evaluate(({ globalShortcut }) => globalShortcut.isRegistered('Control+Alt+T')), false);

    await settings.getByRole('switch', { name: 'Desktop notifications', exact: true }).click();
    await option('Floating mini timer').click();
    await option('Menu bar only').click();
    assert.equal(await option('Show timer in menu bar').isDisabled(), true);
    await option('Launch at login').click();
    await option('Global keyboard shortcuts').click();
    const hotkey = settings.getByLabel('Start, pause or resume');
    await hotkey.press('Control+Alt+Z');
    await button(settings, 'Save').click();
    await settings.getByRole('alert').getByText('One of these shortcuts is unavailable. Choose another combination.').waitFor();
    assert.equal(await app.evaluate(({ globalShortcut }) => globalShortcut.isRegistered('Control+Alt+Z')), false);
    await hotkey.press('Control+Alt+Shift+Y');

    const [mini] = await Promise.all([app.waitForEvent('window'), button(settings, 'Save').click()]);
    await button(mini, 'Start focus').waitFor();
    const miniVisible = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(w =>
      w.webContents.getURL().endsWith('surface=mini'))?.isVisible() ?? false);
    const mainForeground = () => app.evaluate(({ BrowserWindow }) => {
      const main = BrowserWindow.getAllWindows().find(w => w.webContents.getURL() === 'focus-space://app/');
      return main && main.isVisible() && main.isFocused() && !main.isMinimized();
    });
    await app.evaluate(({ app, BrowserWindow }) => {
      app.focus({ steal: true });
      BrowserWindow.getAllWindows().find(w => w.webContents.getURL() === 'focus-space://app/').focus();
    });
    await eventually(mainForeground);
    await eventually(async () => !await miniVisible());
    assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(w =>
      w.webContents.getURL().endsWith('surface=mini')).isAlwaysOnTop()), true);
    assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(w =>
      w.webContents.getURL().endsWith('surface=mini')).isFocused()), false);
    await eventually(async () => !await app.evaluate(({ app }) => app.dock.isVisible()));
    assert.equal(await app.evaluate(({ globalShortcut }) => globalShortcut.isRegistered('Control+Alt+Shift+Y')), true);
    assert.deepEqual(await app.evaluate(() => globalThis.focusOptionsTest.loginChanges), [true]);
    assert.equal(await main.evaluate(() => JSON.parse(localStorage.getItem('focus-space.v1'))?.timer.status ?? 'ready'), 'ready');

    await app.evaluate(() => globalThis.focusOptionsTest.callbacks['Control+Alt+Shift+Y']());
    await button(main, 'Pause').waitFor();
    await main.getByRole('timer').getByText('49:59').waitFor();
    const deadline = await main.evaluate(() => JSON.parse(localStorage.getItem('focus-space.v1')).timer.deadline);
    await app.evaluate(({ BrowserWindow }) => {
      const other = new BrowserWindow({ width: 250, height: 140 });
      globalThis.focusOptionsTest.other = other;
      other.show();
      other.focus();
    });
    await eventually(miniVisible);
    await button(mini, 'Open Focus Space').click();
    await eventually(mainForeground);
    await eventually(async () => !await miniVisible());
    assert.equal(await main.evaluate(() => JSON.parse(localStorage.getItem('focus-space.v1')).timer.deadline), deadline);
    await app.evaluate(() => { globalThis.focusOptionsTest.other.destroy(); });
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows().find(w => w.webContents.getURL() === 'focus-space://app/').minimize();
    });
    await eventually(miniVisible);
    await button(mini, 'Open Focus Space').click();
    await eventually(mainForeground);
    await eventually(async () => !await miniVisible());
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows().find(w => w.webContents.getURL() === 'focus-space://app/').blur();
    });
    await eventually(miniVisible);
    await button(mini, 'Pause').click();
    await button(main, 'Resume').waitFor();
    await button(mini, 'Resume').waitFor();
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(w =>
      w.webContents.getURL().endsWith('surface=mini')).setPosition(130, 140));
    await mini.evaluate(() => document.fonts.ready);

    const toggleTray = () => app.evaluate(() => {
      const tray = globalThis.focusOptionsTest.tray;
      tray.emit('click', {}, tray.getBounds());
    });
    const [popup] = await Promise.all([app.waitForEvent('window'), toggleTray()]);
    await button(popup, 'Resume').waitFor();
    await button(popup, 'Hide mini timer').waitFor();
    await popup.evaluate(() => document.fonts.ready);
    await popup.waitForFunction(() => document.documentElement.scrollHeight <= innerHeight);
    const previewDir = process.env.FOCUS_SPACE_PREVIEW_DIR;
    if (previewDir) {
      const { mkdir } = await import('node:fs/promises');
      await mkdir(previewDir, { recursive: true });
      await popup.locator('main').screenshot({ path: path.join(previewDir, 'Menu bar popover.png') });
      await mini.locator('main').screenshot({ path: path.join(previewDir, 'Floating mini timer.png') });
    }

    await button(popup, 'Resume').click();
    await button(mini, 'Pause').waitFor();
    await button(popup, 'Hide mini timer').click();
    await button(popup, 'Show mini timer').waitFor();
    await button(main, 'Pause').waitFor();
    const [reopenedMini] = await Promise.all([app.waitForEvent('window'), button(popup, 'Show mini timer').click()]);
    await button(reopenedMini, 'Pause').waitFor();
    await eventually(miniVisible);
    await app.evaluate(({ Notification }) => {
      const show = Notification.prototype.show;
      globalThis.focusOptionsTest.completions = 0;
      Notification.prototype.show = function () {
        globalThis.focusOptionsTest.completions++;
        return show.call(this);
      };
    });
    await main.clock.install();
    const timeToDeadline = await main.evaluate(() =>
      JSON.parse(localStorage.getItem('focus-space.v1')).timer.deadline - Date.now());
    await main.clock.fastForward(timeToDeadline + 350);
    await popup.getByText('Resting quietly').waitFor();
    await main.getByText('Resting quietly').waitFor();
    assert.equal(await reopenedMini.locator('.mini-reading .eyebrow').textContent(), 'Break');
    assert.equal(await main.evaluate(() => JSON.parse(localStorage.getItem('focus-space.v1')).history.length), 1);
    assert.equal(await app.evaluate(() => globalThis.focusOptionsTest.completions), 1);
    assert.deepEqual(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(w =>
      w.webContents.getURL().endsWith('surface=mini')).getPosition()), [130, 140]);
    await button(reopenedMini, 'Close mini timer').click();
    await button(popup, 'Show mini timer').waitFor();
    await button(main, 'Pause').waitFor();

    await button(popup, 'Settings').click();
    await option('Menu bar only').click();
    await option('Show timer in menu bar').click();
    await option('Launch at login').click();
    await option('Global keyboard shortcuts').click();
    await option('Keep running when window is closed').click();
    await button(settings, 'Save').click();
    await settings.waitFor({ state: 'hidden' });
    await eventually(() => app.evaluate(({ app }) => app.dock.isVisible()));
    assert.equal(await app.evaluate(({ globalShortcut }) => globalShortcut.isRegistered('Control+Alt+Shift+Y')), false);
    assert.deepEqual(await app.evaluate(() => globalThis.focusOptionsTest.loginChanges), [true, false]);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(w =>
      !w.webContents.getURL().includes('surface=')).close());
    await eventually(() => app.evaluate(() => globalThis.focusOptionsTest.quitCalls > 0));
    await button(main, 'Pause').waitFor();
    const { readFile } = await import('node:fs/promises');
    const persisted = JSON.parse(await readFile(path.join(profile, 'desktop.json'), 'utf8'));
    assert.equal(persisted.menuBar, false);
    assert.equal(persisted.menuOnly, false);
    assert.equal(persisted.keepRunning, false);
    t.diagnostic('Global shortcuts registered with macOS. The login-item API was stubbed to leave the user’s real login items intact.');
  } finally {
    await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 1 }); }).catch(() => {});
    await app.close();
    await rm(profile, { recursive: true, force: true });
  }
});
