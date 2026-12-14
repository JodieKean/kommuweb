# Kommu conversion tracking

## Browser checks

The existing pixel sends page_viewed once per page load and contents_viewed on the KA2 overview and purchase pages. In Ads Manager, open Event Stream, select My first pixel and start polling. Test each flow without an ad blocker on staging.

- Add one Second Car Kit in MYR, then press +. Expect two items_added events, each with quantity 1 and amount 36000. Decreasing quantity or replacing a configured KA2 does not add an item.
- Enter checkout with two KA2 units at RM4,999 and four kits at RM360. Expect one checkout_started with amount 1143800 before shipping and later discounts. Each line has a catalogue SKU, product name, unit amount, currency and quantity. The KA2 product name includes the payment plan. Test with the actual browser SDK and check for validation failures before release. Check that reload and history navigation do not repeat it.
- Rent-to-own uses deposit plus the first instalment, excluding any unrelated accessory cart. Verify against current promotions. The custom event payment_initiated fires once per checkout page after a valid form opens Razorpay or a Stripe checkout window. Verify the custom event name in Event Stream. An invalid form, failed order request or blocked popup should send nothing. Retry on the same page should not duplicate it. The custom event repeats the checkout line items, currency and subtotal before shipping and subsequent discounts. This measures a handoff, not confirmed payment. Email matching depends on the pixel’s automatic advanced matching and measurement consent settings.
- Amounts use minor units. Item additions include only the incremental value. No payment amount is inferred from the success page.

Each browser measure call includes an explicit random event_id in the options object. Page, product, checkout and payment milestones are scoped to the current document. Each additional cart action gets a fresh ID even for the same SKU. Transport retries should carry the original ID. Check IDs on outgoing requests when debugging, since Event Stream can show multiple receipts.

## Payment service deployment

The static site alone cannot report paid orders. Confirm which service handles production traffic at aws.kommu.ai. Deploy the server directory with npm ci or port these handlers to the active payment service if it is a separate Lambda. Keep the current fulfilment and Meta handlers.

1. In Ads Manager create a Conversions API key for My first pixel. Store OPENAI_ADS_CONVERSION_KEY only in the backend secret manager. Start with OPENAI_ADS_VALIDATE_ONLY=true. Never commit secrets or put them in the Jekyll build.
2. Subscribe the signed Razorpay endpoint /curlec/webhook to order.paid and subscription.charged. Configure RAZORPAY_WEBHOOK_SECRET. The order and subscription creation services must set notes.openai_store to kommu and retain the submitted email in existing notes for matching. Use the initial captured payment only. Verify the provider includes the deposit in this charge before interpreting it as total initial revenue.
3. The Stripe session creator at /stripe/checkout is outside this repo. For Kommu checkouts set session metadata.openai_store to kommu. Use the checkout email on the session. Register /stripe/ads-webhook for checkout.session.completed and checkout.session.async_payment_succeeded and set STRIPE_ADS_WEBHOOK_SECRET to this endpoint's signing secret. Preserve the raw request bytes at both endpoints.
4. Run npm test in server. Send signed test-mode notifications with validation enabled. Verify HTTP success and delivery to the validation endpoint. Test failed payments, repeats, and present and missing emails. The sender uses a stable payment or session ID for retries. Missing conversion key disables delivery. A failed API request asks the payment provider to retry.
5. Use live webhook secrets in production, exclude test-mode notifications, and set OPENAI_ADS_VALIDATE_ONLY=false only after validation. Check one genuine payment in Event Stream and reconcile it to the provider amount. A received event does not establish ad attribution.
6. Configure the reporting events in Ads Manager if needed. Review the existing automatic advanced matching setting separately. Apply the site’s measurement consent and privacy preferences before enabling server matching. For new orders the server automatically hashes available checkout emails. Legacy orders marked no retain that preference.

No customer names, addresses, ICs, vehicle selections or raw emails are added to OpenAI event data. The backend trims and lowercases the submitted email and hashes it with SHA-256. Purchases without an identifier may have limited attribution.

[Pixel reference](https://developers.openai.com/ads/measurement-pixel) · [Conversions API](https://developers.openai.com/ads/conversions-api)
