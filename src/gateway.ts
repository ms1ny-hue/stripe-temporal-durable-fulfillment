// Local-only webhook adapter. Trusted fixture order mapping is provisioned by the operator, not the caller.
import { createServer } from "node:http";
import { Connection, Client } from "@temporalio/client";
import { readFileSync } from "node:fs";
import { sandboxStripe, verifyPaymentEvent } from "./stripe";
import { payment, approval } from "./workflow";
import type { Order } from "./domain";
import { timingSafeEqual } from "node:crypto";
const key = process.env.STRIPE_SECRET_KEY,
  secret = process.env.STRIPE_WEBHOOK_SECRET,
  token = process.env.OPERATOR_TOKEN;
if (!key || !secret || !token || token.length < 32 || !process.env.ORDERS_FILE)
  throw Error(
    "Set sandbox key, webhook secret, 32+ character operator token and trusted ORDERS_FILE",
  );
const stripe = sandboxStripe(key);
const orders: Order[] = JSON.parse(
  readFileSync(process.env.ORDERS_FILE, "utf8"),
);
if (
  !Array.isArray(orders) ||
  orders.some(
    (o) =>
      !o.id ||
      !o.sessionId.startsWith("cs_test_") ||
      !Number.isSafeInteger(o.amount) ||
      o.amount <= 0 ||
      o.currency !== "usd" ||
      !["equipment", "education", "services"].includes(o.sector) ||
      typeof o.requiresApproval !== "boolean",
  )
)
  throw Error("Invalid trusted order file");
const conn = await Connection.connect({
  address: process.env.TEMPORAL_ADDRESS || "127.0.0.1:7233",
});
const client = new Client({ connection: conn });
const auth = (header: string | undefined) => {
  const a = Buffer.from(header || ""),
    b = Buffer.from("Bearer " + token);
  return a.length === b.length && timingSafeEqual(a, b);
};
const reply = (res: any, code: number, msg: string) => {
  res.writeHead(code, {
    "content-type": "application/json",
    "cache-control": "no-store",
  });
  res.end(JSON.stringify({ status: msg }));
};
createServer(async (req, res) => {
  try {
    if (req.method !== "POST") return reply(res, 404, "not found");
    let n = 0;
    const chunks = [];
    for await (const c of req) {
      n += c.length;
      if (n > 65536) return reply(res, 413, "too large");
      chunks.push(c);
    }
    const body = Buffer.concat(chunks);
    if (req.url === "/webhook") {
      let signal;
      try {
        signal = await verifyPaymentEvent(
          stripe,
          body,
          String(req.headers["stripe-signature"] || ""),
          secret,
          (id) => orders.find((o) => o.id === id),
        );
      } catch {
        return reply(res, 400, "verification failed");
      }
      if (!signal) return reply(res, 200, "ignored");
      await client.workflow
        .getHandle("fulfill:" + signal.orderId)
        .signal(payment, signal);
      return reply(res, 200, "accepted");
    }
    if (req.url === "/approve") {
      if (!auth(req.headers.authorization)) return reply(res, 403, "forbidden");
      const d = JSON.parse(body.toString());
      if (
        !orders.some((o) => o.id === d.orderId) ||
        typeof d.approved !== "boolean" ||
        typeof d.decisionId !== "string" ||
        d.decisionId.length > 100
      )
        return reply(res, 400, "invalid input");
      await client.workflow
        .getHandle("fulfill:" + d.orderId)
        .signal(approval, { decisionId: d.decisionId, approved: d.approved });
      return reply(res, 200, "accepted");
    }
    return reply(res, 404, "not found");
  } catch {
    return reply(res, 503, "not accepted; reconcile before retry");
  }
}).listen(8090, "127.0.0.1", () =>
  console.log("Local webhook gateway: 127.0.0.1:8090"),
);
