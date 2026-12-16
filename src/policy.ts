export const network = "stellar:testnet";
export const usdcContract = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
export const amount = "5000000";
export const maxAgeSeconds = 60;

export function assessQuote(value: unknown, observedAt: number) {
  if (typeof value !== "object" || !value || !("timestamp" in value) ||
    !("symbol" in value) || value.symbol !== "BTC" ||
    !("price" in value) || typeof value.price !== "number" ||
    !Number.isFinite(value.price) || value.price <= 0 ||
    typeof value.timestamp !== "number" || !Number.isSafeInteger(value.timestamp)) {
    return { verdict: "violation", reason: "Invalid quote" };
  }
  const ageSeconds = observedAt - value.timestamp;
  if (ageSeconds < 0) return { verdict: "review", reason: "Future timestamp", ageSeconds };
  if (ageSeconds > maxAgeSeconds) return { verdict: "violation", reason: "Stale quote", ageSeconds };
  return { verdict: "accepted", reason: "Fresh quote", ageSeconds };
}

export function matchTransfer(
  events: Array<{ contract: string; from: string; to: string; amount: string; index: number }>,
  payer: string,
  provider: string,
) {
  const matching = events.filter(
    (event) => event.contract === usdcContract && event.from === payer &&
      event.to === provider && event.amount === amount,
  );
  if (matching.length !== 1) throw new Error("Expected exactly one matching on-chain transfer");
  return matching[0]!;
}
