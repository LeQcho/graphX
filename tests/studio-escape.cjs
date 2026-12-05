'use strict';

const assert = require('node:assert/strict');
const {setTimeout: delay} = require('node:timers/promises');
const {BrowserWindow} = require('electron');

async function waitFor(predicate, message) {
  const deadline = performance.now() + 5000;
  while (!await predicate()) {
    if (performance.now() >= deadline) assert.fail(message);
    await delay(25);
  }
}

// Exercised by GRAPHX_QA with its isolated project and the native output stopped.
async function checkStudioEscape(server, url) {
  const window = new BrowserWindow({show: false, webPreferences: {backgroundThrottling: false}});
  const page = window.webContents;
  const run = script => page.executeJavaScript(script);
  const escapeKey = {key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27};
  const keyEvent = (type, options = {}) =>
    page.debugger.sendCommand('Input.dispatchKeyEvent', {...escapeKey, type, ...options});
  const pressEscape = async () => {
    await keyEvent('rawKeyDown');
    await keyEvent('keyUp');
  };
  try {
    await window.loadURL(url);
    page.debugger.attach();
    await waitFor(() => run("Boolean(document.querySelector('[data-field=label]'))"), 'Studio did not load the inspector');

    const before = structuredClone(server.state.live);
    assert.ok(before.length, 'the loss of an on-air layer must be observable');
    // Count commands at the Studio boundary; every call still goes to the test server.
    await run(`window.qaClears = 0;
      const originalFetch = window.fetch;
      window.fetch = (url, options) => {
        if (url === '/api/action' && JSON.parse(options.body).type === 'clear') window.qaClears++;
        return originalFetch(url, options);
      };
      undefined;`);
    await run("document.querySelector('[data-field=label]').select()");
    await page.insertText('Brouillon clavier M1');
    await pressEscape();
    await waitFor(() => server.state.project.cues.some(cue => cue.label === 'Brouillon clavier M1'),
      'Escape during editing lost the draft');
    assert.equal(await run('window.qaClears'), 0, 'editing an inspector field must preserve the program');

    for (const selector of ['textarea[data-field=notes]', '#search-cues', '#filter-group']) {
      assert.ok(await run(`document.querySelector('${selector}').focus(); document.activeElement.matches('${selector}')`));
      await pressEscape();
      assert.equal(await run('window.qaClears'), 0, 'Escape must remain local to ' + selector);
    }
    await run(`const editable = document.createElement('div');
      editable.contentEditable = 'true';
      document.body.append(editable);
      editable.focus();`);
    await pressEscape();
    await run(`editable.remove();
      document.querySelector('#shortcuts').focus();
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Escape', bubbles: true, cancelable: true, isComposing: true
      }));
      document.activeElement.click();`);
    assert.ok(await run("document.querySelector('#modal').open"));
    await keyEvent('rawKeyDown');
    await keyEvent('keyUp');
    await waitFor(() => run("!document.querySelector('#modal').open"), 'Escape did not dismiss the dialog');
    await keyEvent('rawKeyDown', {autoRepeat: true});
    await keyEvent('keyUp');
    assert.equal(await run('window.qaClears'), 0, 'editing, composition and dialog dismissal must preserve the program');
    assert.deepEqual(server.state.live, before);

    await run("document.querySelector('#go-button').focus()");
    await pressEscape();
    await waitFor(() => server.state.live.length === 0, 'Escape outside editing did not clear the program');
    assert.equal(await run('window.qaClears'), 1, 'one deliberate Escape clears once');
  } finally {
    window.destroy();
  }
}

module.exports = {checkStudioEscape};
