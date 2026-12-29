// Reads a product feed in the Google / Meta format: XML (RSS or Atom), CSV or TSV, also compressed with gzip. A row holds only what the search needs.
import { gunzipSync } from "node:zlib";

const MOST = 300_000_000, NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const code = (n) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "");
const decode = (s) => s.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) => (hex ? code(parseInt(hex, 16)) : dec ? code(+dec) : NAMED[name.toLowerCase()] ?? all));
/** The text of an element: what stands in CDATA as it is, the rest with its entities read. */
const textOf = (s) => s.split(/(<!\[CDATA\[[\s\S]*?\]\]>)/).map((x) => (x.startsWith("<![CDATA[") ? x.slice(9, -3) : decode(x.replace(/<[^>]*>/g, "")))).join("").trim();

/** Fields of one <item>. An element is taken whole, so the price inside <g:shipping> is never read as the product's own. */
function fieldsOf(body) {
  const out = {};
  for (const [, prefix, name, attrs = "", inside = ""] of body.matchAll(/<(?:(\w+):)?([\w-]+)(\s[^>]*?)?(?:\/>|>((?:<!\[CDATA\[[\s\S]*?\]\]>|[\s\S])*?)<\/(?:\1:)?\2\s*>)/g)) {
    if (prefix && prefix !== "g") continue;
    const value = textOf(inside) || decode(/\bhref\s*=\s*["']([^"']*)/.exec(attrs)?.[1] ?? "");
    if (value) out[name.toLowerCase()] ??= value;
  }
  return out;
}

function table(text) {
  const line = text.slice(0, text.search(/[\r\n]|$/)), sign = ["\t", ";", ","].map((c) => [line.split(c).length, c]).sort((a, b) => b[0] - a[0])[0][1];
  const rows = [];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += c; i++; } else quoted = false; }
    else if (c === '"' && !cell) quoted = true;
    else if (c === sign) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (cell || row.length) rows.push([...row, cell]); row = []; cell = ""; }
    else cell += c;
  }
  if (cell || row.length) rows.push([...row, cell]);
  const names = (rows.shift() ?? []).map((x) => x.trim().toLowerCase().replace(/^g:/, "").replaceAll(" ", "_"));
  return rows.map((r) => Object.fromEntries(names.map((n, i) => [n, (r[i] ?? "").trim()])));
}

/** "1 299,50 UAH", "UAH 1299.50" and "1,299.50" are all read; the currency may be missing. */
export function readPrice(s = "") {
  let n = (/\d[\d\s\u00a0.,]*/.exec(s)?.[0] ?? "").replace(/[\s\u00a0]/g, "").replace(/[.,]+$/, "");
  const last = Math.max(n.lastIndexOf("."), n.lastIndexOf(","));
  // The last sign parts the cents, unless three digits follow a comma: "1,299".
  if (last >= 0) n = n[last] === "," && n.length - last === 4 ? n.replace(/[.,]/g, "") : `${n.slice(0, last).replace(/[.,]/g, "")}.${n.slice(last + 1)}`;
  return { amount: Number(n) || 0, currency: /[A-Z]{3}/.exec(s)?.[0] ?? "" };
}

export function parseFeed(text) {
  const clean = text.replace(/^\uFEFF/, "").trimStart(), xml = clean.startsWith("<");
  if (xml && /^<(!doctype )?html/i.test(clean)) throw new Error("the address answered with a web page, not a feed");
  const list = xml ? [...clean.matchAll(/<(item|entry)(?:\s[^>]*)?>((?:<!\[CDATA\[[\s\S]*?\]\]>|[\s\S])*?)<\/\1>/g)].map((m) => fieldsOf(m[2])) : table(clean);
  return list.map((x) => {
    const price = readPrice(x.price), sale = readPrice(x.sale_price);
    return {
      product_id: x.id ?? "", title: x.title ?? "", link: x.link ?? "", image: x.image_link ?? "", price: String(price.amount), sale_price: sale.amount ? String(sale.amount) : null,
      price_currency: price.currency || sale.currency, availability: x.availability ?? "", product_type: x.product_type ?? "",
    };
  });
}

export async function readFeed(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(300_000), headers: { "user-agent": "smart-shop-search" } });
  if (!r.ok) throw new Error(`the address answered ${r.status}`);
  const parts = [];
  let size = 0;
  for await (const part of r.body) { if ((size += part.length) > MOST) throw new Error("the feed is larger than 300 MB"); parts.push(part); }
  let body = Buffer.concat(parts);
  if (body[0] === 0x1f && body[1] === 0x8b) body = gunzipSync(body, { maxOutputLength: MOST });
  return parseFeed(body.toString("utf8"));
}
