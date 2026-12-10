import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { addressOK, units, displayUnits } from "./payment-core.js";

// Network, contract and RPC settings are trusted operator configuration only.
// Legacy env recipients are deliberately ignored. Receiving addresses live in Neon.
export function parseAssets(raw = process.env.CRYPTO_NETWORKS_JSON || "[]") {
  const networks = JSON.parse(raw);
  if (!Array.isArray(networks) || networks.length > 30)
    throw Error("Invalid CRYPTO_NETWORKS_JSON");
  const out = [],
    ids = new Set();
  for (const n of networks) {
    if (
      !n ||
      !Number.isSafeInteger(n.chainId) ||
      n.chainId < 1 ||
      ids.has(n.chainId) ||
      typeof n.name !== "string" ||
      !n.name.trim() ||
      n.name.length > 100 ||
      typeof n.rpcUrl !== "string" ||
      !/^https:\/\//i.test(n.rpcUrl) ||
      !Number.isInteger(n.confirmations) ||
      n.confirmations < 1 ||
      n.confirmations > 10000 ||
      !Array.isArray(n.assets) ||
      n.assets.length > 50
    )
      throw Error("Invalid crypto network configuration");
    ids.add(n.chainId);
    const keys = new Set();
    for (const a of n.assets) {
      if (
        !a ||
        typeof a.symbol !== "string" ||
        !a.symbol.trim() ||
        a.symbol.length > 30 ||
        !Number.isInteger(a.decimals) ||
        a.decimals < 0 ||
        a.decimals > 36 ||
        !(a.contract === null || addressOK(a.contract)) ||
        (!a.contract && a.decimals !== 18)
      )
        throw Error("Invalid crypto asset configuration");
      const contract = a.contract?.toLowerCase() ?? null,
        key = `${n.chainId}:${contract || "native"}`;
      if (keys.has(key)) throw Error("Duplicate asset");
      keys.add(key);
      out.push({
        key,
        chain_id: n.chainId,
        network: n.name,
        symbol: a.symbol,
        decimals: a.decimals,
        contract,
        confirmations: n.confirmations,
        rpcUrl: n.rpcUrl,
      });
    }
  }
  return out;
}
export function passwordMatches(
  candidate,
  secret = process.env.PAYMENT_ADMIN_PASSWORD,
) {
  if (
    typeof secret !== "string" ||
    secret.length < 24 ||
    typeof candidate !== "string" ||
    candidate.length > 256
  )
    return false;
  const hash = (s) => createHash("sha256").update(s, "utf8").digest();
  return timingSafeEqual(hash(candidate), hash(secret));
}
// Short-lived authorization tied to the signed-in user's exact session.
export const PAYMENT_UNLOCK_MS = 10 * 60 * 1000;
function unlockMac(expires, sessionBinding, secret) {
  return createHmac("sha256", secret)
    .update(JSON.stringify(["gp-payment-unlock-v1", sessionBinding, expires]))
    .digest("hex");
}
export function createPaymentUnlock(
  sessionBinding,
  secret = process.env.PAYMENT_ADMIN_PASSWORD,
  now = Date.now(),
) {
  if (typeof secret !== "string" || secret.length < 24 || !sessionBinding)
    throw Error("Payment settings unavailable.");
  const expires = now + PAYMENT_UNLOCK_MS;
  return {
    unlockToken: `${expires}.${unlockMac(expires, sessionBinding, secret)}`,
    expiresAt: expires,
  };
}
export function validPaymentUnlock(
  value,
  sessionBinding,
  secret = process.env.PAYMENT_ADMIN_PASSWORD,
  now = Date.now(),
) {
  if (
    typeof secret !== "string" ||
    secret.length < 24 ||
    !sessionBinding ||
    typeof value !== "string" ||
    !/^\d{13}\.[0-9a-f]{64}$/.test(value)
  )
    return false;
  const [stamp, mac] = value.split("."),
    expires = Number(stamp);
  if (expires <= now || expires > now + PAYMENT_UNLOCK_MS) return false;
  return timingSafeEqual(
    Buffer.from(mac, "hex"),
    Buffer.from(unlockMac(expires, sessionBinding, secret), "hex"),
  );
}
export function ticketOptions(input, configured) {
  if (!Array.isArray(input) || input.length > 100)
    throw Error("Invalid payment options.");
  const used = new Set();
  return input.map((p) => {
    const a = configured.find(
      (x) => x.key === p?.key && addressOK(x.recipient),
    );
    if (!a || used.has(a.key))
      throw Error("Choose an enabled payment option only once.");
    used.add(a.key);
    const amount = units(p.amount, a.decimals);
    const { recipient, rpcUrl, ...safe } = a;
    return {
      ...safe,
      amount_units: amount,
      amount: displayUnits(amount, a.decimals),
    };
  });
}
// A ticket's token/precision must still match current trusted configuration.
// Its recipient is resolved once, at invoice creation, never at verification.
export function invoiceAsset(ticket, current) {
  if (
    !current ||
    !addressOK(current.recipient) ||
    ticket.key !== current.key ||
    Number(ticket.chain_id) !== current.chain_id ||
    ticket.contract !== current.contract ||
    ticket.decimals !== current.decimals
  )
    return null;
  return {
    ...ticket,
    recipient: current.recipient,
    confirmations: Math.max(ticket.confirmations, current.confirmations),
  };
}
