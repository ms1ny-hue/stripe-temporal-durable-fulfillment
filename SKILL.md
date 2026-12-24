---
name: durable-payment-fulfillment
description: Implement a durable, sandbox-only payment-to-fulfillment intent with Temporal and a transactional outbox.
---

## Use this skill when
A successful payment needs a later business action: equipment dispatch, enrollment, customer onboarding or a work order. It must tolerate delayed payment, duplicates, worker restarts and a human decision.

## Procedure
1. Treat payment provider evidence and the business order as separate records. Bind a known sandbox Checkout Session to order ID, amount, currency and customer authorization before accepting its events.
2. Verify raw webhook signatures at the trusted gateway, fetch the canonical session, reject mismatches and live-mode data, and send only normalized payment facts to a stable order Workflow ID. Keep the Temporal namespace private. Never send secrets to the workflow history.
3. Register deterministic signal/query handlers. Wait for paid state, then any required approval; use durable timeouts for manual review, not an automatic refund. Reject duplicate event IDs and later approval overrides.
4. Put every non-deterministic external operation in an Activity. Write a unique, durable outbox key before returning. Retrying after a committed write must return the same identity; reject conflicting payloads. Actual delivery needs downstream idempotency or reconciliation, not merely an Activity retry.
5. Demonstrate on fixtures: pending then paid, wrong amount, duplicate, stopped worker and replacement, failure after commit, human rejection and timeout. Replay real workflow history. State whether Stripe retrieval and actual delivery were simulated or connected. Ask before creating a paid resource, using live credentials, or dispatching anything.
