import { Connection, Client } from "@temporalio/client";
import { fixtures } from "./domain";
import { fulfill, payment, approval, status } from "./workflow";
const connection = await Connection.connect({
  address: process.env.TEMPORAL_ADDRESS || "127.0.0.1:7233",
});
const client = new Client({ connection });
try {
  const stamp = Date.now();
  for (const fixture of fixtures) {
    const order = { ...fixture, id: fixture.id + "-" + stamp };
    const handle = await client.workflow.start(fulfill, {
      workflowId: "fulfill:" + order.id,
      taskQueue: "durable-fulfillment",
      args: [order],
      workflowIdReusePolicy: "REJECT_DUPLICATE",
    });
    const signal = {
      eventId: "evt_demo_" + order.id,
      sessionId: order.sessionId,
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      paid: false,
    };
    await handle.signal(payment, signal);
    await handle.signal(payment, {
      ...signal,
      eventId: signal.eventId + "_paid",
      paid: true,
    });
    await handle.signal(payment, {
      ...signal,
      eventId: signal.eventId + "_paid",
      paid: true,
    });
    if (order.requiresApproval)
      await handle.signal(approval, {
        decisionId: "approve_" + order.id,
        approved: true,
      });
    console.log(order.sector, await handle.result());
  }
} finally {
  await connection.close();
}
