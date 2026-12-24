import test from "node:test";
import assert from "node:assert/strict";
import { sandboxStripe, verifyPaymentEvent } from "../src/stripe";
import { fixtures } from "../src/domain";
const o = fixtures[0],
  stripe = sandboxStripe("sk_test_fixture_not_real"),
  secret = "whsec_fixture_not_real";
const raw = Buffer.from(
  JSON.stringify({
    id: "evt_fixture",
    type: "checkout.session.completed",
    livemode: false,
    data: { object: { id: o.sessionId, client_reference_id: o.id } },
  }),
);
const signature = stripe.webhooks.generateTestHeaderString({
  payload: raw.toString(),
  secret,
});
const canonical = {
  id: o.sessionId,
  client_reference_id: o.id,
  metadata: { order_id: o.id },
  mode: "payment",
  amount_total: o.amount,
  currency: o.currency,
  livemode: false,
  payment_status: "paid",
};
const mock = (patch = {}) =>
  ({
    webhooks: stripe.webhooks,
    checkout: {
      sessions: { retrieve: async () => ({ ...canonical, ...patch }) },
    },
  }) as any;
test("official Stripe SDK verifies HMAC and adapter retrieves canonical paid state", async () => {
  const result = await verifyPaymentEvent(
    mock(),
    raw,
    signature,
    secret,
    (id) => (id === o.id ? o : undefined),
  );
  assert.equal(result?.paid, true);
  assert.equal(result?.eventId, "evt_fixture");
});
test("Stripe adapter rejects bad signature, live keys, modified amount, mismatched tenant and live canonical session", async () => {
  assert.throws(() => sandboxStripe("sk_live_not_real"));
  await assert.rejects(
    verifyPaymentEvent(mock(), raw, "invalid", secret, () => o),
  );
  for (const patch of [
    { amount_total: 1 },
    { client_reference_id: "other" },
    { livemode: true },
    { metadata: { order_id: "other" } },
  ])
    await assert.rejects(
      verifyPaymentEvent(mock(patch), raw, signature, secret, () => o),
    );
});
test("unpaid canonical session stays unpaid despite completed event", async () =>
  assert.equal(
    (
      await verifyPaymentEvent(
        mock({ payment_status: "unpaid" }),
        raw,
        signature,
        secret,
        () => o,
      )
    )?.paid,
    false,
  ));
