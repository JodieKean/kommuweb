const { webhooks } = require('stripe');
const { stripeEvent, acknowledge } = require('../lib/openai-ads');

module.exports = function stripeAds(req, res) {
  const secret = process.env.STRIPE_ADS_WEBHOOK_SECRET;
  if (!secret) return res.sendStatus(503);
  let event;
  try {
    event = webhooks.constructEvent(req.body, req.headers['stripe-signature'], secret);
  } catch (_) {
    return res.status(400).send('Invalid signature');
  }
  return acknowledge(stripeEvent(event), res);
};
