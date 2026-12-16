import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { DatabaseSync } from "node:sqlite";
import { setTimeout } from "node:timers/promises";
import express from "express";
import { StrKey, rpc, scValToNative, type xdr } from "@stellar/stellar-sdk";
import { HTTPFacilitatorClient } from "@x402/core/server";
import { x402Client, x402HTTPClient } from "@x402/core/client";
import { paymentMiddleware, x402ResourceServer } from "@x402/express";
import { createEd25519Signer } from "@x402/stellar";
import { ExactStellarScheme as ClientScheme } from "@x402/stellar/exact/client";
import { ExactStellarScheme as ServerScheme } from "@x402/stellar/exact/server";
import { amount, assessQuote, matchTransfer, network, usdcContract } from "./policy.ts";

async function main() {
  const mode = process.argv[2];
  if (mode !== "fresh" && mode !== "stale") throw new Error("Choose fresh or stale");
  const dryRun = process.argv.includes("--dry-run");
  const { BUYER_STELLAR_SECRET: secret, PROVIDER_STELLAR_ADDRESS: provider } = process.env;
  if ((!dryRun && !secret) || !provider || !StrKey.isValidEd25519PublicKey(provider)) {
    throw new Error("Set a testnet buyer secret and provider G-address in .env. Dry runs only require the address.");
  }
  const buyer = dryRun ? undefined : createEd25519Signer(secret!, network);
  if (buyer?.address === provider) throw new Error("Use separate buyer and provider accounts");
  const db = new DatabaseSync(dryRun ? ":memory:" : "orders.sqlite");
  db.exec(`CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY, payer TEXT NOT NULL, provider TEXT NOT NULL,
    mode TEXT NOT NULL, transaction_hash TEXT UNIQUE, payment_key TEXT UNIQUE, receipt TEXT
  )`);
  const order = randomUUID();
  const path = `/quote/${order}`;
  const facilitator = new HTTPFacilitatorClient({ url: "https://x402.org/facilitator" });
  const app = express();
  app.use(paymentMiddleware({
    [`GET ${path}`]: {
      accepts: [{ scheme: "exact", price: { asset: usdcContract, amount }, network, payTo: provider }],
      description: "Simulated BTC price quote",
      mimeType: "application/json",
    },
  }, new x402ResourceServer(facilitator).register(network, new ServerScheme())));
  app.get(path, (_req, res) => res.json({
    symbol: "BTC",
    price: 90000,
    timestamp: Math.floor(Date.now() / 1000) - (mode === "stale" ? 300 : 0),
  }));
  const server = app.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("No demo server port");
    const matchesOrder = (item: { network: string; scheme: string; asset: string; amount: string; payTo: string }) =>
      item.network === network && item.scheme === "exact" &&
      item.asset === usdcContract && item.amount === amount && item.payTo === provider;
    const client = new x402Client().registerPolicy((_version, requirements) => requirements.filter(matchesOrder));
    const httpClient = new x402HTTPClient(client);
    const url = `http://127.0.0.1:${address.port}${path}`;
    const challenge = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    if (challenge.status !== 402) throw new Error(`Expected HTTP 402, got ${challenge.status}`);
    const requirements = httpClient.getPaymentRequiredResponse((header) => challenge.headers.get(header));
    await challenge.body?.cancel();
    if (!requirements.accepts.some(matchesOrder)) throw new Error("Challenge does not match the order");
    if (!buyer) {
      console.log("Verified HTTP 402 for 0.50 USDC on Stellar Testnet.");
      return;
    }
    client.register(network, new ClientScheme(buyer));
    const payment = await httpClient.createPaymentPayload(requirements);
    db.prepare("INSERT INTO orders (id,payer,provider,mode) VALUES (?,?,?,?)")
      .run(order, buyer.address, provider, mode);
    console.log(`Starting order ${order} for 0.50 test USDC`);
    const response = await fetch(url, {
      headers: httpClient.encodePaymentSignatureHeader(payment),
      signal: AbortSignal.timeout(60_000),
    });
    if (!response.ok) throw new Error(`Quote request returned HTTP ${response.status}`);
    const settlement = httpClient.getPaymentSettleResponse(
      (header) => response.headers.get(header),
    );
    if (!settlement.success || settlement.network !== network ||
      !/^[a-f0-9]{64}$/i.test(settlement.transaction)) {
      throw new Error("Missing or invalid settlement receipt");
    }
    const transaction = settlement.transaction.toLowerCase();
    db.prepare("UPDATE orders SET transaction_hash = ? WHERE id = ?").run(transaction, order);
    const responseBody = await response.text();
    const observedAt = Math.floor(Date.now() / 1000);
    const stellar = new rpc.Server("https://soroban-testnet.stellar.org");
    let result = await stellar.getTransaction(transaction);
    for (let attempt = 0; result.status === "NOT_FOUND" && attempt < 5; attempt++) {
      await setTimeout(1500);
      result = await stellar.getTransaction(transaction);
    }
    if (result.status !== "SUCCESS") throw new Error(`Unconfirmed transaction ${transaction}`);
    const transfer = matchTransfer(readTransfers(result.events.contractEventsXdr.flat()), buyer.address, provider);
    const receipt = {
      order, mode, network, transaction, paymentKey: `${transaction}:${transfer.index}`,
      responseDigest: createHash("sha256").update(responseBody).digest("hex"),
      observedAt, ...assessQuote(JSON.parse(responseBody), observedAt),
    };
    db.prepare("UPDATE orders SET payment_key = ?, receipt = ? WHERE id = ?")
      .run(receipt.paymentKey, JSON.stringify(receipt), order);
    console.log(JSON.stringify(receipt, null, 2));
  } catch (error) {
    throw new Error(`Order ${order} needs reconciliation before retrying. ${error instanceof Error ? error.message : "Unknown error"}`);
  } finally {
    server.close();
    db.close();
  }
}

function readTransfers(events: xdr.ContractEvent[]) {
  return events.flatMap((event, index) => {
    const id = event.contractId();
    if (!id) return [];
    const contract = StrKey.encodeContract(id);
    if (contract !== usdcContract) return [];
    const body = event.body().v0();
    const [type, from, to] = body.topics().map(scValToNative);
    const amount = scValToNative(body.data());
    if (type !== "transfer" || typeof from !== "string" ||
      typeof to !== "string" || typeof amount !== "bigint") return [];
    return [{ contract, from, to, amount: amount.toString(), index }];
  });
}

main().catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 1;
});
