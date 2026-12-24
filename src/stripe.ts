import Stripe from "stripe";
import type { Order, PaymentSignal } from "./domain";
export function sandboxStripe(key: string) {
  if (!/^(sk|rk)_test_/.test(key)) throw Error("Sandbox keys only");
  return new Stripe(key);
}
export async function verifyPaymentEvent(
  stripe: Pick<Stripe, "webhooks" | "checkout">,
  raw: Buffer,
  signature: string,
  secret: string,
  findOrder: (id: string) => Order | undefined,
): Promise<PaymentSignal | null> {
  const event = stripe.webhooks.constructEvent(raw, signature, secret);
  if (event.livemode) throw Error("Live event refused");
  if (
    ![
      "checkout.session.completed",
      "checkout.session.async_payment_succeeded",
      "checkout.session.async_payment_failed",
    ].includes(event.type)
  )
    return null;
  const payload = event.data.object as Stripe.Checkout.Session;
  const id = payload.client_reference_id;
  const order = id && findOrder(id);
  if (!order) return null;
  if (payload.id !== order.sessionId) throw Error("Session mismatch");
  const s = await stripe.checkout.sessions.retrieve(payload.id);
  if (
    s.livemode ||
    s.id !== order.sessionId ||
    s.client_reference_id !== order.id ||
    s.metadata?.order_id !== order.id ||
    s.mode !== "payment" ||
    s.amount_total !== order.amount ||
    s.currency !== order.currency
  )
    throw Error("Canonical session mismatch");
  return {
    eventId: event.id,
    sessionId: s.id,
    orderId: order.id,
    amount: order.amount,
    currency: order.currency,
    paid: s.payment_status === "paid",
  };
}
