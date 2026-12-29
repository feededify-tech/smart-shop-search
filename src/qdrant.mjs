// The search database, Qdrant: one collection for all stores, each store a tenant. It holds a
// copy that is built again from our own database, so nothing here is the only place of anything.
import { createHash } from "node:crypto";

export const COLLECTION = "search", DIM = 1024;
/** `ask(path, method, body)`: the answer's `result`. */
export const qdrant = (url, key, timeout = 1200, fetcher = fetch) => async (path, method = "GET", body = undefined, wait = timeout) => {
  const r = await fetcher(`${url}/collections/${COLLECTION}${path}`, {
    method, signal: AbortSignal.timeout(wait), headers: { "api-key": key, "content-type": "application/json" }, body: body && JSON.stringify(body),
  });
  if (r.status === 404 && method === "GET") return null;
  if (!r.ok) throw new Error(`search database ${r.status}: ${(await r.text()).slice(0, 300)}`);
  return (await r.json()).result;
};

const FIELDS = { s: { type: "keyword", is_tenant: true }, n: "keyword", p: "float", z: "float", l: "integer", out: "bool" };
/** Creates what is missing. Vectors on disk as half floats (the source is one byte per number), their one-byte copies in memory. */
export async function ensureCollection(ask) {
  const known = await ask("", "GET", undefined, 10_000);
  if (!known) await ask("", "PUT", {
    vectors: { v: { size: DIM, distance: "Cosine", on_disk: true, datatype: "float16" } }, sparse_vectors: { w: {} }, on_disk_payload: true,
    hnsw_config: { payload_m: 16, m: 0 }, quantization_config: { scalar: { type: "int8", quantile: 0.99, always_ram: true } },
  }, 60_000);
  for (const [field_name, field_schema] of Object.entries(FIELDS)) if (!known?.payload_schema?.[field_name]) await ask("/index?wait=true", "PUT", { field_name, field_schema }, 60_000);
}

const fnv = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
/** The number of a word of the title ("t") or of the tags ("g"). */
export const wordId = (where, w) => fnv(`${where}:${w}`);
/** Numbers must not repeat in one vector: of two words with one number the weights are added. */
export function sparse(pairs) {
  const m = new Map();
  for (const [id, v] of pairs) m.set(id, (m.get(id) ?? 0) + v);
  return { indices: [...m.keys()], values: [...m.values()] };
}
export const pointId = (store, product) => createHash("sha256").update(`${store}|${product}`).digest("hex").slice(0, 32).replace(/^(.{8})(.{4})(.{4})(.{4})/, "$1-$2-$3-$4-");
