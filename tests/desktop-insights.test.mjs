import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { _electron as electron } from 'playwright';

const bundle = path.resolve(process.env.FOCUS_SPACE_TEST_APP || 'outputs/Focus Space 1.3.0/Focus Space.app');
const key = 'focus-space.v1';
const btn = (parent, name) => parent.getByRole('button', { name, exact: true });
const saved = page => page.evaluate(key => JSON.parse(localStorage.getItem(key)), key);

async function readSoon(file) {
  for (let i = 0; i < 60; i++) {
    try { return await readFile(file, 'utf8'); }
    catch { await new Promise(resolve => setTimeout(resolve, 50)); }
  }
  throw new Error('The selected export file was not written.');
}

test('packaged Insights tracks local sessions, categories, history edits and safe backups', { timeout: 60_000 }, async () => {
  const root = await mkdtemp(path.resolve('work/insights-test-'));
  const profile = path.join(root, 'profile');
  let app;
  try {
    const open = () => electron.launch({ executablePath: path.join(bundle, 'Contents/MacOS/Focus Space'),
      args: [`--user-data-dir=${profile}`] });
    app = await open();
    const page = await app.firstWindow();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.context().setOffline(true);
    await page.clock.install({ time: new Date(2026, 11, 8, 12) });
    assert.equal(await page.getByLabel('Category', { exact: true }).inputValue(), 'work');
    await btn(page, 'Insights').click();
    await page.getByRole('heading', { name: 'Your focus insights' }).waitFor();
    await page.getByText('No focus time was recorded in this period.').first().waitFor();
    await btn(page, 'Manage categories').click();
    const dialog = page.getByRole('dialog');
    await btn(dialog, 'New category').click();
    const name = dialog.getByRole('textbox', { name: 'Category name' });
    await name.focus();
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.imeSetComposition', { text: 'she ji', selectionStart: 6, selectionEnd: 6 });
    assert.equal((await saved(page))?.categories?.length ?? 5, 5);
    await cdp.send('Input.insertText', { text: 'Design 设计' });
    await btn(dialog, 'Save').click();
    await dialog.getByText('Design 设计').waitFor();
    await btn(dialog, 'Close').click();
    await btn(page, 'Back to timer').click();

    await btn(page, 'Settings').click();
    const duration = dialog.getByRole('group', { name: 'Focus duration' });
    await btn(duration, 'Custom').click();
    await dialog.getByLabel('Custom focus minutes').fill('1');
    await btn(dialog, 'Save').click();
    await page.getByRole('timer').getByText('01:00').waitFor();
    const category = (await saved(page)).categories.find(item => item.name === 'Design 设计');
    await page.getByLabel('Category', { exact: true }).selectOption(category.id);
    await page.getByRole('textbox').fill('Example 首页设计');
    await btn(page, 'Start focus').click();
    await btn(page, 'Pause').waitFor();
    await page.clock.fastForward(20_000);
    await btn(page, 'Pause').click();
    await btn(page, 'Resume').waitFor();
    await page.clock.fastForward(12_000);
    await btn(page, 'Resume').click();
    await btn(page, 'Pause').waitFor();
    await btn(page, 'Insights').click();
    const live = page.getByRole('timer');
    const first = await live.textContent();
    await page.clock.fastForward(2000);
    await page.waitForFunction(value => document.querySelector('[role=timer]').textContent !== value, first);
    await page.clock.fastForward(39_000);
    await page.getByRole('button', { name: /Example 首页设计/ }).waitFor();
    let state = await saved(page);
    assert.equal(state.history.length, 1);
    assert.equal(state.history[0].activeMs, 60_000);
    assert.ok(state.history[0].pausedMs >= 12_000);
    assert.equal(state.history[0].categoryId, category.id);
    assert.equal(state.timer.mode, 'break');
    await page.getByText('1m · 100%', { exact: true }).waitFor();
    await btn(page, 'Month').click();
    await btn(page, 'Previous period').click();
    await page.getByText('No focus time was recorded in this period.').first().waitFor();
    await btn(page, 'Current period').click();
    await page.getByText('1m · 100%', { exact: true }).waitFor();
    await btn(page, 'All time').click();
    await page.getByText('1m · 100%', { exact: true }).waitFor();

    await btn(page, 'Focus history').click();
    await page.getByRole('searchbox').fill('首页');
    await page.getByRole('button', { name: /Example 首页设计/ }).waitFor();
    await page.getByRole('searchbox').fill('does not exist');
    await page.getByText('No sessions match these filters.').waitFor();
    await btn(page, 'Clear filters').click();
    await page.getByRole('button', { name: /Example 首页设计/ }).click();
    await dialog.getByLabel('Task name').fill('Example 首页 UX 优化');
    await dialog.getByLabel('Category', { exact: true }).selectOption('reading');
    await btn(dialog, 'Save').click();
    await page.getByRole('button', { name: /Example 首页 UX 优化/ }).waitFor();
    await btn(page, 'Manage categories').click();
    await dialog.locator('li').filter({ hasText: 'Reading' }).getByRole('button', { name: 'Archive', exact: true }).click();
    await dialog.locator('li').filter({ hasText: 'Reading' }).getByText('Archived', { exact: false }).waitFor();
    await btn(dialog, 'Close').click();
    await btn(page, 'Overview').click();
    await page.getByText('1m · 100%', { exact: true }).waitFor();
    await page.getByRole('listitem').filter({ hasText: 'Reading' }).filter({ hasText: '100%' }).waitFor();

    const csv = path.join(root, 'sessions.csv');
    const json = path.join(root, 'backup.json');
    const invalid = path.join(root, 'invalid.json');
    await writeFile(invalid, '{"version":999}');
    await app.evaluate(({ dialog }, files) => {
      globalThis.fileTest = { ...files, messages: [], openFile: files.json };
      dialog.showSaveDialog = async (_win, options) => ({
        canceled: false, filePath: options.defaultPath.endsWith('.csv') ? fileTest.csv : fileTest.json,
      });
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [fileTest.openFile] });
      dialog.showMessageBox = async (_window, options) => {
        fileTest.messages.push(options.message + ' ' + (options.detail ?? ''));
        return { response: options.buttons?.length > 1 ? 1 : 0 };
      };
    }, { csv, json, invalid });
    await btn(page, 'Export filtered CSV').click();
    const csvData = await readSoon(csv);
    assert.ok(csvData.startsWith('\ufeff'));
    assert.match(csvData, /Example 首页 UX 优化/);
    await btn(page, 'Settings').click();
    assert.equal(await btn(dialog, 'Restore backup').isDisabled(), true);
    await btn(dialog, 'Create backup').click();
    const backup = JSON.parse(await readSoon(json));
    assert.equal(backup.backupVersion, 1);
    assert.equal(backup.history[0].categoryId, 'reading');
    await btn(dialog, 'Cancel').click();
    await btn(page, 'Back to timer').click();
    await btn(page, 'Skip break').click();
    await btn(page, 'Start focus').waitFor();
    assert.equal(await page.getByLabel('Category', { exact: true }).inputValue(), 'work');
    await btn(page, 'Insights').click();
    await btn(page, 'Focus history').click();
    await page.getByRole('button', { name: /Example 首页 UX 优化/ }).click();
    await btn(dialog, 'Delete record').click();
    await btn(page.getByRole('alertdialog'), 'Delete record').click();
    await page.getByText('Your focus journey starts here.', { exact: false }).waitFor();

    await btn(page, 'Settings').click();
    await btn(dialog.getByRole('group', { name: 'Focus duration' }), '25 min').click();
    await btn(dialog, 'Save').click();
    await btn(page, 'Settings').click();
    await app.evaluate(() => { fileTest.openFile = fileTest.invalid; });
    await btn(dialog, 'Restore backup').click();
    await app.evaluate(() => new Promise((resolve, reject) => {
      const started = Date.now();
      function awaitInvalid() {
        if (fileTest.messages.some(message => message.includes('valid Focus Space'))) return resolve();
        if (Date.now() - started > 4000) return reject(new Error('Missing invalid backup error: ' + JSON.stringify(fileTest)));
        setTimeout(awaitInvalid, 25);
      }
      awaitInvalid();
    }));
    assert.equal((await saved(page)).history.length, 0);
    await app.evaluate(() => { fileTest.openFile = fileTest.json; });
    await btn(dialog, 'Restore backup').click();
    await dialog.getByText('Backup restored.').waitFor();
    await dialog.getByLabel('Custom focus minutes').waitFor();
    await btn(dialog, 'Save').click();
    assert.equal((await saved(page)).settings.focus, 1);
    assert.equal((await saved(page)).history.length, 1);
    assert.notEqual((await saved(page)).timer.status, 'running');
    assert.equal(JSON.parse(await readFile(path.join(profile, 'Before Import.json'), 'utf8')).history.length, 0);
    await btn(page, '中文').click();
    await page.getByRole('heading', { name: '专注记录', exact: true }).waitFor();
    assert.deepEqual(errors, []);
    await app.close();
    app = await open();
    const reopened = await app.firstWindow();
    await btn(reopened, '专注洞察').click();
    await reopened.getByRole('button', { name: /Example 首页 UX 优化/ }).waitFor();
    assert.equal((await saved(reopened)).history.length, 1);
  } finally {
    await app?.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 1 }); }).catch(() => {});
    await app?.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('packaged annual calendar uses recorded days and opens history, with responsive previews', { timeout: 40_000 }, async () => {
  const root = await mkdtemp(path.resolve('work/insights-preview-'));
  let app;
  try {
    app = await electron.launch({ executablePath: path.join(bundle, 'Contents/MacOS/Focus Space'),
      args: [`--user-data-dir=${path.join(root, 'profile')}`] });
    const page = await app.firstWindow();
    await btn(page, 'Start focus').waitFor();
    const now = new Date(2026, 11, 20, 12);
    await page.clock.install({ time: now });
    await page.getByRole('textbox').fill('Sample note');
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('focus-space.v1'))?.task === 'Sample note');
    const examples = [
      [2026, 11, 14, 9, 90, 'Example 首页 UX 优化', 'work'],
      [2026, 11, 14, 14, 55, 'Research references', 'learning'],
      [2026, 11, 15, 10, 48, 'Design review', 'work'],
      [2026, 11, 16, 8, 90, 'Design system audit', 'work'],
      [2026, 11, 16, 15, 80, '阅读计划 📚', 'reading'],
      [2026, 11, 17, 10, 65, 'Workshop notes', 'learning'],
      [2026, 11, 18, 9, 70, '整理设计稿', 'preview'],
      [2026, 11, 19, 10, 38, 'Weekly planning', 'personal'],
      [2026, 11, 2, 9, 85, 'Portfolio review', 'work'],
      [2026, 11, 5, 9, 65, '阅读', 'reading'],
      [2026, 10, 22, 9, 36, 'Reading', 'reading'],
      [2026, 9, 27, 12, 67, 'Learning notes', 'learning'],
      [2026, 8, 11, 10, 104, 'Research', 'learning'],
      [2026, 5, 20, 10, 75, 'Project notes', 'work'],
      [2024, 1, 29, 9, 32, 'Leap day', 'reading'],
    ];
    await page.evaluate(({ key, examples }) => {
      const seed = JSON.parse(localStorage.getItem(key));
      seed.categories.push({ id: 'preview', name: 'Studio · 设计', colour: '#829179', archived: false });
      seed.history = examples.map(([y, m, d, h, minutes, task, categoryId], i) => {
        const start = +new Date(y, m, d, h);
        const end = start + minutes * 60000;
        return { id: crypto.randomUUID(), task, categoryId, finished: end, completed: i !== 7, spans: [{ start, end }],
          startedAt: start, plannedMs: i === 7 ? 50 * 60000 : minutes * 60000, activeMs: minutes * 60000, pausedMs: 0, createdAt: end };
      });
      localStorage.setItem(key, JSON.stringify(seed));
    }, { key, examples });
    await page.reload();
    await btn(page, 'Insights').click();
    const calendar = page.getByRole('group', { name: 'A year of focus · 2026' });
    assert.equal(await calendar.locator('button').count(), 365);
    assert.equal(await calendar.locator('[data-date="2026-12-22"]').isDisabled(), true);
    assert.equal(await calendar.locator('[data-date="2026-12-14"]').getAttribute('data-level'), '3');
    await page.getByText('Cumulative totals', { exact: true }).waitFor();
    const previewDir = process.env.FOCUS_INSIGHTS_PREVIEW_DIR;
    if (previewDir) {
      await mkdir(previewDir, { recursive: true });
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: path.join(previewDir, 'Focus Insights.png'), fullPage: true, scale: 'css' });
      await page.locator('.annual').screenshot({ path: path.join(previewDir, 'Annual Focus Calendar.png'), scale: 'css' });
    }
    await page.getByRole('combobox', { name: 'Year', exact: true }).selectOption('2024');
    const leap = page.getByRole('group', { name: 'A year of focus · 2024' });
    assert.equal(await leap.locator('button').count(), 366);
    await leap.locator('[data-date="2024-02-29"]').click();
    await page.getByRole('button', { name: /Leap day/ }).waitFor();
    assert.equal(await page.getByLabel('From', { exact: true }).inputValue(), '2024-02-29');
    await btn(page, 'Clear filters').click();
    await page.getByRole('button', { name: /Weekly planning/ }).waitFor();
    if (previewDir) {
      await page.screenshot({ path: path.join(previewDir, 'Focus History.png'), scale: 'css' });
      await btn(page, 'Manage categories').click();
      await page.getByRole('dialog').getByText('Studio · 设计').waitFor();
      await page.getByRole('dialog').screenshot({ path: path.join(previewDir, 'Manage Categories.png'), scale: 'css' });
      await btn(page.getByRole('dialog'), 'Close').click();
    }
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(420, 720));
    await btn(page, 'Overview').click();
    await page.getByRole('heading', { name: 'A year of focus' }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await btn(page, '中文').click();
    await page.getByRole('heading', { name: '年度专注轨迹' }).waitFor();
  } finally {
    await app?.close();
    await rm(root, { recursive: true, force: true });
  }
});
