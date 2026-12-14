const { createHash } = require('node:crypto');

function orderEvent(provider, id, seconds, amount, currency, metadata, email) {
  if (metadata?.openai_store !== 'kommu' || !id || !Number.isSafeInteger(seconds) ||
      !Number.isSafeInteger(amount) || amount <= 0 || !/^[A-Za-z]{3}$/.test(currency || '')) return;
  const event = {
    id: provider + '_' + id,
    type: 'order_created',
    timestamp_ms: seconds * 1000,
    action_source: 'web',
    source_url: 'https://kommu.ai/checkout/',
    data: { type: 'contents', amount, currency: currency.toUpperCase() }
  };
  // Respect a previous checkout's explicit no on delayed notifications.
  if (metadata.openai_email_opt_in !== 'no' && typeof email === 'string' && email.trim()) {
    const hash = createHash('sha256').update(email.trim().toLowerCase()).digest('hex');
    event.user = { emails_sha256: [hash] };
  }
  return event;
}

// Call only after verifying the payment provider's signature.
function curlecEvent(event) {
  const p = event.payload?.payment?.entity;
  if (!p || p.status !== 'captured' || !p.id) return;
  let metadata;
  if (event.event === 'order.paid') {
    const order = event.payload.order?.entity;
    if (!order?.id || order.id !== p.order_id || order.status !== 'paid') return;
    metadata = order.notes;
  } else if (event.event === 'subscription.charged') {
    const sub = event.payload.subscription?.entity;
    if (sub?.paid_count !== 1) return; // skip renewals
    metadata = sub.notes;
  } else return;
  return orderEvent('curlec', p.id, event.created_at, p.amount, p.currency, metadata, metadata?.email);
}

function stripeEvent(event) {
  if (!['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(event.type)) return;
  const s = event.data?.object;
  if (s?.payment_status !== 'paid' || s.mode !== 'payment') return;
  if (!event.livemode && process.env.OPENAI_ADS_VALIDATE_ONLY !== 'true') return;
  return orderEvent('stripe', s.id, event.created, s.amount_total, s.currency, s.metadata,
    s.customer_details?.email || s.customer_email);
}

async function sendOrder(event) {
  const key = process.env.OPENAI_ADS_CONVERSION_KEY;
  if (!event || !key) return;
  const response = await fetch('https://bzr.openai.com/v1/events?pid=8SeARA3w4wed8dtCLVF4TB', {
    method: 'POST',
    signal: AbortSignal.timeout(3000),
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      validate_only: process.env.OPENAI_ADS_VALIDATE_ONLY === 'true',
      events: [event]
    })
  });
  if (!response.ok) throw Error('Conversion delivery failed');
}

async function acknowledge(event, res) {
  try {
    await sendOrder(event);
    return res.json({ status: 'ok' });
  } catch (_) {
    // Retry the signed notification with the same event ID. Never log the payload.
    console.warn('OpenAI Ads delivery failed, requesting webhook retry');
    return res.status(503).send('Retry delivery');
  }
}

module.exports = { curlecEvent, stripeEvent, sendOrder, acknowledge };
