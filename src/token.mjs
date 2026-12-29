// Signed links: `<scope>.<expiry, unix seconds>.<signature>`, bound to one store. Scope `test` opens the test version of the store
// script, scope `report` reads the query log.
const enc = new TextEncoder();
const key = (secret) => crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
const bytes = (s) => Uint8Array.from(atob(s.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));

export async function sign(secret, store, scope, expires) {
  return `${scope}.${expires}.${b64(await crypto.subtle.sign("HMAC", await key(secret), enc.encode(`${store}.${scope}.${expires}`)))}`;
}

export async function verify(secret, store, scope, token, now = Date.now() / 1000) {
  const m = /^([a-z]+)\.(\d{10})\.([\w-]{43})$/.exec(token ?? "");
  if (!m || m[1] !== scope || Number(m[2]) < now) return false;
  return crypto.subtle.verify("HMAC", await key(secret), bytes(m[3]), enc.encode(`${store}.${scope}.${m[2]}`));
}
