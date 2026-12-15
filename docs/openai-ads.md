# Kommu conversion tracking

## Browser checks

The existing pixel sends page_viewed once per page load and contents_viewed on the KA2 overview and purchase pages. In Ads Manager, open Event Stream, select My first pixel and start polling. Test each flow without an ad blocker on staging.

- Add one Second Car Kit in MYR, then press +. Expect two items_added events, each with quantity 1 and amount 36000. Decreasing quantity or replacing a configured KA2 does not add an item.
- Enter checkout with two KA2 units at RM4,999 and four kits at RM360. Expect one checkout_started with amount 1143800 before shipping and later discounts. Each line has a catalogue SKU, product name, unit amount, currency and quantity. The KA2 product name includes the payment plan. Test with the actual browser SDK and check for validation failures before release. Check that reload and history navigation do not repeat it.
- Rent-to-own uses deposit plus the first instalment, excluding any unrelated accessory cart. Verify against current promotions. The custom event payment_initiated fires once per checkout page after a valid form opens Razorpay or redirects to Stripe Checkout. Verify the custom event name in Event Stream. An invalid form or failed payment-session request should send nothing. Retry on the same page should not duplicate it. The custom event repeats the checkout line items, currency and subtotal before shipping and subsequent discounts. This measures a handoff, not confirmed payment. Email matching depends on the pixel’s automatic advanced matching and measurement consent settings.
- Amounts use minor units. Item additions include only the incremental value. No payment amount is inferred from the success page.

Each browser measure call includes an explicit random event_id in the options object. Page, product, checkout and payment milestones are scoped to the current document. Each additional cart action gets a fresh ID even for the same SKU. Transport retries should carry the original ID. Check IDs on outgoing requests when debugging, since Event Stream can show multiple receipts.

## Confirmed purchases

Production checkout goes to the Go payment service at `aws.kommu.ai`. The Node server in this repository is a reference implementation. Stripe uses the existing signed webhook and the JSON checkout route. Curlec uses the existing callback and confirms the captured payment and invoice with the provider API.

- The website forwards only the Pixel's available first-party attribution references with checkout. The Pixel clears those cookies on measurement opt-out. The payment service sends no email hashes, contact details or vehicle selections.
- `order_created` uses the amount the provider actually captured, in minor units. A rent-to-own purchase counts only on the first paid invoice, which can include both the deposit and first instalment. Renewals are excluded.
- The server uses stable payment or Stripe session IDs and stores the reporting job separately from receipts, PaymentComplete and shipping. A separate Lambda sends the conversion. The payment success page does not send a browser purchase event.
- Only new tagged checkouts are eligible. Validation jobs stay validation-only, and developer test purchases are excluded from live reporting.

In Ads Manager, select **My first pixel** in Event Stream and look for the next genuine `order_created` event. Compare its event ID, amount and currency with the payment provider. An accepted event does not by itself establish ad attribution. Validation-only requests do not appear in the normal Event Stream.

[Pixel reference](https://developers.openai.com/ads/measurement-pixel) · [Conversions API](https://developers.openai.com/ads/conversions-api)
