import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const url = process.env.FOCUS_SPACE_URL ?? 'http://127.0.0.1:5173';
const key = 'focus-space.v1';
const saved = page => page.evaluate(storageKey => JSON.parse(localStorage.getItem(storageKey)), key);

test('browser layout and bilingual timer workflows', async () => {
  const browser = await chromium.launch({
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
  });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1024 } });
    await context.addInitScript(() => {
      window.chimes = 0;
      const start = OscillatorNode.prototype.start;
      OscillatorNode.prototype.start = function (...args) {
        window.chimes++;
        return start.apply(this, args);
      };
      Object.defineProperty(Notification, 'permission', { get: () => window.notificationChoice ?? 'default' });
      Notification.requestPermission = async () => (window.notificationChoice = 'denied');
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', response => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`); });
    await page.clock.install({ time: new Date('2026-12-08T02:00:00Z') });
    await page.goto(url);
    await page.getByRole('timer').getByText('50:00').waitFor();
    assert.equal(await page.locator('html').getAttribute('lang'), 'en');
    assert.equal(await page.title(), 'Focus Space');
    await mkdir('work/qa', { recursive: true });
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: 'work/qa/desktop-en.png', fullPage: true });
    const imageStatus = await page.locator('img').evaluateAll(images =>
      images.every(image => image.complete && image.naturalWidth > 0));
    assert.equal(imageStatus, true);

    const timerText = () => page.getByRole('timer').textContent();
    const button = name => page.getByRole('button', { name, exact: true });
    await button('Start focus').click();
    await button('Pause').waitFor();
    await page.clock.fastForward(7_000);
    await button('Pause').click();
    await button('Resume').waitFor();
    const paused = await timerText();
    await page.clock.fastForward(15_000);
    assert.equal(await timerText(), paused);
    await button('Resume').click();
    await button('中文').click();
    await page.getByRole('button', { name: '暂停', exact: true }).waitFor();
    assert.equal(await page.locator('html').getAttribute('lang'), 'zh-CN');
    assert.match(await page.title(), /专注 \| 专注空间/);
    await button('EN').click();
    await button('Pause').waitFor();
    await button('Reset').click();
    await page.getByRole('alertdialog').waitFor();
    await page.screenshot({ path: 'work/qa/reset-en.png' });
    await page.keyboard.press('Escape');
    await button('Pause').waitFor();
    await button('Break').click();
    await page.getByRole('alertdialog').getByText('Switch to a break?').waitFor();
    await button('Keep focusing').click();

    await button('Settings').click();
    const dialog = page.getByRole('dialog');
    await dialog.waitFor();
    const focusGroup = dialog.getByRole('group', { name: 'Focus duration' });
    const breakGroup = dialog.getByRole('group', { name: 'Break duration' });
    await focusGroup.getByRole('button', { name: 'Custom' }).click();
    const focusInput = dialog.getByLabel('Custom focus minutes');
    await focusInput.fill('1.5');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await dialog.getByText('Enter a whole number from 1 to 180.').waitFor();
    assert.equal(await focusInput.evaluate(el => el === document.activeElement), true);
    await focusInput.fill('45');
    await page.screenshot({ path: 'work/qa/settings-en.png', fullPage: true });
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    assert.equal((await saved(page)).settings.focus, 50);
    assert.equal(await button('Settings').evaluate(el => el === document.activeElement), true);

    await button('Settings').click();
    await focusGroup.getByRole('button', { name: 'Custom' }).click();
    await focusInput.fill('1');
    await breakGroup.getByRole('button', { name: 'Custom' }).click();
    await dialog.getByLabel('Custom break minutes').fill('1');
    await dialog.getByRole('switch', { name: 'Desktop notifications' }).click();
    await dialog.getByText('Permission: Blocked').waitFor();
    await dialog.getByRole('button', { name: 'Save' }).click();
    await dialog.waitFor({ state: 'hidden' });
    await page.waitForFunction(key => JSON.parse(localStorage.getItem(key)).settings.focus === 1, key);
    assert.equal((await saved(page)).settings.desktop, false);
    assert.equal((await saved(page)).timer.total, 50 * 60_000);
    await button('Reset').click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Reset', exact: true }).click();
    await page.getByRole('timer').getByText('01:00').waitFor();
    await page.getByRole('textbox', { name: 'What are you working on? (optional)' }).fill('Read');
    await button('Start focus').click();
    await button('Pause').waitFor();
    await page.clock.fastForward(22_000);
    const beforeReload = await timerText();
    await page.reload();
    await button('Pause').waitFor();
    assert.ok(Math.abs(Number(beforeReload.split(':')[1]) - Number((await timerText()).split(':')[1])) <= 1);
    assert.equal(await page.getByRole('textbox').inputValue(), 'Read');

    // A single clock jump simulates missing many timer ticks in a suspended tab.
    // Resume real Web Audio with a gesture before testing the completion chime.
    await page.locator('h1').click();
    await page.clock.fastForward(38_500);
    await page.getByText('Resting quietly').waitFor();
    let state = await saved(page);
    assert.equal(state.history.length, 1);
    assert.equal(state.history[0].task, 'Read');
    assert.equal(state.timer.mode, 'break');
    assert.equal(await page.evaluate(() => window.chimes), 3);

    const other = await context.newPage();
    await other.goto(url);
    await other.getByText('Resting quietly').waitFor();
    await button('Settings').click();
    await dialog.getByRole('switch', { name: 'Sound notifications' }).click();
    await dialog.getByRole('button', { name: 'Save' }).click();
    await page.waitForFunction(key => JSON.parse(localStorage.getItem(key)).settings.sound === false, key);
    await page.clock.fastForward(63_000);
    await button('Start focus').waitFor();
    await other.getByRole('button', { name: 'Start focus' }).waitFor();
    state = await saved(page);
    assert.equal(state.history.length, 1);
    assert.equal(state.timer.status, 'ready');
    assert.equal(await page.evaluate(() => window.chimes), 3);
    await other.close();

    await button('Start focus').click();
    await button('Pause').waitFor();
    await page.clock.fastForward(8_000);
    await button('End session').click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'End session', exact: true }).click();
    await button('Start focus').waitFor();
    state = await saved(page);
    assert.equal(state.history.length, 2);
    assert.equal(state.history.filter(item => item.completed).length, 1);
    await button('Break').click();
    await button('Start break').waitFor();
    await button('Skip break').click();
    await button('Start focus').waitFor();

    for (const width of [1440, 1024, 768, 375]) {
      await page.setViewportSize({ width, height: width > 768 ? 1024 : 884 });
      for (const language of ['EN', '中文']) {
        const lang = language === 'EN' ? 'en' : 'zh-CN';
        await button(language).click();
        await page.waitForFunction(value => document.documentElement.lang === value, lang);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        await page.evaluate(() => document.fonts.ready);
        if (width === 375 || width === 1440) {
          await page.screenshot({ path: `work/qa/${width}-${lang}.png`, fullPage: true });
        }
      }
    }
    await page.reload();
    await page.getByRole('button', { name: '开始专注' }).waitFor();
    assert.equal((await saved(page)).settings.focus, 1);
    assert.equal((await saved(page)).language, 'zh-CN');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('focus completion shared by two open tabs is recorded and notified once', async () => {
  const browser = await chromium.launch({
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
  });
  try {
    const context = await browser.newContext();
    const first = await context.newPage();
    const second = await context.newPage();
    await context.addInitScript(() => {
      window.notices = [];
      window.Notification = class {
        static permission = 'default';
        static async requestPermission() { return (this.permission = 'granted'); }
        constructor(title, options) { window.notices.push({ title, ...options }); }
      };
    });
    const time = new Date('2026-12-08T02:00:00Z');
    await first.clock.install({ time });
    await first.goto(url);
    await second.goto(url);
    await first.getByRole('button', { name: 'Settings', exact: true }).click();
    await first.getByRole('group', { name: 'Focus duration' }).getByRole('button', { name: 'Custom' }).click();
    await first.getByLabel('Custom focus minutes').fill('1');
    await first.getByRole('switch', { name: 'Desktop notifications' }).click();
    await first.getByText('Permission: Allowed').waitFor();
    await first.getByRole('button', { name: 'Save' }).click();
    await first.getByRole('timer').getByText('01:00').waitFor();

    // Browser notification permission is usually shared by origin, even across tabs.
    await second.evaluate(() => { Notification.permission = 'granted'; });
    await first.getByRole('button', { name: 'Start focus' }).click();
    await second.getByRole('button', { name: 'Pause', exact: true }).waitFor();
    await first.clock.fastForward(60_500);
    await first.getByText('Resting quietly').waitFor();
    await second.getByText('Resting quietly').waitFor();
    const state = await saved(first);
    assert.equal(state.history.length, 1);
    assert.equal(state.history[0].completed, true);
    const notices = [...await first.evaluate(() => window.notices), ...await second.evaluate(() => window.notices)];

    assert.equal(notices.length, 1);
    assert.equal(notices[0].tag, state.history[0].id);
  } finally {
    await browser.close();
  }
});

test('production web release supports IME, local backups and offline reload', {
  skip: !process.env.FOCUS_SPACE_PRODUCTION, timeout: 30000,
}, async () => {
  const browser = await chromium.launch({
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
  });
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await context.addInitScript(() => window.addEventListener('beforeinstallprompt', event => {
      if (event.isTrusted) { event.preventDefault(); event.stopImmediatePropagation(); }
    }));
    const page = await context.newPage();
    const external = [];
    page.on('request', request => {
      if (/^https?:/.test(request.url()) && new URL(request.url()).origin !== new URL(url).origin) external.push(request.url());
    });
    await page.goto(url);
    const button = name => page.getByRole('button', { name, exact: true });
    await button('Start focus').waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem('focus-space.v1')), null);
    assert.equal(await page.evaluate(() => !!window.focusSpaceDesktop || !!window.focusSpaceCompact), false);
    const input = page.getByRole('textbox');
    await input.focus();
    const cdp = await context.newCDPSession(page);
    await cdp.send('Input.imeSetComposition', { text: 'zhong', selectionStart: 5, selectionEnd: 5 });
    assert.equal(await page.evaluate(() => localStorage.getItem('focus-space.v1')), null);
    await cdp.send('Input.insertText', { text: '中文工作记录' });
    await page.waitForFunction(k => JSON.parse(localStorage.getItem(k))?.task === '中文工作记录', key);
    await button('Start focus').click();
    await button('Pause').waitFor();
    await button('End session').click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'End session', exact: true }).click();
    await button('Insights').click();
    await button('Focus history').click();
    await page.getByRole('button', { name: /中文工作记录/ }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await button('Settings').click();
    const dialog = page.getByRole('dialog');
    assert.equal(await dialog.getByText('Desktop experience', { exact: true }).count(), 0);
    assert.equal(await dialog.getByRole('button', { name: 'Open data folder', exact: true }).count(), 0);
    await dialog.getByRole('button', { name: 'Install Focus Space', exact: true }).click();
    await dialog.getByText('Free to install. No account required.').waitFor();
    await dialog.getByText(/Safari on macOS.*Add to Dock/).waitFor();
    await page.evaluate(() => {
      const event = new Event('beforeinstallprompt', { cancelable: true });
      Object.assign(event, { prompt: async () => ({ outcome: 'accepted' }) });
      window.dispatchEvent(event);
    });
    await dialog.getByRole('button', { name: 'Install Focus Space', exact: true }).click();
    await dialog.getByRole('button', { name: 'Install Focus Space', exact: true }).waitFor({ state: 'hidden' });
    const [backup] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Create backup', exact: true }).click()]);
    const { readFile } = await import('node:fs/promises');
    const text = await readFile(await backup.path(), 'utf8');
    assert.equal(JSON.parse(text).history[0].task, '中文工作记录');
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.getByRole('button', { name: /中文工作记录/ }).click();
    await page.getByRole('button', { name: 'Delete record', exact: true }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete record', exact: true }).click();
    await page.waitForFunction(k => JSON.parse(localStorage.getItem(k))?.history.length === 0, key);
    await button('Settings').click();
    page.once('dialog', confirmation => confirmation.accept());
    await dialog.locator('input[type=file]').setInputFiles({
      name: 'session-backup.json', mimeType: 'application/json', buffer: Buffer.from(text),
    });
    await dialog.getByText('Backup restored.', { exact: true }).waitFor();
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    const swScope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope);
    assert.equal(swScope, new URL('./', url).href);
    const manifestURL = new URL(await page.locator('link[rel=manifest]').getAttribute('href'), url);
    const manifest = await (await context.request.get(manifestURL.href)).json();
    for (const entry of [manifest.start_url, manifest.scope, manifest.id]) {
      assert.equal(new URL(entry, manifestURL).href, swScope);
    }
    for (const icon of manifest.icons) {
      const response = await context.request.get(new URL(icon.src, manifestURL).href);
      assert.equal(response.ok(), true);
      assert.match(response.headers()['content-type'], /^image\/png/);
    }
    await page.reload();
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
    await context.setOffline(true);
    await page.reload();
    await button('Insights').click();
    await button('Focus history').click();
    await page.getByRole('button', { name: /中文工作记录/ }).waitFor();
    await button('中文').click();
    await page.getByRole('heading', { name: '专注洞察', exact: true }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    const exportPage = await context.newPage();
    await exportPage.goto(new URL('export-focus-space.html', swScope).href);
    const [offlineBackup] = await Promise.all([
      exportPage.waitForEvent('download'),
      exportPage.getByRole('button', { name: 'Download backup' }).click(),
    ]);
    assert.equal(JSON.parse(await readFile(await offlineBackup.path(), 'utf8')).history[0].task, '中文工作记录');
    assert.deepEqual(external, []);
    const standalone = await browser.newContext();
    await standalone.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
    const installedPage = await standalone.newPage();
    await installedPage.goto(url);
    await installedPage.getByRole('button', { name: 'Settings', exact: true }).click();
    await installedPage.getByRole('dialog').getByText('Data & privacy').waitFor();
    assert.equal(await installedPage.getByRole('button', { name: 'Install Focus Space', exact: true }).count(), 0);
    await standalone.close();
  } finally { await browser.close(); }
});
