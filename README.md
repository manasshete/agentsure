# AgentSure

AgentSure is a Stellar Full Orbit prototype for checking paid API responses against a service guarantee. It includes a browser dashboard, a local quote and refund simulation, an x402 Testnet CLI, and a Soroban collateral contract. See the [implementation plan](IMPLEMENTATION_PLAN.md) for the remaining integration.

## Run locally

Use Node.js 24 or newer and install with `npm ci`. Start the dashboard with `npm start` and open [localhost:3000](http://localhost:3000). Buy a fresh quote, buy a stale quote, then retry the stale quote's claim. The SQLite API persists simulated balances and order history across restarts. The server binds to loopback and the Reset demo button clears that local history.

Run `npm test` to check the freshness policy, settlement matching and local dashboard API.

## Exercise x402 on Stellar Testnet

Copy `.env.example` to `.env` and set `PROVIDER_STELLAR_ADDRESS` to a Stellar Testnet G-address. Run `npm run demo -- fresh --dry-run` to check the challenge with the public x402 Testnet facilitator. This mode requests no payment.

For a paid run, fund separate testnet buyer and provider accounts with testnet XLM and add USDC trustlines. Fund the buyer with testnet USDC and put its testnet-only secret in `BUYER_STELLAR_SECRET`. Run `npm run demo -- fresh` or `npm run demo -- stale`. Each paid invocation attempts one 0.50 test USDC purchase. Keep `.env` local and use keys dedicated to this demo. [Stellar x402 setup and asset details](https://developers.stellar.org/docs/build/agentic-payments/x402)

Successful runs write a local receipt with the transaction hash, transfer index, response digest, and verdict. If a paid request fails after submission, reconcile its order in `orders.sqlite` before attempting another purchase. The CLI and contract currently run independently.

## Build the protection contract

With Stellar CLI 30.0 or newer installed, run `rustup target add wasm32v1-none`. From `contracts/protection`, run `stellar contract build` for the deployable WASM and `cargo test --locked --lib` for the host tests. [Stellar contract toolchain setup](https://developers.stellar.org/docs/build/smart-contracts/getting-started/setup)

The constructor fixes the provider, authorized verifier, asset contract and price in base units. The provider funds and withdraws available collateral. The verifier reserves collateral for a specific buyer and resolves the order against a transaction hash and event index. Each transfer can settle one order. A valid quote releases the reservation and a verified violation pays the stored buyer. The verifier reports evidence and determines whether an unpaid reservation can be cancelled. Long-lived deployments need periodic ledger-entry TTL maintenance.

The dashboard uses local simulated settlement. Testnet deployment, backend submission of authorized Soroban calls, and a live purchase-to-refund rehearsal are still pending.
