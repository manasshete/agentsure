# AgentSure

AgentSure is a Stellar Full Orbit prototype for checking paid API responses against a service guarantee. This milestone includes an x402 payment challenge, Stellar Testnet settlement lookup, and a freshness verdict for simulated quotes. See the [implementation plan](IMPLEMENTATION_PLAN.md) for provider collateral and refund settlement.

## Run locally

Use Node.js 24 or newer and install with `npm ci`. Run `npm test` to check the freshness policy and settlement matching.

Copy `.env.example` to `.env` and set `PROVIDER_STELLAR_ADDRESS` to a Stellar Testnet G-address. Run `npm run demo -- fresh --dry-run` to check the challenge with the public x402 Testnet facilitator. This mode requests no payment.

For a paid run, fund separate testnet buyer and provider accounts with testnet XLM and add USDC trustlines. Fund the buyer with testnet USDC and put its testnet-only secret in `BUYER_STELLAR_SECRET`. Run `npm run demo -- fresh` or `npm run demo -- stale`. Each paid invocation attempts one 0.50 test USDC purchase. Keep `.env` local and use keys dedicated to this demo. [Stellar x402 setup and asset details](https://developers.stellar.org/docs/build/agentic-payments/x402)

Successful runs write a local receipt with the transaction hash, transfer index, response digest, and verdict. If a paid request fails after submission, reconcile its order in `orders.sqlite` before attempting another purchase. The current prototype records eligibility for a refund. The Soroban collateral contract and on-chain refund are upcoming milestones.
