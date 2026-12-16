import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { createApp } from "./server.ts";

test("dashboard API applies policy, protects balances and rejects duplicate claims", async () => {
  const { app, close } = createApp(":memory:");
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const base = `http://127.0.0.1:${address.port}`;
    const post = (route: string, body = {}) => fetch(base + route, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    });
    assert.match(await (await fetch(base)).text(), /Protected purchases/);
    assert.equal((await post("/api/orders", { scenario: "unknown" })).status, 400);
    const fresh = await post("/api/orders", { scenario: "fresh" });
    assert.equal(fresh.status, 201);
    assert.equal((await fresh.json()).buyerBalance, 95_000_000);
    const stale = await (await post("/api/orders", { scenario: "stale" })).json();
    assert.equal(stale.buyerBalance, 95_000_000);
    assert.equal(stale.collateral, 95_000_000);
    assert.equal(stale.refunds, 1);
    const replay = await post(`/api/orders/${stale.orders[0].id}/replay`);
    assert.equal(replay.status, 409);
    const state = await (await fetch(base + "/api/state")).json();
    assert.equal(state.refunds, 1);
    assert.equal((await (await post("/api/reset")).json()).purchases, 0);
  } finally {
    await new Promise<void>((done) => server.close(() => done()));
    close();
  }
});
