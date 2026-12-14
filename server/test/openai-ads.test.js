const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash, createHmac } = require('node:crypto');
const { curlecEvent, stripeEvent, sendOrder } = require('../src/lib/openai-ads');
const metadata = { openai_store: 'kommu', email: ' Ada@Example.org ', ic: 'private' };
const payment = { id: 'p1', order_id: 'o1', status: 'captured', amount: 499900, currency: 'MYR' };
const order = { id: 'o1', status: 'paid', notes: metadata };
const paid = { event: 'order.paid', created_at: 1760000000,
  payload: { order: { entity: order }, payment: { entity: payment } } };

test('only confirmed Kommu payments, provider amount and stable retry ID', () => {
  const event = curlecEvent(paid);
  assert.equal(event.type, 'order_created');
  assert.equal(event.data.amount, 499900);
  assert.deepEqual(event.user.emails_sha256, [createHash('sha256').update('ada@example.org').digest('hex')]);
  assert.doesNotMatch(JSON.stringify(event), /private|@/);
  assert.equal(event.id, curlecEvent(paid).id);
  assert.equal(curlecEvent({ ...paid, event: 'payment.authorized' }), undefined);
  const other = structuredClone(paid);
  other.payload.order.entity.notes = {};
  assert.equal(curlecEvent(other), undefined);
  other.payload.order.entity.notes = metadata;
  other.payload.payment.entity.status = 'authorized';
  assert.equal(curlecEvent(other), undefined);
});

test('first rent-to-own payment only uses submitted email', () => {
  const sub = { paid_count: 1, notes: metadata };
  const event = { event: 'subscription.charged', created_at: 1760000000, payload: {
    subscription: { entity: sub }, payment: { entity: { ...payment, amount: 217400 } }
  }};
  const purchase = curlecEvent(event);
  assert.equal(purchase.data.amount, 217400);
  assert.deepEqual(purchase.user.emails_sha256, [createHash('sha256').update('ada@example.org').digest('hex')]);
  assert.doesNotMatch(JSON.stringify(purchase), /private|@/);
  sub.paid_count++;
  assert.equal(curlecEvent(event), undefined);
});

test('missing email and legacy no do not send matching data', () => {
  const copy = structuredClone(paid);
  const notes = copy.payload.order.entity.notes;
  notes.openai_email_opt_in = 'no';
  assert.equal(curlecEvent(copy).user, undefined);
  delete notes.openai_email_opt_in;
  notes.email = '  ';
  assert.equal(curlecEvent(copy).user, undefined);
});

test('Stripe delayed payment and completed notification share a single session ID', () => {
  const session = { id: 'cs_x', metadata, customer_details: { email: ' Ada@Example.org ' }, amount_total: 129900, currency: 'usd', mode: 'payment' };
  const e = { livemode: true, created: 1760000000, type: 'checkout.session.completed', data: { object: session } };
  assert.equal(stripeEvent(e), undefined);
  session.payment_status = 'paid';
  const event = stripeEvent(e);
  assert.deepEqual(event.user.emails_sha256, [createHash('sha256').update('ada@example.org').digest('hex')]);
  assert.doesNotMatch(JSON.stringify(event), /@/);
  assert.deepEqual(event.data, { type: 'contents', amount: 129900, currency: 'USD' });
  e.type = 'checkout.session.async_payment_succeeded';
  assert.equal(stripeEvent(e).id, event.id);
});

test('verify both webhook signatures and mock CAPI delivery', async t => {
  process.env.STRIPE_ADS_WEBHOOK_SECRET = 'test_secret';
  process.env.RAZORPAY_WEBHOOK_SECRET = 'test_secret';
  process.env.OPENAI_ADS_CONVERSION_KEY = 'test_only';
  process.env.OPENAI_ADS_VALIDATE_ONLY = 'true';
  const calls = [];
  t.mock.method(global, 'fetch', async (_, options) => {
    calls.push(JSON.parse(options.body));
    return { ok: true };
  });
  const response = { status(code) { this.code = code; return this; }, send() {}, json() { this.code = 200; } };
  const webhook = require('../src/routes/webhook');
  const body = Buffer.from(JSON.stringify(paid));
  await webhook({ body, headers: {} }, response);
  assert.equal(response.code, 400);
  const signature = createHmac('sha256', 'test_secret').update(body).digest('hex');
  await webhook({ body, headers: { 'x-razorpay-signature': signature } }, response);
  assert.equal(response.code, 200);
  const stripe = require('../src/routes/stripe-ads');
  const payload = JSON.stringify({ type: 'checkout.session.completed', created: 1760000000,
    data: { object: { id: 'cs_1', metadata, payment_status: 'paid', mode: 'payment', amount_total: 129900, currency: 'usd' } } });
  const header = require('stripe').webhooks.generateTestHeaderString({ payload, secret: 'test_secret' });
  await stripe({ body, headers: { 'stripe-signature': header } }, response);
  assert.equal(response.code, 400);
  await stripe({ body: Buffer.from(payload), headers: { 'stripe-signature': header } }, response);
  assert.equal(response.code, 200);
  assert.equal(calls.length, 2);
  assert.ok(calls.every(c => c.validate_only && c.events.length === 1));
  delete process.env.OPENAI_ADS_CONVERSION_KEY;
  await sendOrder(curlecEvent(paid));
  assert.equal(calls.length, 2);
});
