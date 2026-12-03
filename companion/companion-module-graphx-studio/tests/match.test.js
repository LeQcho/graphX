'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const { createServer } = require('../../../app/server.cjs');
const { GraphXClient } = require('../src/client');
const { definitions } = require('../src/definitions');
const { variables, dispatch } = require('../src/control');

test('tournament presets operate the on-air match through the Companion client', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'graphx-match-deck-'));
  const server = createServer({ dataDir: dir });
  let client;
  try {
    const url = await server.listen();
    const file = await fs.readFile(path.join(__dirname, '../../../examples/Tournoi-baby-foot.graphx'), 'utf8');
    const imported = await fetch(url + '/api/import', { method: 'POST', headers: {'Content-Type':'application/json'}, body: file });
    assert.ok(imported.ok);
    client = new GraphXClient({ port: new URL(url).port });
    const connected = once(client, 'state');
    client.start();
    await connected;
    let lastError;
    const module = { label: 'graphx', client, log() {}, setVariableDefinitions() {},
      setPresetDefinitions() {}, setFeedbackDefinitions() {}, setActionDefinitions() {},
      setVariableValues(values) { lastError = values.last_error; } };
    const { presets, actions } = definitions(module);
    const page = JSON.parse(await fs.readFile(path.join(__dirname, '../../profiles/graphX-BABY-FOOT-XL.companionconfig'), 'utf8'));
    assert.deepEqual(page.page.gridSize, { minColumn: 0, maxColumn: 7, minRow: 0, maxRow: 3 });
    const buttons = Object.values(page.page.controls).flatMap(Object.values);
    assert.equal(buttons.length, 16);
    for (const button of buttons) {
      const preset = presets[button.presetRef.presetId];
      assert.ok(preset, button.presetRef.presetId);
      const commands = button.steps[0].action_sets.down.map(action => ({
        actionId: action.definitionId,
        options: Object.fromEntries(Object.entries(action.options).map(([key, option]) => [key, option.value]))
      }));
      assert.deepEqual(commands, preset.steps[0].down);
    }
    async function press(id) {
      const { actionId, options } = presets[id].steps[0].down[0];
      await actions[actionId].callback({ options });
    }
    const command = body => client.execute((_, send) => send(body));
    const read = () => variables(client.state, client.now());
    const goal = 'match_score_score-match_';
    const watch = 'watch_chrono-match_';
    await press(goal + 'home_1');
    assert.match(lastError, /hors antenne/);
    await command({ type: 'go', id: 'match' });
    await command({ type: 'select', id: 'pause-tournoi' });
    await command({ type: 'edit', id: 'score-match', patch: { title: 'Brouillon' } });
    for (const side of ['home', 'away']) {
      await press(goal + side + '_1');
      assert.equal(lastError, '');
      assert.equal(read()['cue_score-match_score_' + side], 1);
      await press(goal + side + '_-1');
      await press(goal + side + '_-1');
      assert.equal(read()['cue_score-match_score_' + side], 0);
    }
    assert.equal(read()['cue_score-match_team_home'], 'Les Rouges');
    await press(watch + '10');
    await press(watch + '-1');
    assert.equal(read()['cue_chrono-match_stopwatch_text'], '00:09');
    await press(watch + 'start');
    const startedAt = client.state.live.find(x => x.cue.type === 'stopwatch').clockStartedAt;
    await press(watch + 'start');
    assert.equal(client.state.live.find(x => x.cue.type === 'stopwatch').clockStartedAt, startedAt);
    await press(watch + '1');
    assert.equal(read()['cue_chrono-match_stopwatch_status'], 'EN JEU');
    await press(watch + 'pause');
    assert.equal(read()['cue_chrono-match_stopwatch_status'], 'PAUSE');
    await press(watch + '-10');
    await press(watch + '-10');
    assert.equal(read()['cue_chrono-match_stopwatch_text'], '00:00');
    await press(watch + '10');
    await press(watch + 'reset');
    assert.equal(read()['cue_chrono-match_stopwatch_text'], '00:00');
    assert.equal(read()['cue_chrono-match_stopwatch_status'], 'PRÊT');
    await press('scene_match-minuteur');
    const timer = () => client.state.live.find(x => x.cue.type === 'timer' && !x.exitingAt);
    assert.notEqual(timer().timerPausedAt, null);
    assert.equal(read()['cue_chrono-match_match_clock_text'], '03:00');
    assert.equal(variables(client.state,client.now()+30000)['cue_chrono-match_match_clock_text'], '03:00');
    await press(watch + 'start');
    assert.equal(timer().timerPausedAt, null);
    assert.equal(variables(client.state,client.now()+30000)['cue_chrono-match_match_clock_text'], '02:30');
    await press(watch + 'pause');
    assert.equal(read()['cue_chrono-match_match_clock_status'], 'PAUSE');
    await press(watch + '-10');
    assert.equal(read()['cue_chrono-match_match_clock_text'], '02:50');
    await press(watch + 'reset');
    assert.equal(read()['cue_chrono-match_match_clock_status'], 'PRÊT');
    assert.equal(read()['cue_chrono-match_match_clock_text'], '03:00');
    const oldKey = client.state.live.find(x => x.cue.type === 'score').key;
    await command({ type: 'go', id: 'match' });
    await assert.rejects(client.execute((s, send) => dispatch(s, send, 'score',
      { target: 'score-match', side: 'home', amount: 1, liveOnly: true }, { matchKey: oldKey })), /match a changé/);
    assert.equal(read()['cue_score-match_score_home'], 0);
  } finally {
    client?.stop();
    await server.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});
