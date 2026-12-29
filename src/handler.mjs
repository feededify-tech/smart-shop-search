// Routes of the search service: /s the store's line, /v the panel's script, /state, /start, /live, /smart, /hit and /report. `env` is made in
// server.mjs: stores (db.mjs), meters, ask (the search database), cache, limits and keys.
import { card, engine, pickPrompt, PICK_MODELS, PROVIDERS, readPick, VECTOR_MODEL } from "./engine.mjs";
import { MODELS_URL } from "./env.mjs";
import { readRows } from "./journal.mjs";
import { loaderSource } from "./loader.mjs";
import { DIM } from "./qdrant.mjs";
import { norm } from "./text.mjs";
import { verify } from "./token.mjs";

// Prices not confirmed for this long are not shown to visitors: the store gets its own search back.
// A feed may be loaded as rarely as once a day, so this is a day and the first retries of a failed load.
export const STALE = 36 * 3_600_000;
const STATE_TTL = 30_000, STATE_WAIT = 400, MAX_QUERY = 80, DAY_LIMIT = 3000;
const PICK_TIMEOUT = 2500, HEDGE_AFTER = 750, VECTOR_TIMEOUT = 1500;
// Our own vector comes in 30 to 100 ms. Later than this OpenRouter is asked too, and for a while it alone: a slow or missing service costs one wait.
const OWN_WAIT = 250, OWN_REST = 10_000;

const reply = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers } });
const script = (body, cache) => new Response(body, { headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": cache, "access-control-allow-origin": "*", "x-content-type-options": "nosniff" } });

/** What is known of a store: { at, install, engine, build, configs }. Read again every half a minute; a slow database is not waited for when something is known. */
async function storeOf(env, key) {
  const known = env.known.get(key);
  if (known && Date.now() - known.at < STATE_TTL) return known;
  if (!known) return readStore(env, key);
  known.reading ??= readStore(env, key, known).finally(() => { known.reading = null; });
  let late;
  const fresh = await Promise.race([known.reading, new Promise((r) => { late = setTimeout(r, STATE_WAIT, known); })]);
  clearTimeout(late);
  return fresh;
}

async function readStore(env, key, known) {
  try {
    const install = await env.stores.store(key);
    if (!install) { env.known.delete(key); return null; }
    const next = Object.assign(known ?? { configs: new Map() }, { at: Date.now(), install });
    env.known.set(key, next);
    return next;
  } catch (e) {
    // The database did not answer: the last known state is better than no search.
    if (!known) throw e;
    console.error(`state of ${key} not read: ${e.message}`);
    known.at = Date.now() - STATE_TTL + 5000;
    return known;
  }
}

/** Settings never change under one name, so they stay in memory. */
async function configOf(env, key, store, id) {
  if (!id) return null;
  if (!store.configs.has(id)) {
    const body = await env.stores.config(key, id);
    if (!body) return null;
    if (store.configs.size > 4) store.configs.clear();
    store.configs.set(id, body);
  }
  return store.configs.get(id);
}

/** The engine of the index in use. A new one replaces the old only after it has loaded; when it cannot be loaded, the old one goes on answering. */
async function engineOf(env, key, store) {
  if (store.engine && store.build === store.install.index.build) return store.engine;
  store.loading ??= (async () => {
    try {
      const x = await env.stores.facts(key);
      if (!x) throw new Error("no index yet");
      Object.assign(store, { engine: engine(store.install, x.facts, env.ask), build: x.build });
    } catch (e) {
      if (!store.engine) throw e;
      console.error(`index of ${key} not loaded: ${e.message}`);
    } finally { store.loading = null; }
    return store.engine;
  })();
  return store.engine ?? store.loading;
}

async function ask(env, model, system, user, signal) {
  const r = await fetch(`${MODELS_URL}/chat/completions`, {
    method: "POST", signal,
    headers: { authorization: `Bearer ${env.OPENROUTER_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({
      model, temperature: 0, max_tokens: 250, reasoning: { enabled: false }, ...(PROVIDERS[model] ? { provider: PROVIDERS[model] } : {}),
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
    }),
  });
  if (!r.ok) throw new Error(`model ${r.status}`);
  return (await r.json()).choices?.[0]?.message?.content ?? "";
}

/** The query's vector, { vector, from }: ours, or OpenRouter's when ours fails or is late. Null when neither comes in time: the search then goes by words. */
export async function vectorOf(env, text, fetcher = fetch, timeout = VECTOR_TIMEOUT, ownWait = OWN_WAIT) {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), timeout);
  const get = async (from, url, headers, body, read) => {
    const r = await fetcher(url, { method: "POST", signal: stop.signal, headers, body });
    const vector = r.ok ? read(await r.json()) : null;
    if (vector?.length !== DIM) throw new Error(`no vector from ${from}: ${r.status}`);
    return { vector, from };
  };
  const paid = () => get("openrouter", `${MODELS_URL}/embeddings`, { authorization: `Bearer ${env.OPENROUTER_API_KEY}`, "content-type": "application/json" },
    JSON.stringify({ model: VECTOR_MODEL, input: [text] }), (x) => x.data?.[0]?.embedding);
  let late;
  try {
    if (!env.VECTORS_URL || Date.now() < (env.ownRests ?? 0)) return await paid();
    const own = get("own", env.VECTORS_URL, { "content-type": "text/plain; charset=utf-8" }, text, (x) => x.embedding);
    const other = new Promise((resolve, reject) => {
      const start = () => { clearTimeout(late); env.ownRests = Date.now() + OWN_REST; paid().then(resolve, reject); };
      late = setTimeout(start, ownWait);
      own.then(() => clearTimeout(late), start);
    });
    other.catch(() => {});
    return await Promise.any([own, other]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    clearTimeout(late);
    stop.abort();
  }
}

/** `lines` are the products of the pool as the model reads them. The first model answers; when it fails or is slower than HEDGE_AFTER, the second one is asked too and the first good answer wins. */
export async function pick(env, about, query, pool, lines, askModel = ask, hedgeAfter = HEDGE_AFTER, timeout = PICK_TIMEOUT) {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), timeout);
  const user = `Запит: ${query}\n${lines.map((l, n) => `${n + 1}|${l}`).join("\n")}`;
  const one = async (model) => {
    const got = readPick(await askModel(env, model, pickPrompt(about), user, stop.signal), pool);
    if (!got) throw new Error("answer not readable");
    return { ...got, by: model };
  };
  try {
    const first = one(PICK_MODELS[0]);
    let hedge;
    const second = new Promise((resolve, reject) => {
      const start = () => { clearTimeout(hedge); one(PICK_MODELS[1]).then(resolve, reject); };
      hedge = setTimeout(start, hedgeAfter);
      first.then(() => clearTimeout(hedge), start);
    });
    second.catch(() => {});
    return await Promise.any([first, second]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    stop.abort();
  }
}

/** `sold`: the panel knows how to mark a sold-out product. They come after those in stock, and a separate question to the model judges them, so the answer about what can be bought stays the same. */
async function smart(env, key, store, raw, sold, note) {
  const t0 = Date.now(), e = await engineOf(env, key, store), q = e.repair(raw), asked = norm(q), { install } = store;
  // What was asked is written nowhere; only the answers of the day are kept in memory.
  const done = (a) => ({ ...a, ms: Date.now() - t0 });
  const at = `${key}/${store.build}/${sold ? 1 : 0}/${asked}`, hit = env.cache.get(at);
  if (hit) return done({ ...hit, by: "cache" });
  const cards = (list) => list.map(card), want = e.read(q);
  if (want.code) {
    const list = await e.live(q, sold);
    if (list[0]?.id === want.code) return done({ q, exact: cards(list.slice(0, 1)), similar: cards(list.slice(1)), by: "code" });
  }
  // Only limits and no words ("up to 50 UAH"): there is nothing for a model to judge.
  if (want.limits && !want.text) return done({ q, exact: cards(await e.live(q, sold)), similar: [], by: "limits" });
  const said = norm(want.text), core = e.core(said), queries = core && core !== said ? [said, core] : [said];
  // How long each part took, for the journal.
  const [allowed, found] = await Promise.all([env.meters.take(key, install.dayLimit ?? DAY_LIMIT), vectorOf(env, said)]);
  note.parts.vectorMs = Date.now() - t0;
  const vector = found?.vector ?? null, [pool, gone] = await Promise.all([e.pool(queries, vector, want.limits), sold ? e.pool(queries, vector, want.limits, true) : []]), t1 = Date.now();
  Object.assign(note.parts, { prep: t1 - t0, vector: found?.from ?? "none" });
  const names = core && e.names(core), judge = (list) => (allowed && list.length ? pick(env, install.about, names ? `${want.text} (${names})` : want.text, list, list.map(e.line)) : null);
  const [got, out] = await Promise.all([judge(pool), judge(gone)]), judged = got ?? (pool.length ? null : out);
  Object.assign(note.parts, { model: Date.now() - t1, by: judged ? judged.by : allowed ? "words" : "limit" });
  note.warn = !allowed ? "limit" : !vector ? "no_vector" : !judged && (pool.length || gone.length) ? "no_model" : "";
  const exact = judged ? [...(got?.exact ?? []), ...(out?.exact ?? [])] : await e.live(q, sold);
  let similar = judged ? [...(got?.similar ?? []), ...(out?.similar ?? [])].slice(0, 8) : [];
  // No model: the words say what is exact, and the nearest by meaning are offered as similar, because nobody judged them.
  if (!judged && vector) similar = pool.filter((p) => !exact.some((x) => x.id === p.id)).slice(0, 8);
  // Nothing keeps the limit: what was asked for in another size or price is still worth showing.
  if (!similar.length && !exact.length && want.limits) similar = await e.live(want.text, sold);
  const answer = { q, exact: cards(exact), similar: cards(similar), by: judged ? judged.by : allowed ? "words" : "limit" };
  // An answer without its sold-out half is not kept for the day.
  if (judged && vector && (out || !gone.length)) env.cache.set(at, answer);
  return done({ ...answer, prep: t1 - t0, vector: found?.from ?? null });
}

/** Asks for one product of the store the way a visitor's request does; throws when the service cannot answer for it. */
export async function probe(env, key) {
  const store = await storeOf(env, key);
  if (!store) throw new Error("no such store");
  await engineOf(env, key, store);
  await env.ask("/points/scroll", "POST", { limit: 1, with_payload: false, filter: { must: [{ key: "s", match: { value: key } }] } });
}

/** `visitor`: the address of the browser, for the limits only. `note` is filled for the journal: route, store, test, rid, parts, warn. */
export async function handle(req, env, visitor = "", note = {}) {
  note.parts = {};
  const url = new URL(req.url), [, route, last] = url.pathname.split("/");
  if (url.pathname === "/healthz") return reply({ ok: true });
  if (req.method !== (route === "hit" ? "POST" : "GET")) return reply({ error: "method" }, 405);
  const name = (last ?? "").replace(/\.js$/, "");
  if (!/^[\w-]{4,64}$/.test(name)) return reply({ error: "not_found" }, 404);
  if (route === "s") return script(loaderSource(env.publicUrl ?? url.origin, name), "public, max-age=300");
  if (route === "v") {
    // A script never changes under its name, so a page does not wait for the database.
    env.scripts ??= new Map();
    const body = env.scripts.get(name) ?? await env.stores.script(name);
    if (body && env.scripts.size < 50) env.scripts.set(name, body);
    return body ? script(body, "public, max-age=31536000, immutable") : reply({ error: "not_found" }, 404);
  }
  if (!["state", "start", "live", "smart", "report", "hit"].includes(route)) return reply({ error: "not_found" }, 404);

  if (route !== "hit" && route !== "report") Object.assign(note, { route, store: name, rid: /^[\da-f]{8}$/.test(url.searchParams.get("r")) ? url.searchParams.get("r") : "" });
  if (note.rid) env.journal?.came(note.rid);
  const store = await storeOf(env, name);
  if (!store) return reply({ error: "not_found" }, 404);
  const { install } = store, token = url.searchParams.get("t");
  if (route === "report") {
    if (!(await verify(env.SIGNING_KEY, name, "report", token))) return reply({ error: "forbidden" }, 403);
    const { build, products, builtAt, checkedAt, error } = install.index;
    const days = Math.min(90, Number(url.searchParams.get("days")) || 7), seen = await env.meters.report(name, days);
    if (url.searchParams.has("log")) seen.log = await env.meters.log(name, days);
    seen.paused = env.guard?.paused(name) ?? false;
    return reply({ state: install.state, stop: install.stop, index: build, products, builtAt, checkedAt, error, ...seen });
  }

  const origin = req.headers.get("origin");
  if (!install.origins.includes(origin)) return reply({ error: "origin" }, 403);
  const cors = { "access-control-allow-origin": origin, vary: "origin" };
  const test = token ? await verify(env.SIGNING_KEY, name, "test", token) : false;
  Object.assign(note, { test, known: true });
  const fresh = Date.now() - Date.parse(install.index.checkedAt ?? 0) < STALE;
  const on = Boolean(install.index.build) && (test || (install.state === "live" && !install.stop && fresh && !env.guard?.paused(name))), pair = test ? install.test : install.live;
  if (route === "state") {
    const config = on && pair?.script && (await configOf(env, name, store, pair.config));
    return reply(config ? { on: true, test, script: pair.script, config } : { on: false }, 200, cors);
  }
  const who = `${name}:${visitor}`;
  if (route === "hit") {
    // Also of a store that was just stopped: its open pages still tell what they met.
    if (!test && install.state !== "live") return reply({ error: "off" }, 403, cors);
    let rows;
    // Panels before the journal send only the name of the event.
    try { rows = readRows(url.searchParams.has("e") ? JSON.stringify([{ e: url.searchParams.get("e") }]) : await req.text()); } catch { return reply({ error: "event" }, 400, cors); }
    if (!env.limit("live", who)) return reply({ error: "too_many" }, 429, cors);
    for (const row of rows) {
      if (row.event !== "open") env.journal?.browser(name, test, row, req.headers.get("user-agent") ?? "");
      const many = env.meters.hit(name, row.event, test, who, row.ago > 600_000);
      if (many) env.failures?.(install, many);
    }
    return reply({ ok: true }, 200, cors);
  }
  if (!on) return reply({ error: "off" }, 403, cors);
  if (route === "start") {
    // What the panel shows before anything is typed.
    const [config, e] = await Promise.all([configOf(env, name, store, pair?.config), engineOf(env, name, store)]);
    return reply({ items: (await e.byIds(config?.hits ?? [])).filter((p) => !p.out).slice(0, 8).map(card) }, 200, cors);
  }
  const q = (url.searchParams.get("q") ?? "").trim().slice(0, MAX_QUERY);
  if (!norm(q)) return reply({ error: "query" }, 400, cors);
  if (!env.limit(route, who)) return reply({ error: "too_many" }, 429, cors);
  // A panel published before sold-out products were shown does not ask for them: it would not mark them.
  const sold = url.searchParams.get("out") === "1";
  if (route === "smart") return reply(await smart(env, name, store, q, sold, note), 200, cors);
  const e = await engineOf(env, name, store), fixed = e.repair(q);
  return reply({ q: fixed, items: (await e.live(fixed, sold)).map(card), suggest: e.suggest(fixed) }, 200, cors);
}
