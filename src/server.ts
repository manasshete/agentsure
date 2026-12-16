import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import express from "express";
import { assessQuote } from "./policy.ts";

const price = 5_000_000;
const initialBuyer = 100_000_000;
const initialCollateral = 100_000_000;

export function createApp(database = "demo.sqlite") {
  const db = new DatabaseSync(database);
  db.exec(`CREATE TABLE IF NOT EXISTS demo_orders (
    id TEXT PRIMARY KEY, scenario TEXT NOT NULL, age INTEGER NOT NULL,
    verdict TEXT NOT NULL, refunded INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  )`);
  const app = express();
  app.use(express.json({ limit: "1kb" }));
  app.use(express.static(fileURLToPath(new URL("../public", import.meta.url))));
  app.use("/api", (_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });

  function state() {
    const orders = db.prepare("SELECT * FROM demo_orders ORDER BY rowid DESC LIMIT 20").all();
    const count = db.prepare("SELECT COUNT(*) AS total, COALESCE(SUM(refunded),0) AS refunds FROM demo_orders").get()!;
    const purchases = Number(count.total);
    const refunds = Number(count.refunds);
    return {
      mode: "simulation", purchases, refunds, price, orders,
      buyerBalance: initialBuyer - (purchases - refunds) * price,
      collateral: initialCollateral - refunds * price,
    };
  }

  app.get("/api/state", (_req, res) => res.json(state()));
  app.post("/api/orders", (req, res) => {
    const scenario = req.body?.scenario;
    if (scenario !== "fresh" && scenario !== "stale") {
      res.status(400).json({ error: "Choose a fresh or stale quote." });
      return;
    }
    db.exec("BEGIN IMMEDIATE");
    try {
      const balance = state();
      if (balance.buyerBalance < price || balance.collateral < price) {
        db.exec("ROLLBACK");
        res.status(409).json({ error: "Demo funds are low. Reset the simulation to continue." });
        return;
      }
      const now = Date.now();
      const observed = Math.floor(now / 1000);
      const age = scenario === "stale" ? 300 : 4;
      const result = assessQuote({ symbol: "BTC", price: 90000, timestamp: observed - age }, observed);
      const id = randomUUID();
      db.prepare("INSERT INTO demo_orders VALUES (?,?,?,?,?,?)")
        .run(id, scenario, age, result.verdict, Number(result.verdict === "violation"), new Date(now).toISOString());
      const snapshot = state();
      db.exec("COMMIT");
      res.status(201).json(snapshot);
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  });
  app.post("/api/orders/:id/replay", (req, res) => {
    const order = db.prepare("SELECT refunded FROM demo_orders WHERE id = ?").get(req.params.id);
    if (!order) {
      res.status(404).json({ error: "Order not found." });
      return;
    }
    res.status(409).json({ error: order.refunded ? "Refund already issued for this order." : "This order is ineligible for a refund." });
  });
  app.post("/api/reset", (_req, res) => {
    db.exec("DELETE FROM demo_orders");
    res.json(state());
  });
  return { app, close: () => db.close() };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const { app, close } = createApp();
  const server = app.listen(Number(process.env.PORT ?? 3000), "127.0.0.1", () => {
    const address = server.address();
    if (address && typeof address !== "string") console.log(`AgentSure at http://127.0.0.1:${address.port}`);
  });
  server.on("close", close);
}
