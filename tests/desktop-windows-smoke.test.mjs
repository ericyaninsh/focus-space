import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron } from 'playwright';

test('installed Windows app works offline and retains Chinese input and history', {
  skip: process.platform !== 'win32', timeout: 60_000,
}, async () => {
  const executablePath = process.env.FOCUS_SPACE_TEST_EXE;
  assert.ok(executablePath, 'Set FOCUS_SPACE_TEST_EXE to the installed Focus Space.exe');
  const profile = await mkdtemp(path.join(os.tmpdir(), 'focus-space-smoke-'));
  const launch = () => electron.launch({ executablePath, args: ['--user-data-dir=' + profile] });
  let app;
  try {
    app = await launch();
    const page = await app.firstWindow();
    const button = name => page.getByRole('button', { name, exact: true });
    await page.getByRole('timer').getByText('50:00').waitFor();
    assert.equal(page.url(), 'focus-space://app/');
    assert.equal(await page.evaluate(() => window.focusSpaceDesktop.platform), 'win32');
    assert.equal(await page.evaluate(() => localStorage.getItem('focus-space.v1')), null);
    await button('Settings').click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('switch', { name: 'Show timer in system tray' }).waitFor();
    assert.equal(await dialog.getByText('Launch at login', { exact: true }).count(), 0);
    assert.equal(await dialog.getByRole('button', { name: 'Install Focus Space' }).count(), 0);
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await page.getByRole('textbox').focus();
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.imeSetComposition', { text: 'zhong', selectionStart: 5, selectionEnd: 5 });
    await cdp.send('Input.insertText', { text: '中文测试' });
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('focus-space.v1'))?.task === '中文测试');
    await page.clock.install();
    await button('Start focus').click();
    await button('Pause').waitFor();
    await page.clock.fastForward(62_000);
    await button('End session').click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'End session', exact: true }).click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('focus-space.v1'))?.history.length === 1);
    await button('中文').click();
    await page.waitForFunction(() => document.documentElement.lang === 'zh-CN');
    await app.close();
    app = await launch();
    const next = await app.firstWindow();
    await next.waitForFunction(() => document.documentElement.lang === 'zh-CN');
    const history = await next.evaluate(() => JSON.parse(localStorage.getItem('focus-space.v1')).history);
    assert.equal(history[0].task, '中文测试');
  } finally {
    await app?.close().catch(() => {});
    await rm(profile, { recursive: true, force: true, maxRetries: 3 });
  }
});
