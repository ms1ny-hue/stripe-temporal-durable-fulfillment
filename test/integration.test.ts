import test from "node:test";
import assert from "node:assert/strict";
import { TestWorkflowEnvironment } from "@temporalio/testing";
import { Worker } from "@temporalio/worker";
import { fileURLToPath } from "node:url";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createActivities } from "../src/activities";
import { fulfill, payment, approval, status } from "../src/workflow";
import { fixtures, type Order } from "../src/domain";
const workflowsPath = fileURLToPath(
  new URL("../src/workflow.ts", import.meta.url),
);
const signal = (o: Order, paid = true, eventId = "evt_paid") => ({
  eventId,
  sessionId: o.sessionId,
  orderId: o.id,
  amount: o.amount,
  currency: o.currency,
  paid,
});
test(
  "Temporal: delayed payment, duplicate signals, approval, retry after committed activity, worker restart, timers and history replay",
  { timeout: 90000 },
  async (t) => {
    const env = await TestWorkflowEnvironment.createTimeSkipping();
    const dir = mkdtempSync(path.join(tmpdir(), "durable-fulfillment-"));
    let attempts = 0;
    const store = createActivities(path.join(dir, "outbox.sqlite"), () => {
      if (++attempts === 1) throw Error("Simulated crash after durable insert");
    });
    const q = "fulfillment-test";
    const make = () =>
      Worker.create({
        connection: env.nativeConnection,
        taskQueue: q,
        workflowsPath,
        activities: store.activities,
        maxCachedWorkflows: 0,
      });
    const start = (o: Order) =>
      env.client.workflow.start(fulfill, {
        workflowId: "fulfill:" + o.id,
        taskQueue: q,
        args: [o],
        workflowIdReusePolicy: "REJECT_DUPLICATE",
      });
    try {
      const first = await make();
      const o = fixtures[0];
      let h: any;
      await first.runUntil(async () => {
        h = await start(o);
        await h.signal(payment, signal(o, false, "evt_pending"));
        await h.signal(payment, signal(o, true, "evt_paid"));
        await h.signal(payment, signal(o, true, "evt_paid"));
        for (let i = 0; i < 40; i++) {
          const s = await h.query(status);
          if (s.phase === "waiting-approval") {
            assert.equal(s.received, 2);
            assert.equal(s.approved, null);
            return;
          }
          await new Promise((r) => setTimeout(r, 20));
        }
        throw Error("workflow did not reach approval wait");
      });
      assert.equal(store.rows().length, 0); // first worker stopped while order awaited approval
      const replacement = await make();
      await replacement.runUntil(async () => {
        await h.signal(approval, { decisionId: "human-1", approved: true });
        assert.deepEqual(await h.result(), {
          phase: "queued",
          outboxId: "fulfill:" + o.id,
        });
      });
      assert.equal(store.rows().length, 1);
      assert.equal(attempts, 2);
      const history = await h.fetchHistory();
      await Worker.runReplayHistory({ workflowsPath }, history);
      await t.test(
        "worker stop/restart restored waiting state, retry did not duplicate outbox, history replay succeeded",
        () => assert.equal(store.rows().length, 1),
      );
      const second = await make();
      await second.runUntil(async () => {
        const ed = fixtures[1],
          eh = await start(ed);
        await eh.signal(payment, {
          ...signal(ed),
          amount: 1,
          eventId: "evt_mismatch",
        });
        await eh.signal(payment, signal(ed, false, "evt_unpaid"));
        await env.sleep("2 days");
        await eh.signal(payment, signal(ed, true, "evt_delayed"));
        assert.equal((await eh.result()).phase, "queued");
        const sv = fixtures[2],
          sh = await start(sv);
        await sh.signal(payment, signal(sv));
        await sh.signal(approval, {
          decisionId: "operator-reject",
          approved: false,
        });
        assert.equal((await sh.result()).phase, "declined-review");
        const timeout = { ...ed, id: "timeout-001" };
        const th = await start(timeout);
        assert.equal((await th.result()).phase, "payment-review");
        const approvalTimeout = { ...sv, id: "approval-timeout" };
        const ah = await start(approvalTimeout);
        await ah.signal(payment, signal(approvalTimeout));
        assert.equal((await ah.result()).phase, "approval-review");
      });
      await t.test(
        "delayed education unlock, human decline and two durable timeouts",
        () => {
          assert.equal(store.rows().length, 2);
          assert.deepEqual(
            store.rows().map((r) => r.order_id),
            ["education-001", "equipment-001"],
          );
        },
      );
    } finally {
      store.close();
      await env.teardown();
      rmSync(dir, { recursive: true, force: true });
    }
  },
);
