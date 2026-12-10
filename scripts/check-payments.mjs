// Optional dedicated verifier process. Run continuously on a trusted server, not in a Next.js request.
import { q, db } from "../lib/db.js";
import { verifyInvoice } from "../lib/payments.js";
import { starter } from "../lib/challenge.js";
import { setTimeout as delay } from "node:timers/promises";
let running = true;
process.on("SIGINT", () => {
  running = false;
});
process.on("SIGTERM", () => {
  running = false;
});
try {
  while (running) {
    try {
      const { rows } = await q(
        "SELECT id FROM entry_payments WHERE status='pending' AND tx_hash IS NOT NULL ORDER BY last_checked_at ASC NULLS FIRST,created_at LIMIT 100",
      );
      for (const row of rows) {
        if (!running) break;
        try {
          await verifyInvoice(row.id, starter);
        } catch (e) {
          console.error("Payment check failed:", row.id, e.code || e.message);
        }
      }
    } catch (e) {
      console.error("Payment worker error:", e.code || e.message);
    }
    if (running) await delay(15000);
  }
} finally {
  await db().end();
}
