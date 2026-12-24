import { NativeConnection, Worker } from "@temporalio/worker";
import { fileURLToPath } from "node:url";
import { createActivities } from "./activities";
const connection = await NativeConnection.connect({
  address: process.env.TEMPORAL_ADDRESS || "127.0.0.1:7233",
});
const store = createActivities(process.env.OUTBOX_DB || "outbox.sqlite");
try {
  const worker = await Worker.create({
    connection,
    workflowsPath: fileURLToPath(new URL("./workflow.ts", import.meta.url)),
    activities: store.activities,
    taskQueue: "durable-fulfillment",
  });
  await worker.run();
} finally {
  store.close();
  await connection.close();
}
