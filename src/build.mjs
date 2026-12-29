// Builds the index of one store from the feed kept in our own database. What was paid for once is kept there too: tags and vectors by content,
// other names by word. The index in the search database is brought up to date in place: only what changed is written.
import { createHash } from "node:crypto";
import { lookup } from "node:dns/promises";
import sharp from "sharp";
import { engine, plainness, PROVIDERS, VECTOR_MODEL, wordsOf } from "./engine.mjs";
import { LOCAL, MODELS_URL } from "./env.mjs";
import { DIM, ensureCollection, pointId, sparse, wordId } from "./qdrant.mjs";
import { sizeOf } from "./query.mjs";

const money = (price, currency) => `${Number(price)} ${currency}`.trim();
/** What the shop says of a product: in stock, sold out, or something else (to order, unknown), which is left out because neither would be true of it. */
const stockOf = (said) => (/in.?stock/i.test(said) ? "in" : /out.?of.?stock|sold.?out/i.test(said) ? "out" : null);
/** A row of `products`. One without id, title, link, photo or price is refused: a store without prices is not connected. */
const ADDRESS = LOCAL ? /^https?:/ : /^https:/;
export function readProducts(rows) {
  const items = [], refused = [];
  for (const r of rows) {
    const full = Number(r.price) || 0, sale = Number(r.sale_price) || 0, now = sale > 0 && (sale < full || !full) ? sale : full;
    const it = { id: r.product_id, t: r.title, u: r.link, i: r.image, p: money(now, r.price_currency), ...(now < full ? { o: money(full, r.price_currency) } : {}), c: r.product_type, s: stockOf(r.availability) };
    if (!it.id || !it.t || !ADDRESS.test(it.u) || !ADDRESS.test(it.i) || !(now > 0)) refused.push(it.id || it.t || "?");
    else items.push(it);
  }
  return { items, refused };
}

/** Products whose link leads to another site than the store's: the catalog of one store must never answer on another. `www.` makes no difference. */
export function elsewhere(items, origin) {
  const site = (u) => new URL(u).host.replace(/^www\./, ""), own = site(origin);
  return items.filter((it) => site(it.u) !== own);
}

/** The Horoshop platform keeps sized copies of a photo: /content/images/5/1_+4875ab.jpeg in the feed is /content/images/5/300x300l80mc0/1.jpeg. Any other address stays. */
export const photo = (url, size) => (size ? url.replace(/(\/content\/images\/\d+\/)(?:\d+x\d+\w*\/)?([^/]+?)(?:_\+[\da-f]+)?(\.\w+)$/, `$1${size}/$2$3`) : url);

const hash = (...parts) => createHash("sha256").update(parts.join("|")).digest("hex").slice(0, 16);
export const tagKey = (it) => hash(it.t, it.i);
const vectorText = (p) => `${p.t}. ${p.g}`;

/** Signed bytes, scaled so that the largest number of the vector is 127: the length is restored when the index is read. */
export function toBytes(v) {
  if (v.length !== DIM) throw new Error(`vector of ${v.length}, expected ${DIM}`);
  const m = Math.max(...v.map(Math.abs)) || 1;
  return Int8Array.from(v, (x) => Math.round((x / m) * 127));
}

export async function twice(f) {
  try { return await f(); } catch { await new Promise((r) => setTimeout(r, 1500)); return f(); }
}
const parts = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));
async function inParallel(jobs, width, run) {
  let next = 0;
  await Promise.all(Array.from({ length: width }, async () => { while (next < jobs.length) await run(jobs[next++]); }));
}

/** Addresses of photos come from a feed, and this server may also stand in a private network. */
const PRIVATE = /^(0|10|127|169\.254|192\.168|172\.(1[6-9]|2\d|3[01])|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\.|^(::|f[cd]|fe80|::ffff:)/i;
/**
 * What the model sees: 512 pixels on the longer side, JPEG. A photo from a feed is up to 1800 pixels and cost three times more for the same tags; below
 * 512 the words on the package are lost (measured on 47 products). One picture at a time and no cache, because the builder has 512 MB.
 */
const SIDE = 512;
sharp.cache(false);
sharp.concurrency(1);
export const smaller = (bytes) =>
  sharp(bytes, { limitInputPixels: 50_000_000 }).rotate().resize(SIDE, SIDE, { fit: "inside", withoutEnlargement: true }).flatten({ background: "#fff" }).jpeg({ quality: 82 }).toBuffer();

/** Many shops answer 429 when a dozen photos are asked for at once, so a refused photo is asked for again a little later. */
export async function getPhoto(url, later = [2000, 6000, 15_000]) {
  for (let n = 0; ; n++) {
    const r = await fetch(url, { signal: AbortSignal.timeout(15_000), redirect: "error" });
    if (r.ok) return r;
    if ((r.status !== 429 && r.status < 500) || n === later.length) throw new Error(`photo ${r.status}`);
    await r.body?.cancel();
    await new Promise((done) => setTimeout(done, later[n]));
  }
}

async function readPhoto(url) {
  const found = await lookup(new URL(url).hostname, { all: true });
  if (!found.length || (!LOCAL && found.some((a) => PRIVATE.test(a.address)))) throw new Error("photo is not on the internet");
  const r = await getPhoto(url);
  return `data:image/jpeg;base64,${(await smaller(Buffer.from(await r.arrayBuffer()))).toString("base64")}`;
}

// The first model describes the photos; the second one describes what the first left out or failed on, and it writes the dictionary.
export const TAG_MODELS = ["deepseek/deepseek-v4.1-flash-1214", "openai/gpt-6-luna"];
const tagPrompt = (about) =>
  `Ти готуєш товари магазину ${about} до пошуку. Для кожного товару є номер, назва і фото. Поверни по рядку на товар: номер|теги. ` +
  "Теги через кому, до 16, українською, у такому порядку: тип товару із синонімами; що зображено на фото (предмет, тварина, персонаж, напис дослівно, із синонімами); " +
  "свято чи привід; для кого; стиль. Між тегами лише коми, без символу |. Пиши лише те, що видно на фото або випливає з назви. Якщо не впевнений, не пиши. " +
  `Сьогодні ${new Date().toISOString().slice(0, 10)}. Без пояснень.`;

async function askModel(key, model, body, timeout) {
  const r = await fetch(`${MODELS_URL}/chat/completions`, {
    method: "POST", signal: AbortSignal.timeout(timeout), headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({ model, temperature: 0, reasoning: { enabled: false }, ...(PROVIDERS[model] ? { provider: PROVIDERS[model] } : {}), ...body }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`model ${r.status}`);
  return { text: String(j.choices[0].message.content), cost: j.usage?.cost ?? 0 };
}

const MOST_TAGS = 24;
/**
 * Reads the model's lines into Map(number of the product, tags). A `;` or `|` between tags becomes a comma. A tag said again is left out: DeepSeek
 * once repeated one 488 times, to the end of its answer.
 */
export function readTags(answer) {
  const out = new Map();
  for (const l of answer.split("\n")) {
    const m = /^\s*(\d+)\s*\|(.*)/.exec(l), said = new Map();
    // A comma inside a number ("5,5 см") does not end a tag.
    for (const t of m ? m[2].split(/[;|]|,(?!\d)/).map((x) => x.trim()).filter(Boolean) : []) if (!said.has(t.toLowerCase())) said.set(t.toLowerCase(), t);
    if (said.size) out.set(+m[1], [...said.values()].slice(0, MOST_TAGS).join(", "));
  }
  return out;
}

/** Asks for the tags of `missing` and keeps them at once, so that a stopped build pays for nothing twice. */
async function writeTags(store, missing, tags, d) {
  let spent = 0;
  await inParallel(parts(missing, 6), d.width ?? 12, async (asked) => {
    if (spent >= d.maxUsd) return;
    try {
      // A product whose photo cannot be read waits for the next load; the others of its group do not wait with it.
      const content = [], group = [];
      for (const one of asked) {
        const url = await (d.readPhoto ?? readPhoto)(photo(one.it.i, store.imageSize)).catch((e) => d.log(`tags: ${one.it.id}: ${String(e).slice(0, 120)}`));
        if (url) content.push({ type: "text", text: `${group.push(one)}|${one.it.t}` }, { type: "image_url", image_url: { url } });
      }
      if (!group.length) return;
      for (const model of TAG_MODELS) {
        if (group.every((one) => tags.has(one.key))) break;
        try {
          const a = await askModel(d.openRouterKey, model, { max_tokens: 2500, messages: [{ role: "system", content: tagPrompt(store.about) }, { role: "user", content }] }, 60_000), said = readTags(a.text);
          spent += a.cost;
          const fresh = group.flatMap((one, i) => (said.has(i + 1) && !tags.has(one.key) ? [[one.key, said.get(i + 1)]] : []));
          for (const [key, t] of fresh) tags.set(key, t);
          await d.data.saveTags(fresh, model);
          if (fresh.length < group.length) d.log(`tags: ${model} described ${fresh.length} of ${group.length}`);
        } catch (e) { d.log(`tags: ${model}: ${String(e).slice(0, 120)}`); }
      }
    } catch (e) { d.log(`tags: ${String(e).slice(0, 120)}`); }
  });
  d.log(`tags: asked for ${missing.length}, spent ${spent.toFixed(4)} USD`);
}

const lexiconPrompt = (about) =>
  `Ти складаєш словник пошуку для магазину ${about}. Для кожного слова напиши, якими ще словами покупець назве ТЕ САМЕ. Два списки: українською (синоніми, пестливі й розмовні назви, до 5) ` +
  "і російською (переклад обов'язково, синоніми, пестливі назви, до 5). Для тварини додай назви самця, самиці й дитинчати. Лише окремі слова в називному відмінку, найуживаніші перші. " +
  "Не пиши ширших понять, сусідніх предметів і слів, що означають інше. Відповідь: по рядку на слово, слово|українські через кому|російські через кому. Без пояснень.";

/** Reads the model's lines into { word: names }; only words that were asked for, only single words in Cyrillic. */
export function readLexicon(answer, asked) {
  const out = {}, want = new Set(asked);
  for (const l of answer.split("\n")) {
    const [word, ...lists] = l.split("|").map((x) => x.trim().toLowerCase());
    if (want.has(word) && lists.length) out[word] = [...new Set(lists.join(",").split(",").map((x) => x.trim()))].filter((x) => /^[а-яёіїєґʼ’'-]{3,}$/.test(x) && x !== word);
  }
  return out;
}

/** What buyers call the words of the tags, in Ukrainian and Russian. Asked once per word, also when the model knew no other name. */
async function writeLexicon(store, tags, d) {
  const all = [...new Set(tags.flatMap((t) => t.split(",").map((x) => x.trim().toLowerCase())))].filter((x) => /^[а-яіїєґʼ’'-]{3,}$/.test(x));
  const known = await d.data.lexicon(store.key), fresh = all.filter((w) => !known.has(w));
  let spent = 0;
  await inParallel(parts(fresh, 60), d.width ?? 12, async (group) => {
    if (spent >= d.maxUsd) return;
    try {
      const a = await twice(() => askModel(d.openRouterKey, TAG_MODELS[1], { max_tokens: 4500, messages: [{ role: "system", content: lexiconPrompt(store.about) }, { role: "user", content: group.join("\n") }] }, 45_000));
      spent += a.cost;
      const said = readLexicon(a.text, group);
      if (!Object.keys(said).length) throw new Error("answer not readable");
      for (const w of group) known.set(w, said[w] ?? []);
      await d.data.saveLexicon(store.key, group.map((w) => [w, known.get(w)]));
    } catch (e) { d.log(`dictionary: ${String(e).slice(0, 120)}`); }
  });
  if (fresh.length) d.log(`dictionary: ${known.size} words, asked for ${fresh.length}, spent ${spent.toFixed(4)} USD`);
  return all.filter((w) => known.get(w)?.length).map((w) => [w, ...known.get(w)]);
}

/** Makes sure every product has a vector in our database; bge-m3 by OpenRouter costs next to nothing and gives the numbers of the query's vector. */
async function writeVectors(products, d) {
  const texts = new Map(products.map((p) => [p.vk, vectorText(p)])), have = await d.data.knownVectors([...texts.keys()], VECTOR_MODEL), fresh = [...texts].filter(([k]) => !have.has(k));
  await inParallel(parts(fresh, 50), 6, async (group) => {
    const got = await twice(() => d.embed(group.map(([, t]) => t)));
    if (got.length !== group.length) throw new Error("vectors: wrong count");
    await d.data.saveVectors(group.map(([k], n) => [k, toBytes(got[n])]), VECTOR_MODEL);
  });
  if (fresh.length) d.log(`vectors: ${fresh.length} new of ${texts.size}`);
}

/** The vectors come from OpenRouter in one request per call. */
export const embedder = (key) => async (input) => {
  const r = await fetch(`${MODELS_URL}/embeddings`, {
    method: "POST", signal: AbortSignal.timeout(60_000), headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify({ model: VECTOR_MODEL, input }),
  });
  if (!r.ok) throw new Error(`vectors ${r.status}`);
  return (await r.json()).data.sort((a, b) => a.index - b.index).map((x) => x.embedding);
};

/** What the service must know of the products to read a query (engine.mjs). `middle` is the mean direction of up to 2 000 products. */
export function factsOf(products, lexicon, middle) {
  const count = new Map(), said = new Map();
  for (const p of products) {
    const t = wordsOf(p.t), g = wordsOf(p.g);
    for (const w of new Set([...t, ...g])) {
      const x = count.get(w) ?? count.set(w, [0, 0, 0]).get(w);
      x[0] += t.has(w); x[1] += g.has(w); x[2]++;
    }
    for (const s of new Set(p.g.split(",").map((x) => x.trim().toLowerCase()))) if (s.length > 2 && s.length <= 30) said.set(s, (said.get(s) ?? 0) + 1);
  }
  // Tags said about at least two products become hints while the visitor types.
  return { n: products.length, words: [...count].map(([w, x]) => [w, ...x]), hints: [...said].filter(([, c]) => c > 1).sort((a, b) => b[1] - a[1]).slice(0, 5000), lexicon, middle };
}

/** One product in the search database. `h` says whether anything of it changed. */
export function pointOf(store, p) {
  const { s, vk, ...x } = p, z = sizeOf(p.t), l = plainness(p.t);
  const payload = { s: store.key, n: p.id, p: parseFloat(p.p), l, ...(z === null ? {} : { z }), ...(p.out ? { out: true } : {}), x };
  return { id: pointId(store.key, p.id), payload: { ...payload, h: hash(JSON.stringify(payload), vk) }, words: sparse([...[...wordsOf(p.t)].map((w) => [wordId("t", w), 1]), ...[...wordsOf(p.g)].map((w) => [wordId("g", w), 1])]) };
}

const SLOW = 60_000;
/** Brings the store's products in the search database to `products`: new and changed ones first, then what is gone is removed. */
async function fill(store, products, d) {
  const old = new Map();
  for (let offset = null; ;) {
    const page = await d.ask("/points/scroll", "POST", { filter: { must: [{ key: "s", match: { value: store.key } }] }, limit: 5000, with_payload: ["h"], ...(offset ? { offset } : {}) }, SLOW);
    for (const p of page.points) old.set(p.id, p.payload.h);
    if (!(offset = page.next_page_offset)) break;
  }
  const points = products.map((p) => ({ ...pointOf(store, p), vk: p.vk })), fresh = points.filter((p) => old.get(p.id) !== p.payload.h);
  await inParallel(parts(fresh, 200), 4, async (group) => {
    const v = await d.data.vectors(group.map((p) => p.vk), VECTOR_MODEL);
    await d.ask("/points?wait=true", "PUT", { points: group.map((p) => {
      if (!v.has(p.vk)) throw new Error("a product has no vector");
      return { id: p.id, payload: p.payload, vector: { v: v.get(p.vk), w: p.words } };
    }) }, SLOW);
  });
  for (const p of points) old.delete(p.id);
  for (const ids of parts([...old.keys()], 1000)) await d.ask("/points/delete?wait=true", "POST", { points: ids }, SLOW);
  d.log(`search database: ${fresh.length} written, ${old.size} removed of ${points.length}`);
}

/** Changes when the build itself does, so that every index is made again. */
const BUILD = 2;
export const rulesOf = (store) => hash(BUILD, JSON.stringify([store.about, store.synonyms ?? [], store.phrases ?? [], store.imageSize ?? "", store.origins]));

/**
 * Builds the index of `store` from version `load` of its catalog. `last` is what the last build left: { products, build }. `d`: data (db.mjs), ask
 * (qdrant.mjs), embed(texts), openRouterKey, maxUsd, log. Returns what is saved of the index; throws before the first write to the search
 * database when the catalog cannot be trusted.
 */
export async function buildIndex(store, load, last, d) {
  const { items, refused } = readProducts(await d.data.products(store.key));
  d.log(`catalog: ${items.length} products, refused ${refused.length}${refused.length ? ` (${refused.slice(0, 5).join(", ")})` : ""}`);
  const foreign = store.origins.reduce((left, origin) => elsewhere(left, origin), items);
  if (foreign.length) throw new Error(`${foreign.length} of ${items.length} products lead to another site than the store's (${foreign.slice(0, 3).map((it) => it.id).join(", ")}): is this its catalog?`);
  // A catalog that suddenly lost products is a broken export, not a smaller store: the old index goes on.
  if (!items.length || (last?.products && items.length < last.products * 0.8)) throw new Error(`the catalog has ${items.length} products, the index has ${last?.products ?? 0}; not replacing it`);
  const keyed = items.map((it) => ({ it, key: tagKey(it) })), tags = await d.data.tags(keyed.map((x) => x.key)), missing = keyed.filter((x) => !tags.has(x.key));
  if (missing.length) await writeTags(store, missing, tags, d);
  const untagged = keyed.filter((x) => !tags.has(x.key)).length;
  // Without tags a product is found by its title only. A first index waits for them; later prices matter more, and the next load goes on. A few
  // photos that cannot be read never hold a small store back: 2 % of 49 products is less than one.
  if (untagged > Math.max(items.length * 0.02, Math.min(5, items.length * 0.1)) && !last?.build) throw new Error(`${untagged} products have no tags; not publishing`);

  const products = keyed.filter((x) => x.it.s).map(({ it: { s, ...it }, key }) => { const p = { ...it, i: photo(it.i, store.imageSize), g: tags.get(key) ?? "", ...(s === "out" ? { out: true } : {}) }; return { ...p, vk: hash(vectorText(p)) }; });
  const inStock = products.filter((p) => !p.out);
  if (!inStock.length) throw new Error("no product is in stock; not publishing");
  const lexicon = await writeLexicon(store, products.map((p) => p.g), d);
  await writeVectors(products, d);
  const every = Math.ceil(products.length / 2000), middle = await d.data.middle([...new Set(products.filter((_, i) => i % every === 0).map((p) => p.vk))], VECTOR_MODEL);
  if (middle.length !== DIM) throw new Error("the middle of the vectors is not readable");
  const facts = factsOf(products, lexicon, middle.map((x) => +x.toFixed(6)));
  await ensureCollection(d.ask);
  await fill(store, products, d);
  // The new index must find products by their own names; otherwise the store gets its own search back.
  const e = engine(store, facts, (path, method, body) => d.ask(path, method, body, SLOW)), probes = inStock.filter((_, i) => i % Math.ceil(inStock.length / 40) === 0);
  let found = 0;
  for (const p of probes) if ((await e.live(p.t)).some((x) => x.t === p.t)) found++;
  d.log(`${inStock.length} in stock, ${products.length - inStock.length} sold out, found by own name ${found}/${probes.length}, without tags ${untagged}`);
  return { build: hash(load, rulesOf(store), Date.now()), facts, products: items.length, broken: found < probes.length * 0.95 ? `only ${found} of ${probes.length} products are found by their own names` : null };
}
