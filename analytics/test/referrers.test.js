// Where visitors came from, as Fathom reports it (lib/fathom.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { friendlyRef, mergeChannels } from '../lib/fathom.js';

test('no referrer is Direct', () => {
  assert.equal(friendlyRef(''), 'Direct');
  assert.equal(friendlyRef(null), 'Direct');
});

test('search engines are named', () => {
  assert.equal(friendlyRef('https://www.google.co.uk'), 'Google search');
  assert.equal(friendlyRef('https://google.com'), 'Google search');
  assert.equal(friendlyRef('https://www.bing.com'), 'Bing');
  assert.equal(friendlyRef('https://duckduckgo.com'), 'DuckDuckGo');
});

test('social sites are named one by one', () => {
  assert.equal(friendlyRef('https://m.facebook.com'), 'Facebook');
  assert.equal(friendlyRef('https://l.instagram.com'), 'Instagram');
  assert.equal(friendlyRef('https://lnkd.in'), 'LinkedIn');
  assert.equal(friendlyRef('https://t.co'), 'X (Twitter)');
});

test('ChatGPT is an AI assistant, not social media', () => {
  const label = friendlyRef('https://chatgpt.com');
  assert.match(label, /\(AI\)$/);
  assert.doesNotMatch(label, /Twitter/);
});

test('any other site shows as its plain address', () => {
  assert.equal(friendlyRef('https://www.yell.com'), 'yell.com');
});

test('hosts that share a label are added into one row, biggest first', () => {
  const rows = mergeChannels([
    { channel: 'Facebook', sessions: 3 },
    { channel: 'Google search', sessions: 10 },
    { channel: 'Facebook', sessions: 4 },
  ]);
  assert.deepEqual(rows.find(r => r.channel === 'Facebook'), { channel: 'Facebook', sessions: 7 });
  assert.equal(rows.length, 2);
  assert.equal(rows[0].channel, 'Google search');
});

test('Yahoo has a proper name', () => {
  assert.equal(friendlyRef('https://uk.search.yahoo.com'), 'Yahoo');
});

test('the site\'s own domain counts as Direct, not a referrer', () => {
  assert.equal(friendlyRef('https://www.iwpg.co.uk', 'iwpg.co.uk'), 'Direct');
  assert.equal(friendlyRef('https://shop.iwpg.co.uk', 'iwpg.co.uk'), 'Direct');
  assert.equal(friendlyRef('https://www.yell.com', 'iwpg.co.uk'), 'yell.com');
});
