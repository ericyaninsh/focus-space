import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { _electron as electron } from 'playwright';

const bundle = path.resolve(process.env.FOCUS_SPACE_TEST_APP || 'outputs/Focus Space 1.3.0/Focus Space.app');
const storage = 'focus-space.v1';
const hotkey = 'Control+Alt+Shift+B';

test('the packaged task input keeps preedit out of storage and persists committed Unicode', { timeout: 45_000 }, async () => {
  const profile = await mkdtemp(path.resolve('work/ime-test-'));
  const open = () => electron.launch({
    executablePath: path.join(bundle, 'Contents/MacOS/Focus Space'),
    args: [`--user-data-dir=${profile}`],
  });
  const read = page => page.evaluate(key => JSON.parse(localStorage.getItem(key)), storage);
  const waitForTask = (page, task) => page.waitForFunction(([key, value]) =>
    JSON.parse(localStorage.getItem(key))?.task === value, [storage, task], { timeout: 5000 });
  await writeFile(path.join(profile, 'desktop.json'), JSON.stringify({
    menuBar: true, keepRunning: true, mini: false, menuOnly: false, login: false, hotkeys: true,
    keys: { timer: hotkey, window: 'Control+Alt+Shift+G', mini: 'Control+Alt+Shift+J' },
  }));
  let app;
  try {
    app = await open();
    const main = await app.firstWindow();
    // Keep native focus routing deterministic without requiring the test app to steal focus.
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].isFocused = () => true;
    });
    await main.getByRole('button', { name: 'Start focus' }).click();
    await main.getByRole('button', { name: 'Pause', exact: true }).waitFor();
    await main.clock.install();
    const input = main.getByRole('textbox');
    await input.fill('Homepage design');
    await waitForTask(main, 'Homepage design');
    const before = (await read(main)).timer;
    const cdp = await main.context().newCDPSession(main);
    await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await input.evaluate(el => {
      window.compositionEvents = [];
      for (const phase of ['compositionstart', 'compositionupdate', 'compositionend']) {
        el.addEventListener(phase, event => window.compositionEvents.push(event.type));
      }
      window.imeTrace = [];
      for (const type of ['compositionstart', 'compositionupdate', 'compositionend', 'input', 'focus', 'blur']) {
        el.addEventListener(type, event => window.imeTrace.push([type, event.data, event.isComposing, el.value]));
      }
      el.select();
    });
    const ime = text => cdp.send('Input.imeSetComposition', {
      text, selectionStart: text.length, selectionEnd: text.length,
    });
    assert.equal(await app.evaluate(({ globalShortcut }, key) => globalShortcut.isRegistered(key), hotkey), true);
    await ime('shou');
    assert.equal(await input.inputValue(), 'shou');
    await ime('shou ye');
    assert.equal(await input.inputValue(), 'shou ye');
    const tick = await main.getByRole('timer').textContent();
    await main.clock.fastForward(2000);
    await main.waitForFunction(value => document.querySelector('[role=timer]').textContent !== value, tick);
    assert.equal(await input.inputValue(), 'shou ye');
    assert.equal((await read(main)).task, 'Homepage design', JSON.stringify(await main.evaluate(() => window.imeTrace)));
    const shortcutRegistered = () => app.evaluate(({ globalShortcut }, key) => globalShortcut.isRegistered(key), hotkey);
    assert.equal(await shortcutRegistered(), false);

    const handled = await input.evaluate(el => {
      const leaked = [];
      const listener = event => leaked.push(event.key);
      document.addEventListener('keydown', listener);
      const consumedByApp = ['Enter', ' ', 'Escape', 'ArrowDown', 'ArrowUp'].some(key =>
        !el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, isComposing: true })));
      document.removeEventListener('keydown', listener);
      return { consumedByApp, leaked };
    });
    assert.deepEqual(handled, { consumedByApp: false, leaked: [] });
    await cdp.send('Input.insertText', { text: '首页设计优化' });
    await waitForTask(main, '首页设计优化');
    assert.equal(await input.inputValue(), '首页设计优化');
    assert.ok((await main.evaluate(() => window.compositionEvents)).includes('compositionend'));
    await main.waitForFunction(() => document.activeElement?.tagName === 'INPUT');
    assert.equal(await shortcutRegistered(), true);
    assert.deepEqual((await read(main)).timer, before);

    await input.evaluate(el => el.select());
    await ime('qu xiao');
    await ime('');
    await main.waitForFunction(() => document.querySelector('.task input').value === '首页设计优化', undefined, { timeout: 5000 });
    assert.equal((await read(main)).task, '首页设计优化');

    const samples = ['Example 首页 UX 优化', '设计评审、修改与确认。', '首頁設計：版本 2.0 / #確認', '阅读计划 📚'];
    for (const text of samples) {
      await input.evaluate(el => el.select());
      await cdp.send('Input.insertText', { text });
      await waitForTask(main, text);
      assert.equal(await input.inputValue(), text);
    }
    await main.getByRole('button', { name: '中文', exact: true }).click();
    await main.waitForFunction(() => document.documentElement.lang === 'zh-CN');
    assert.equal(await input.inputValue(), '阅读计划 📚');
    await input.focus();
    await input.evaluate(el => el.setSelectionRange(el.value.length, el.value.length));
    await cdp.send('Input.dispatchKeyEvent', {
      type: 'rawKeyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8, nativeVirtualKeyCode: 51,
      commands: ['DeleteBackward'],
    });
    await cdp.send('Input.dispatchKeyEvent', {
      type: 'keyUp', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8, nativeVirtualKeyCode: 51,
    });
    await waitForTask(main, '阅读计划 ');
    await input.evaluate(el => el.setSelectionRange(el.value.length, el.value.length));
    await cdp.send('Input.insertText', { text: '📚' });
    await waitForTask(main, '阅读计划 📚');

    await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 1 }); });
    await app.close();
    app = await open();
    const reopened = await app.firstWindow();
    const restored = reopened.getByRole('textbox');
    await restored.waitFor();
    assert.equal(await restored.inputValue(), '阅读计划 📚');
    await reopened.getByRole('button', { name: '结束专注', exact: true }).click();
    await reopened.getByRole('alertdialog').getByRole('button', { name: '结束专注', exact: true }).click();
    await reopened.waitForFunction(key => JSON.parse(localStorage.getItem(key)).history.length === 1, storage);
    assert.equal((await read(reopened)).history[0].task, '阅读计划 📚');
  } finally {
    await app?.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 1 }); }).catch(() => {});
    await app?.close();
    await rm(profile, { recursive: true, force: true });
  }
});
