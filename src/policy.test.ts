import assert from "node:assert/strict";
import test from "node:test";
import { assessQuote, matchTransfer, usdcContract } from "./policy.ts";

test("checks the boundary and sends future timestamps to review", () => {
  const quote = { symbol: "BTC", price: 90000, timestamp: 100 };
  assert.equal(assessQuote(quote, 160).verdict, "accepted");
  assert.equal(assessQuote(quote, 161).verdict, "violation");
  assert.equal(assessQuote(quote, 99).verdict, "review");
  assert.equal(assessQuote({ timestamp: 100 }, 100).verdict, "violation");
});

test("requires one transfer for the expected asset, amount and parties", () => {
  const event = { contract: usdcContract, from: "buyer", to: "provider", amount: "5000000", index: 2 };
  assert.deepEqual(matchTransfer([event], "buyer", "provider"), event);
  for (const mismatch of [
    { contract: "other" }, { from: "other" }, { to: "other" }, { amount: "4999999" },
  ]) {
    assert.throws(() => matchTransfer([{ ...event, ...mismatch }], "buyer", "provider"));
  }
  assert.throws(() => matchTransfer([event, { ...event, index: 3 }], "buyer", "provider"));
});
