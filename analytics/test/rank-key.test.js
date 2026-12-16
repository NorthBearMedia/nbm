// "Remove key" in Settings must stop the Bright Data rank check, even
// when the key was set in the server's settings (the environment).
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.BRIGHTDATA_API_KEY = 'key-from-server-settings';
const { getRankKey, removeRankKey, saveSettings, setupStatus } = await import('../lib/runtime-config.js');
const { runRankChecks } = await import('../lib/rank-check.js');

test('Remove key switches the rank check off and a new key switches it on', async () => {
  assert.equal(getRankKey(), 'key-from-server-settings');

  removeRankKey();
  assert.equal(getRankKey(), '');
  assert.equal(setupStatus().settings.rank_key_set, false);

  // Nothing is sent to Bright Data while it is off.
  let sent = 0;
  const run = await runRankChecks({ lookupImpl: async () => { sent++; return {}; }, notify: false });
  assert.equal(run.ran, false);
  assert.equal(sent, 0);

  // Saving the Settings form with the key box left blank keeps it off.
  saveSettings({ brightdata_api_key: '' });
  assert.equal(getRankKey(), '');

  // Only saving a key switches it back on.
  saveSettings({ brightdata_api_key: 'new-key' });
  assert.equal(getRankKey(), 'new-key');
});
