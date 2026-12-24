// Small in-memory limiter for sign-in attempts. Counts failures per key
// (an account or a network address) in a sliding window; good enough for a
// single Node process such as Hostinger or the Docker image.
const buckets =
  globalThis.__ctaiRateLimit || (globalThis.__ctaiRateLimit = new Map());

const WINDOW_MS = 15 * 60 * 1000;
const MAX_KEYS = 5000;

function recent(key, now) {
  const list = (buckets.get(key) || []).filter((t) => now - t < WINDOW_MS);
  if (list.length) buckets.set(key, list);
  else buckets.delete(key);
  return list;
}

// True when the key has used up its allowed failures. A null key (an
// address we cannot rely on) is never limited.
export function isLimited(key, max) {
  return !!key && recent(key, Date.now()).length >= max;
}

export function recordFailure(...keys) {
  const now = Date.now();
  for (const k of keys) if (k) buckets.set(k, [...recent(k, now), now]);
  // Drop expired entries now and then so made-up addresses cannot fill
  // the memory.
  if (buckets.size > MAX_KEYS) for (const k of [...buckets.keys()]) recent(k, now);
}

export function clearFailures(...keys) {
  for (const k of keys) buckets.delete(k);
}

// Limiter key for one account; also used to lift the pause when an admin
// sets a new password.
export function accountKey(email) {
  return `login:acct:${String(email).trim().toLowerCase().slice(0, 254)}`;
}

// Limiter key for the visitor's public address, or null when the address
// is local or private: that is the hosting proxy or a school's own network,
// shared by everyone behind it.
export function addressKey(req) {
  const forwarded = req.headers.get("x-forwarded-for") || "";
  const ip = (forwarded.split(",")[0] || req.headers.get("x-real-ip") || "")
    .trim()
    .replace(/^::ffff:/i, "");
  const shared =
    /^(|::1|127\..*|10\..*|192\.168\..*|172\.(1[6-9]|2\d|3[01])\..*|f[cd][0-9a-f]{2}:.*|fe80:.*)$/i;
  return shared.test(ip) ? null : `login:ip:${ip.slice(0, 64)}`;
}
