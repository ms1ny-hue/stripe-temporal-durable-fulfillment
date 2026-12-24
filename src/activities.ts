import { DatabaseSync } from "node:sqlite";
import { fulfillmentKind, type Order } from "./domain";
export type Activities = { enqueueFulfillment(order: Order): Promise<string> };
export function createActivities(path: string, afterCommit?: () => void) {
  const db = new DatabaseSync(path);
  db.exec(
    `PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS outbox(id TEXT PRIMARY KEY, order_id TEXT UNIQUE NOT NULL, kind TEXT NOT NULL, amount INTEGER NOT NULL, state TEXT NOT NULL DEFAULT 'pending');`,
  );
  const enqueueFulfillment = async (order: Order) => {
    const id = "fulfill:" + order.id;
    db.prepare(
      "INSERT INTO outbox(id,order_id,kind,amount) VALUES(?,?,?,?) ON CONFLICT(order_id) DO NOTHING",
    ).run(id, order.id, fulfillmentKind(order.sector), order.amount);
    const row = db
      .prepare("SELECT id,kind,amount FROM outbox WHERE order_id=?")
      .get(order.id);
    if (
      !row ||
      row.id !== id ||
      row.kind !== fulfillmentKind(order.sector) ||
      row.amount !== order.amount
    )
      throw Error("Conflicting outbox payload");
    afterCommit?.();
    return id;
  };
  return {
    activities: { enqueueFulfillment },
    rows: () => db.prepare("SELECT * FROM outbox ORDER BY order_id").all(),
    close: () => db.close(),
  };
}
