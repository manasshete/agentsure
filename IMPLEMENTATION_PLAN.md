# AgentSure implementation plan

Target a solo build for Stellar Hacks Full Orbit. Submit December 28, 2026. The official cutoff is December 29 at 20:00 UTC, December 30 at 1:30 a.m. IST. Check the [DoraHacks countdown and rules](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/rules) before submitting. AgentSure is a working title because [another business uses the name](https://www.agentsure.tech/insurance).

## What the demo must prove

An agent buys two time-sensitive price quotes for 0.50 test USDC each. Both return HTTP 200. One is fresh and one is five minutes old. The provider has guaranteed a maximum age of 60 seconds. Show two settled payments, one 0.50 refund from provider collateral and one rejected duplicate claim. With fees tracked separately, the buyer spends 0.50 USDC net. Link all three transfers to Stellar Testnet.

The first users are developers operating agents that buy data for scheduled reports. Interview two developers before polishing the UI. Ask how they detect stale responses, whether they can reconcile a charge with a request, and whether they would integrate a provider-backed guarantee. Record actual feedback and one resulting design change. Avoid claims about demand until validated.

## Model choices

- Build with GPT-6.2 Sol in Codex at medium effort. Give it one milestone and the acceptance tests below at a time. If available, use GPT-6.3 Astra for a second review of contract accounting and crash recovery. [Model selection](https://developers.openai.com/api/docs/guides/model-selection)
- For natural-language requests use [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) through the Responses API with low reasoning effort. Expose one strict tool, request_quote(symbol), with an enum of approved symbols. The server fixes the endpoint, price, token and recipient. Allow one purchase per explicitly approved demo run. Return a read-only receipt for explanation.
- Keep signing, transaction validation, freshness checks and refunds in ordinary code. Never pass raw untrusted API text or keys to the model. Provide a scripted button that exercises the same payment pipeline without an OpenAI key. Label the mode on screen.

## Proposed architecture

Use one Next.js TypeScript app with Node server routes, SQLite on a persistent volume for the single-instance demo, a small separate TypeScript verifier process, and one Rust Soroban contract. Use the official [Stellar x402 guide](https://developers.stellar.org/docs/build/agentic-payments/x402) and [event tool versions](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/resources). Keep the app in a dedicated repository for submission.

1. **Provider** hosts one x402 endpoint with controlled fresh and stale fixtures. Both fixtures return valid JSON with a symbol, price and timestamp. Disclose that quotes are simulated. The payment and refund must be real testnet transfers.
2. **Protection contract** stores the approved token, provider, verifier and available collateral. Provider funds 10 test USDC. Before purchase, the authorized coordinator reserves 0.50 against a unique order and immutable buyer. Reject underfunded orders before charging. Allow withdrawals only from unreserved funds.
3. **Verifier** acts as the trusted proxy that observes the paid request and response directly. Record the order ID, request digest, response digest, observation time, policy version and settlement reference. Confirm final successful settlement via Stellar RPC and match network, token contract, payer, provider and exact amount. Use transaction hash plus transfer-event index as the unique payment key. Reject reused transfers. Never accept a buyer-uploaded response as evidence.
4. **Decision** uses the verifier's observation time in UTC seconds. Accept ages 0 through 60 inclusive. Refund for age above 60 or a missing required field under the agreed policy. Send future timestamps and ambiguous settlement to review. Freshness measures the reported timestamp only. It cannot establish the underlying price is truthful.
5. **Settlement** requires verifier authorization on the contract call with order, payment key, evidence digest and verdict. For a valid quote release the reservation. For a violation pay the stored buyer the reserved amount. Consume the payment key and close the order atomically. Store amounts in integer token units. Persist replay records beyond the demo and manage storage TTL.
6. **Recovery** persists each transition before the next external action. Retry reads and reconciliation after a timeout. Never initiate a second payment for an unresolved order. Release an unpaid reservation only after confirming no settlement can still occur. Hold uncertain orders for manual review. Display pending separately from refunded.

The verifier is trusted to report settlement and content accurately. Soroban enforces authorization, balances and single-use refunds. A compromised verifier could misreport outcomes. Use testnet only, separate demo keys, capped balances and server-side secrets. Do not describe this as trustless verification or insurance.

## Build sequence and exit tests

| Dates in December | Deliverable | Pass condition |
|---|---|---|
| 16–17 | Prove payment visibility first. Fund test wallets, establish USDC trustlines, run an x402 request and inspect settlement metadata. | Match one response to one confirmed transfer. If the client lacks a transaction reference, capture it at the controlled provider's facilitator integration. Stop automatic claims if the match is ambiguous. |
| 18–19 | Implement and deploy fund, reserve, resolve, cancel-unpaid and withdraw operations. | Tests reject unauthorized calls, duplicate settlement, over-reservation and withdrawals of locked collateral. Record contract ID. |
| 20–21 | Connect verifier, order log and contract. | Run both fixtures from a CLI. Show balances, hashes and refusal of a repeated claim. |
| 22–23 | Build one dashboard with provider balance, purchase buttons, age versus guarantee, timeline and explorer links. | Another person can run both cases without terminal access. |
| 24 | Add Luna tool calling and a scripted mode. | Unknown symbols, repeated tool calls and instructions embedded in data cannot spend extra funds. |
| 25–26 | Test failures, gather feedback and deploy. | Ages 60 and 61 produce different verdicts. Wrong asset, wrong recipient, unknown settlement and concurrent duplicate claims cannot generate an improper payout. Restart after settlement and verify no double payment. |
| 27–28 | Rehearse on a clean checkout, record 90 seconds and submit. | A judge can reproduce the demo, inspect the source and verify all transfers. Save the submission URL. |

If behind schedule, cut chat, charts and provider controls first. Preserve the live payment, deterministic verification, refund and replay test. Defer MPP, multiple providers, ZK and mainnet until after the hackathon.

## Release checklist

- [ ] Provide a hosted demo and a documented one-command local start after setup. Include an example environment file without credentials, test commands and a reset procedure using new order IDs.
- [ ] Publish only AgentSure source, license, architecture, testnet contract ID, transaction examples and trust assumptions. Label fixtures and optional features. Confirm the public repository contains no private keys or unrelated files.
- [ ] Record the fresh quote, stale quote, refund and failed duplicate attempt. Show actual balances and transaction links.
- [ ] Check the [judging criteria](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail). Demonstrate working software (30), explain post-payment protection beyond retries (25), include user evidence (25) and make tests reproducible (20).
