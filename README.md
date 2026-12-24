# Stripe + Temporal durable fulfillment

A reference implementation for the moment after checkout: **deliver the purchased outcome once, even when payment confirmation is delayed, an approval is needed, or a worker stops.** The application uses the Temporal TypeScript SDK for durable orchestration, Stripe's official SDK for sandbox webhook verification and canonical session retrieval, and a SQLite outbox for a unique downstream fulfillment intent.

[Open the interactive offline example](https://ms1ny-hue.github.io/stripe-temporal-durable-fulfillment/) · [Agentic Finance HQ](https://agenticfinancehq.com)

![Architecture diagram](docs/architecture.svg)

| Example | Paid outcome | Human checkpoint |
| --- | --- | --- |
| Equipment rental | Dispatch reserved equipment | Approve dispatch readiness |
| Training and education | Grant course access | Not required |
| Professional services | Open a paid implementation work order | Confirm scope and capacity |

The same durable orchestration applies to all three. Amounts and order details are synthetic. The worker queues a fulfillment **intent**, not an actual shipment, course entitlement, customer message or third-party task. A real dispatch consumer must honor the same order-scoped idempotency key (or reconcile ambiguous outcomes), because Temporal Activity retries alone do not provide exactly-once external delivery.

## Run the code

Requires Node.js 22.13+ (SQLite) and npm. No account, Stripe credentials, Temporal Cloud or payment required for the test suite; the Temporal SDK downloads its official local time-skipping test server on first use.

```bash
npm ci
npm run check
npm test
```

Run a regular local Temporal development server using the [official CLI](https://docs.temporal.io/cli), then open two other terminals:

```bash
temporal server start-dev
npm run worker
# In another terminal, with the worker running:
npm run demo
```

`demo` starts three fictional workflows and sends pending, confirmed and duplicate payment signals. An authorized operator confirmation is simulated for the equipment and services cases. Inspect `outbox.sqlite` afterward; each order creates one local row. Use a dedicated demo database. Stop the worker while a workflow waits for human approval and start a replacement against the same Temporal Service and database to preserve both histories and outbox intents.

## How the implementation works

1. A trusted server-side order binds the order ID, expected session ID, amount, currency and approval policy. A stable Workflow ID with a reject-duplicate reuse policy prevents creating a second workflow for a closed order with the same identifier.
2. The sandbox gateway verifies Stripe's signature against the raw HTTP body, retrieves the canonical Checkout Session, verifies mode, order binding, expected amount, currency and `livemode`, and sends only normalized facts to Temporal. An unpaid completed session stays unpaid. The gateway does not accept Stripe event payload assertions as authoritative payment state.
3. The Workflow records event identifiers, waits for confirmed payment or a durable seven-day deadline, and conditionally waits for approval or a 48-hour review deadline. A duplicate signal cannot create another fulfillment intent. A human decline or timer expiry produces a review state, not an automatic refund or cancellation.
4. The Activity writes `fulfill:<order-id>` to SQLite under a unique constraint. If it crashes after committing but before Temporal observes completion, a retry retrieves the same persisted row. Conflicting payloads are refused. The Workflow reports `queued` only after the external database commit is acknowledged. Its history can be replayed when validating a code change.
5. An independent consumer should dispatch from the outbox with a real provider idempotency key or transaction protocol. That consumer is deliberately not included in this starter: the demonstrated scope is a durable, replay-safe fulfillment intent.

## Optional: authorized Stripe sandbox gateway

This example does not create Checkout Sessions or initiate a payment. It consumes an existing sandbox Checkout Session that your own application created with the expected `client_reference_id`, `metadata.order_id`, amount and currency. Create a trusted local `trusted-orders.json` array matching `Order` in `src/domain.ts` (exclude secrets, customer names and personal data). Set `STRIPE_SECRET_KEY` to an authorized test/restricted-test key, `STRIPE_WEBHOOK_SECRET` to the locally forwarded webhook signing secret, `OPERATOR_TOKEN` to a secure random token of at least 32 characters, and `ORDERS_FILE` to the trusted file path. Never commit or paste secrets into chat. Start the workflow before the corresponding event arrives:

```bash
npx tsx src/start-order.ts trusted-orders.json YOUR_ORDER_ID
npm run gateway
# With the Stripe CLI authenticated to the authorized sandbox:
stripe listen --forward-to http://127.0.0.1:8090/webhook
```

Use only Stripe test data. The gateway is bound to loopback and accepts `/webhook` or bearer-authenticated `/approve`. A normalized approval consists of `{orderId, decisionId, approved}`. No production security boundary or approval UI is implied; a production system needs organization/user identity validation, per-order authorization, tamper-resistant order storage and a recorded decision actor. Keep the Temporal Service/private namespaces restricted too: a direct signal from an unauthorized Temporal client could bypass gateway verification. An invalid or unverified event never reaches the workflow. If the workflow is not available, reconcile the existing order/session and workflow before retrying; don't silently create a second order. The source intentionally refuses live Stripe keys and live Checkout Sessions.

## Verified behavior and limits

The tests exercise the actual Temporal local test environment and TypeScript Worker, not merely the browser simulation. They check a worker replacement while an order awaits approval, duplicate normalized signals, a failure after the SQLite insert followed by retry, replay of workflow history, delayed payment and durable deadlines, and canonical Stripe checks using the SDK's real local signature implementation with a mocked retrieval response. No real Stripe API calls, paid Temporal Cloud resources, shipments or access grants were made.

For scale, store the outbox in a shared production datastore, add delivery claims/retries, audit and reconciliation, tenant-aware access, operator escalation, event retention bounds/continue-as-new where needed, alerting and a recovery contract for late valid payments after the deadline. Use separate test and production deployments, and separately assess real-money payments, refunds, cancellation and fulfillment policies.

## References

- [Temporal TypeScript testing](https://docs.temporal.io/develop/typescript/best-practices/testing-suite)
- [Temporal workflow messages](https://docs.temporal.io/develop/typescript/workflows/message-passing)
- [Temporal activity semantics](https://docs.temporal.io/activity-definition)
- [Stripe Checkout fulfillment](https://docs.stripe.com/checkout/fulfillment)
- [Stripe webhook signature verification](https://docs.stripe.com/webhooks/signature)

Independent MIT-licensed educational software by Agentic Finance HQ. Stripe and Temporal are technology names, not endorsements.

## Related implementation guides

- [Durable Stripe agent workflows with Temporal](https://agenticfinancehq.com/resources/build-notes#durable-stripe-agent-workflows-with-temporal)
- [Queue-based webhook ingestion and replay](https://agenticfinancehq.com/resources/build-notes#resilient-stripe-webhook-ingestion-queue-replay)
