import {
  condition,
  defineSignal,
  defineQuery,
  setHandler,
  proxyActivities,
} from "@temporalio/workflow";
import type { Order, PaymentSignal, ApprovalSignal } from "./domain";
import type { Activities } from "./activities";
export const payment = defineSignal<[PaymentSignal]>("payment");
export const approval = defineSignal<[ApprovalSignal]>("approval");
export const status = defineQuery<{
  phase: string;
  paid: boolean;
  approved: boolean | null;
  received: number;
  rejected: number;
}>("status");
const { enqueueFulfillment } = proxyActivities<Activities>({
  startToCloseTimeout: "10 seconds",
  retry: { initialInterval: "1 second", maximumAttempts: 4 },
});
export async function fulfill(
  order: Order,
): Promise<{ phase: string; outboxId?: string }> {
  let phase = "waiting-payment",
    paid = false,
    approved: boolean | null = order.requiresApproval ? null : true,
    rejected = 0;
  const seen = new Set<string>(),
    decisions = new Set<string>();
  setHandler(payment, (e) => {
    if (seen.has(e.eventId)) return;
    seen.add(e.eventId);
    if (
      e.orderId !== order.id ||
      e.sessionId !== order.sessionId ||
      e.amount !== order.amount ||
      e.currency !== order.currency
    ) {
      rejected++;
      return;
    }
    if (e.paid) paid = true;
  });
  setHandler(approval, (e) => {
    if (
      !order.requiresApproval ||
      decisions.has(e.decisionId) ||
      approved !== null
    )
      return;
    decisions.add(e.decisionId);
    approved = e.approved;
  });
  setHandler(status, () => ({
    phase,
    paid,
    approved,
    received: seen.size,
    rejected,
  }));
  if (!(await condition(() => paid, "7 days"))) {
    phase = "payment-review";
    return { phase };
  }
  if (order.requiresApproval) {
    phase = "waiting-approval";
    if (!(await condition(() => approved !== null, "48 hours"))) {
      phase = "approval-review";
      return { phase };
    }
    if (!approved) {
      phase = "declined-review";
      return { phase };
    }
  }
  phase = "committing-fulfillment";
  try {
    const outboxId = await enqueueFulfillment(order);
    phase = "queued";
    return { phase, outboxId };
  } catch {
    phase = "fulfillment-review";
    return { phase };
  }
}
