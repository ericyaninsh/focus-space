import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { _electron as electron } from 'playwright';

const bundle = path.resolve(process.env.FOCUS_SPACE_TEST_APP || 'outputs/Focus Space 1.3.0/Focus Space.app');
const executable = app => path.join(app, 'Contents/MacOS/Focus Space');
const key = 'focus-space.v1';
const state = page => page.evaluate(key => JSON.parse(localStorage.getItem(key)), key);
const control = (page, name) => page.getByRole('button', { name, exact: true });

async function launch(app, profile) {
  return electron.launch({ executablePath: executable(app), args: [`--user-data-dir=${profile}`] });
}

test('the signed packaged application works offline, tracks time and survives replacement', { timeout: 60_000 }, async context => {
  execFileSync('/usr/bin/codesign', ['--verify', '--strict', '--deep', bundle]);
  const scratch = await mkdtemp(path.resolve('work/desktop-test-'));
  const profile = path.join(scratch, 'profile');
  let app;
  try {
    app = await launch(bundle, profile);
    const page = await app.firstWindow();
    const external = [];
    const errors = [];
    page.on('request', request => { if (/^https?:/.test(request.url())) external.push(request.url()); });
    page.on('pageerror', error => errors.push(error.message));
    await page.getByRole('timer').getByText('50:00').waitFor();
    assert.equal(page.url(), 'focus-space://app/');
    assert.equal(await page.evaluate(() => typeof window.require), 'undefined');
    assert.equal(await page.evaluate(() => typeof window.process), 'undefined');

    await page.context().setOffline(true);
    await page.reload();
    await page.getByRole('timer').getByText('50:00').waitFor();
    await page.evaluate(() => document.fonts.ready);
    assert.equal(await page.locator('img').evaluateAll(images => images.every(img => img.complete && img.naturalWidth > 0)), true);
    await mkdir('work/qa', { recursive: true });
    const totals = page.locator('.daily');
    if (process.env.CI || await page.evaluate(() => innerHeight < 850)) await totals.scrollIntoViewIfNeeded();
    assert.equal(await totals.evaluate(footer => footer.getBoundingClientRect().bottom <= innerHeight + 1), true);
    await page.screenshot({ path: 'work/qa/desktop-app-en.png' });
    assert.deepEqual(external, []);

    await app.evaluate(({ Notification, BrowserWindow, screen }) => {
      globalThis.testNotices = [];
      const show = Notification.prototype.show;
      Notification.prototype.show = function () {
        const result = { title: this.title, delivered: false };
        globalThis.testNotices.push(result);
        this.on('show', () => { result.delivered = true; });
        this.on('failed', (_event, reason) => { result.failure = reason; });
        return show.call(this);
      };
      const window = BrowserWindow.getAllWindows()[0];
      const { workArea } = screen.getDisplayMatching(window.getBounds());
      window.setBounds({
        x: workArea.x + 12, y: workArea.y + 12,
        width: Math.min(1000, workArea.width - 24), height: Math.min(740, workArea.height - 24),
      });
    });

    await control(page, 'Settings').click();
    const settings = page.getByRole('dialog');
    await settings.getByRole('group', { name: 'Focus duration' }).getByRole('button', { name: 'Custom' }).click();
    await settings.getByLabel('Custom focus minutes').fill('1');
    await settings.getByRole('group', { name: 'Break duration' }).getByRole('button', { name: 'Custom' }).click();
    await settings.getByLabel('Custom break minutes').fill('1');
    await settings.getByRole('switch', { name: 'Desktop notifications' }).click();
    await settings.getByText('Allow alerts in macOS System Settings → Notifications.').waitFor();
    await settings.getByRole('button', { name: 'Save' }).click();
    await page.getByRole('timer').getByText('01:00').waitFor();

    await page.evaluate(() => {
      window.testChimes = [];
      const start = OscillatorNode.prototype.start;
      OscillatorNode.prototype.start = function (...args) {
        window.testChimes.push(this.frequency.value);
        return start.apply(this, args);
      };
    });
    await page.clock.install();
    await page.getByRole('textbox').fill('Desktop timer test');
    await control(page, 'Start focus').click();
    await control(page, 'Pause').waitFor();
    await app.evaluate(({ BrowserWindow }) => new Promise(resolve => {
      const window = BrowserWindow.getAllWindows()[0];
      window.once('minimize', resolve);
      window.minimize();
    }));
    assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isMinimized()), true);
    await page.clock.fastForward(12_000);
    await app.evaluate(({ BrowserWindow }) => new Promise(resolve => {
      const window = BrowserWindow.getAllWindows()[0];
      window.once('restore', resolve);
      window.restore();
    }));
    await page.waitForFunction(() => {
      const timer = JSON.parse(localStorage.getItem('focus-space.v1')).timer;
      const seconds = Math.ceil((timer.deadline - Date.now()) / 1000);
      const visible = Number(document.querySelector('[role=timer]')?.textContent?.split(':')[1]);
      return seconds > 0 && seconds <= 48 && Math.abs(seconds - visible) <= 1;
    });
    await control(page, 'Pause').click();
    await control(page, 'Resume').waitFor();
    const paused = await page.getByRole('timer').textContent();
    await page.clock.fastForward(6_000);
    assert.equal(await page.getByRole('timer').textContent(), paused);
    await control(page, 'Resume').click();
    await control(page, 'Pause').waitFor();

    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
    assert.deepEqual(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map(window => window.isVisible())), [false]);
    await page.clock.fastForward(49_000);
    await app.evaluate(({ powerMonitor }) => { powerMonitor.emit('resume'); });
    await page.getByText('Resting quietly').waitFor();
    assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible()), false);
    assert.equal((await state(page)).history[0].completed, true);
    assert.equal((await state(page)).history[0].task, 'Desktop timer test');

    await app.evaluate(({ app }) => { app.emit('activate'); });
    assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible()), true);
    assert.equal((await page.evaluate(() => window.testChimes)).length, 3);
    await page.clock.fastForward(60_000);
    await control(page, 'Start focus').waitFor();
    assert.equal((await page.evaluate(() => window.testChimes)).length, 5);
    const notices = await app.evaluate(() => globalThis.testNotices);
    assert.deepEqual(notices.map(notice => notice.title), ['Time for a break', 'Ready when you are']);
    context.diagnostic(`Native Notification.show ran twice. macOS reported ${notices.filter(notice => notice.delivered).length} show events.`);

    await control(page, '中文').click();
    await control(page, '开始专注').waitFor();
    await page.evaluate(() => document.fonts.ready);
    assert.equal(await page.evaluate(() => document.fonts.check('600 36px "Focus Space Noto CJK"', '专注')), true);
    await page.screenshot({ path: 'work/qa/desktop-app-zh.png' });

    const exportPath = path.join(scratch, 'Focus Space Backup.json');
    await app.evaluate(({ dialog, Menu }, filename) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: filename });
      Menu.getApplicationMenu().items[1].submenu.items[3].click();
    }, exportPath);
    await page.waitForFunction(() => document.documentElement.lang === 'zh-CN');
    const started = Date.now();
    let exported;
    while (!exported && Date.now() - started < 3000) {
      exported = await readFile(exportPath, 'utf8').catch(() => undefined);
      if (!exported) await new Promise(resolve => setTimeout(resolve, 40));
    }
    const backup = JSON.parse(exported);
    assert.equal(backup.history.length, 1);
    backup.settings.focus = 25;
    backup.timer.total = backup.timer.remaining = 25 * 60_000;
    await writeFile(exportPath, JSON.stringify(backup));
    await app.evaluate(({ dialog, Menu }, file) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
      dialog.showMessageBox = async () => ({ response: 1 });
      Menu.getApplicationMenu().items[1].submenu.items[2].click();
    }, exportPath);
    await page.getByRole('timer').getByText('25:00').waitFor();
    assert.equal(JSON.parse(await readFile(path.join(profile, 'Before Import.json'), 'utf8')).settings.focus, 1);

    await page.clock.setSystemTime(Date.now());
    await control(page, '开始专注').click();
    await control(page, '暂停').waitFor();
    const beforeQuit = await state(page);
    const beforeQuitBounds = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getNormalBounds());
    assert.deepEqual(errors, []);
    await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 1 }); });
    await app.close();
    app = undefined;

    const replacement = path.join(scratch, 'Focus Space.app');
    execFileSync('/usr/bin/ditto', [bundle, replacement]);
    execFileSync('/usr/libexec/PlistBuddy', ['-c', 'Set :CFBundleVersion 1.2.3', path.join(replacement, 'Contents/Info.plist')]);
    execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', replacement], { stdio: 'pipe' });
    app = await launch(replacement, profile);
    const reopened = await app.firstWindow();
    await control(reopened, '暂停').waitFor();
    const persisted = await state(reopened);
    assert.equal(persisted.language, 'zh-CN');
    assert.equal(persisted.settings.focus, 25);
    assert.equal(persisted.timer.deadline, beforeQuit.timer.deadline);
    assert.deepEqual(persisted.history, beforeQuit.history);
    const bounds = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getNormalBounds());
    assert.deepEqual(bounds, beforeQuitBounds);
  } finally {
    await app?.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 1 }); }).catch(() => {});
    await app?.close();
    await rm(scratch, { recursive: true, force: true });
  }
});

test('the current release opens a real version 1.2.1 profile without importing or altering its history', { timeout: 45_000 }, async context => {
  const legacy = path.resolve(process.env.FOCUS_SPACE_LEGACY_APP || 'outputs/Focus Space 1.2.1 Rollback/Focus Space.app');
  if (!existsSync(legacy)) { context.skip('Set FOCUS_SPACE_LEGACY_APP to a version 1.2.1 bundle to test migration.'); return; }
  const scratch = await mkdtemp(path.resolve('work/compatibility-test-'));
  const profile = path.join(scratch, 'profile');
  let app;
  try {
    app = await launch(legacy, profile);
    const old = await app.firstWindow();
    await control(old, 'Start focus').waitFor();
    await control(old, 'Settings').click();
    const settings = old.getByRole('dialog');
    await settings.getByRole('group', { name: 'Focus duration' }).getByRole('button', { name: '25 min' }).click();
    await settings.getByRole('switch', { name: 'Sound notifications' }).click();
    await control(settings, 'Save').click();
    await old.getByRole('timer').getByText('25:00').waitFor();
    await old.clock.install();
    await old.getByRole('textbox').fill('Saved in version 1.2.1');
    await control(old, 'Start focus').click();
    await control(old, 'Pause').waitFor();
    await old.clock.fastForward(62_000);
    await control(old, 'End session').click();
    await control(old.getByRole('alertdialog'), 'End session').click();
    await control(old, 'Start focus').waitFor();
    await control(old, '中文').click();
    await control(old, '开始专注').waitFor();
    const previous = await state(old);
    assert.equal(previous.history[0].task, 'Saved in version 1.2.1');
    await app.close();
    app = undefined;

    app = await launch(bundle, profile);
    const next = await app.firstWindow();
    await control(next, '开始专注').waitFor();
    assert.equal(await next.getByLabel('分类', { exact: true }).inputValue(), 'work');
    const latest = await state(next);
    assert.deepEqual(latest, previous);
    await next.getByRole('button', { name: '专注洞察', exact: true }).click();
    await next.getByRole('button', { name: /Saved in version 1.2.1/ }).waitFor();
    await next.getByRole('button', { name: '返回计时器', exact: true }).click();
    assert.equal(await next.locator('.daily dd').first().textContent(), '0 小时 01 分');
    await control(next, '设置').click();
    await next.getByRole('heading', { name: '桌面体验' }).waitFor();
    assert.equal(await next.getByRole('switch', { name: '悬浮计时器', exact: true }).getAttribute('aria-checked'), 'false');
  } finally {
    await app?.close();
    await rm(scratch, { recursive: true, force: true });
  }
});
