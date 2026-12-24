import { Connection, Client } from "@temporalio/client";
import { readFileSync } from "node:fs";
import { fulfill } from "./workflow";
import type { Order } from "./domain";
const [file, id] = process.argv.slice(2);
if (!file || !id)
  throw Error("Usage: npx tsx src/start-order.ts trusted-orders.json ORDER_ID");
const orders: Order[] = JSON.parse(readFileSync(file, "utf8"));
const o = orders.find((x) => x.id === id);
if (
  !o ||
  !o.sessionId.startsWith("cs_test_") ||
  !Number.isSafeInteger(o.amount) ||
  o.amount <= 0 ||
  o.currency !== "usd" ||
  !["equipment", "education", "services"].includes(o.sector) ||
  typeof o.requiresApproval !== "boolean"
)
  throw Error("Invalid trusted order");
const connection = await Connection.connect({
  address: process.env.TEMPORAL_ADDRESS || "127.0.0.1:7233",
});
try {
  const client = new Client({ connection });
  const h = await client.workflow.start(fulfill, {
    workflowId: "fulfill:" + o.id,
    args: [o],
    taskQueue: "durable-fulfillment",
    workflowIdReusePolicy: "REJECT_DUPLICATE",
  });
  console.log("Started", h.workflowId);
} finally {
  await connection.close();
}
