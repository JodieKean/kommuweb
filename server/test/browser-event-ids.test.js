const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');

const script = readFileSync(join(__dirname, '../../_includes/openai_events.html'), 'utf8')
  .replace(/<\/?script>/g, '')
  .replace(/\[\{% for item .*?endfor %\}\]/, '[{name:"KommuAssist2",sku:"ka2"}]')
  .replace('{{ page.name | jsonify }}', '"product.html"')
  .replace('{{ page.url | jsonify }}', '"/product/"');

function page() {
  const calls = [];
  const window = { crypto: webcrypto, oaiq: (...args) => calls.push(args) };
  const context = { window, localStorage: { getItem: () => 'en-MY' }, getCurrencyCode: () => 'MYR' };
  vm.runInNewContext(script, context);
  vm.runInNewContext(script, context);
  return { window, calls, ads: window.KommuAds };
}

test('one ID per milestone per document and per distinct cart addition', () => {
  const { ads, calls } = page();
  const line = { sku: 'ka2', prices: { MYR: 4999 } };
  for (let i = 0; i < 2; i++) ads.added(line, 1);
  for (let i = 0; i < 2; i++) ads.paymentInitiated(ads.checkout([line], 'MYR', 'one-off'));
  assert.deepEqual(calls.map(c => c[3].custom_event_name || c[1]),
    ['page_viewed', 'contents_viewed', 'items_added', 'items_added', 'checkout_started', 'payment_initiated']);
  const ids = calls.concat(page().calls).map(c => c[3].event_id);
  assert.ok(ids.every(id => typeof id === 'string' && id.length >= 32));
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(calls.at(-1)[2].amount, 499900);
});

test('failed pixel submission keeps the payment ID for a later attempt', () => {
  const { window, ads, calls } = page();
  const original = window.oaiq;
  window.oaiq = (...args) => { original(...args); throw Error('simulated failure'); };
  ads.paymentInitiated();
  window.oaiq = original;
  ads.paymentInitiated();
  ads.paymentInitiated();
  assert.equal(calls.length, 4);
  assert.equal(calls[2][3].event_id, calls[3][3].event_id);
});
