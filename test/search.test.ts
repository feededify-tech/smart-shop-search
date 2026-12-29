// Reading a query, the order of products, the build of an index, the routes and
// what may stop a store. The search database is a small fake that keeps points and counts scores as Qdrant does.
import { expect } from "expect";
import { describe, test } from "node:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { alerts } from "../src/alert.mjs";
import { getPhoto, buildIndex, elsewhere, factsOf, photo, pointOf, readLexicon, readProducts, readTags, smaller, tagKey, toBytes } from "../src/build.mjs";
import { clean, look } from "../src/builder.mjs";
import { checkConfig } from "../src/config.mjs";
import { engine, PICK_MODELS, PROVIDERS, readPick } from "../src/engine.mjs";
import { guard } from "../src/guard.mjs";
import { handle, pick, probe, vectorOf } from "../src/handler.mjs";
import { clean as cleanText, deviceOf, journal, readRows } from "../src/journal.mjs";
import { loaderSource } from "../src/loader.mjs";
import { cache, limiter } from "../src/memory.mjs";
import { meters } from "../src/meter.mjs";
import { DIM, ensureCollection } from "../src/qdrant.mjs";
import { readQuery, sizeOf } from "../src/query.mjs";
import { sign, verify } from "../src/token.mjs";
import { watch } from "../src/watch.mjs";

/** Points by id, with the parts of the Qdrant API the service uses. */
function fakeDb() {
  const points = new Map<string, any>(), calls: string[] = [];
  let made: any = null;
  const cos = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i], 0) / (Math.hypot(...a) * Math.hypot(...b) || 1);
  const keeps = (f: any) => (p: any) => !(f?.must_not ?? []).some((c: any) => p.payload[c.key] === c.match.value) && (f?.must ?? []).every((c: any) => {
    const v = p.payload[c.key];
    if (c.range) return v !== undefined && !(v < c.range.gte) && !(v > c.range.lte);
    return c.match.any ? c.match.any.includes(v) : v === c.match.value;
  });
  const dot = (q: any, p: any) => q.indices.reduce((s: number, id: number, i: number) => { const j = p.vector.w.indices.indexOf(id); return s + (j < 0 ? 0 : q.values[i] * p.vector.w.values[j]); }, 0);
  const run = (q: any, from: any[] = [...points.values()]): any[] => {
    const inner = q.prefetch && [q.prefetch].flat().flatMap((x: any) => run(x, from));
    const list = inner ? [...new Map(inner.map((x: any) => [x.id, x])).values()] as any[] : from.filter(keeps(q.filter));
    const score = Array.isArray(q.query) ? (p: any) => cos(q.query, p.vector.v) : q.query.formula ? (p: any) => p.score + q.query.formula.sum[1].mult[0] * p.payload.l : (p: any) => dot(q.query, p);
    return list.map((p) => ({ ...p, score: score(p) })).filter((p) => Array.isArray(q.query) || p.score > 0).sort((a, b) => b.score - a.score).slice(0, q.limit);
  };
  const ask = async (path: string, method = "GET", body?: any): Promise<any> => {
    calls.push(`${method} ${path}`);
    if (path === "") { if (method === "PUT") made = { payload_schema: {} }; return made; }
    if (path.startsWith("/index")) { made.payload_schema[body.field_name] = true; return {}; }
    if (path === "/points/scroll") {
      const list = [...points.values()].filter(keeps(body.filter));
      if (body.order_by) list.sort((a, b) => a.payload[body.order_by] - b.payload[body.order_by]);
      return { points: list.slice(0, body.limit), next_page_offset: null };
    }
    if (path === "/points/query") return { points: run(body) };
    if (path === "/points/query/batch") return body.searches.map((q: any) => ({ points: run(q) }));
    if (path === "/facet") return { hits: [...new Set([...points.values()].map((p) => p.payload.s))].map((value) => ({ value })) };
    if (path.startsWith("/points/delete")) { for (const p of [...points.values()]) if (body.points ? body.points.includes(p.id) : keeps(body.filter)(p)) points.delete(p.id); return {}; }
    if (path.startsWith("/points?")) { for (const p of body.points) points.set(p.id, p); return {}; }
    throw new Error(`the fake does not know ${path}`);
  };
  return { points, calls, ask };
}

const names = ["Форма Ялинка (10 см)", "Форма Сніжинка (7 см)", "Трафарет Троянда", "Топер З днем народження", "Насадка 37", "Коробка для пряників"];
const goods = names.map((t, i) => ({ id: String(i), t, u: `https://shop.test/${i}`, i: `https://shop.test/${i}.jpg`, p: `${10 * (i + 1)} UAH`, c: "Форми", g: i === 0 ? "ялинка, новий рік" : "", vk: String(i) }));
const unit = (n: number) => Array.from({ length: DIM }, (_, j) => (j === n ? 1 : 0));
const shop = { key: "shop0001", synonyms: [["вирубка", "форма"]] as string[][], phrases: [] as string[][] };
function open(products: any[] = goods, store: any = shop, lexicon: string[][] = []) {
  const db = fakeDb();
  products.forEach((p, i) => { const { words: w, ...x } = pointOf(store, p); db.points.set(x.id, { ...x, vector: { v: unit(i), w } }); });
  return engine(store, factsOf(products, lexicon, Array(DIM).fill(0)), db.ask);
}
const e = open(), titles = async (x: any, q: string) => (await x.live(x.repair(q))).map((p: any) => p.t), first = async (q: string) => (await titles(e, q))[0];

describe("words", () => {
  test("typos, forms, layout, transliteration and synonyms", async () => {
    expect(await first("сніжнка")).toBe(names[1]);
    expect(await first("троянди")).toBe(names[2]);
    expect(await first("zkbyrf")).toBe(names[0]);
    expect(await first("toper")).toBe(names[3]);
    expect(await first("вирубка ялинка")).toBe(names[0]);
    expect(await first("тр")).toBe(names[2]);
    expect(await titles(e, "холодильник")).toEqual([]);
  });
  test("hints go on from what is typed and are said about two products or more", () => {
    const two = open(goods.map((p, i) => ({ ...p, g: i < 2 ? "кінь, новорічний коник, трафарет кінь" : "коник" })));
    expect(two.suggest("кін")).toEqual(["кінь", "трафарет кінь"]);
    expect(two.suggest("новорічний ко")).toEqual(["новорічний коник"]);
    expect(two.suggest("к")).toEqual([]);
  });
  test("the dictionary finds a product by another name, also in Russian and in another form", async () => {
    const d = open(goods, shop, [["ялинка", "ёлка", "елочка"], ["троянда", "роза"]]);
    expect((await titles(d, "ёлки"))[0]).toBe(names[0]);
    expect((await d.live("роза"))[0].t).toBe(names[2]);
    expect(readLexicon("кінь|коник, морський коник|конь, конь, horse\nвовк|вовчик|волк\nсміття", ["кінь"])).toEqual({ "кінь": ["коник", "конь"] });
  });
  test("words said of most products are not the core of a query", () => {
    const many = open(Array.from({ length: 60 }, (_, i) => ({ ...goods[0], id: String(i), t: i ? `Форма для пряників ${i}` : "Форма Кінь", g: "" })));
    expect(many.core("форма для пряників кінь")).toBe("кінь");
    expect(many.core("форма для пряників")).toBe("");
  });
  test("of equal matches the plainest name goes first while typing", async () => {
    const z = open(["Набір форма та штамп Зайчик (9 см)", "Зайчик (12 х 6 см)"].map((t, i) => ({ ...goods[0], id: String(i), t, g: "" })));
    expect((await z.live("зайчик")).map((p: any) => p.id)).toEqual(["1", "0"]);
  });
  test("meaning moves a product up, and without the vector words alone find", async () => {
    expect((await e.pool(["подарунок"], unit(4)))[0].t).toBe(names[4]);
    expect((await e.pool(["троянда"], null)).map((p: any) => p.t)).toEqual([names[2]]);
  });
  test("the model reads a short line: no size, the first tag and then only those that tell products apart", () => {
    const tag = (i: number) => `форма для печива, вирубка для печива, ${i ? `мотив ${i}` : "Кінь, грива, копито, вуздечка"}`;
    const many = open(Array.from({ length: 60 }, (_, i) => ({ ...goods[0], id: String(i), t: `Форма ${i}`, g: tag(i) })));
    const line = (t: string, g: string) => many.line({ t, g });
    expect(line("Форма Кінь (10,5 см)", tag(0))).toBe("Форма Кінь|форма для печива, Кінь, грива, копито");
    expect(line("Коробка (біла)", "")).toBe("Коробка (біла)|");
  });
  test("a store's own phrases are read as what its products say", () => {
    const own = open(goods, { ...shop, phrases: [["для крему", "насадка"]] });
    expect(own.read("річ для крему").text).toBe("річ насадка");
    expect(own.read("для кремування").text).toBe("для кремування");
  });
  test("sold-out products come last and only when asked for; the candidates of the model are taken apart", async () => {
    const some = open(["Зайчик", "Зайчик (12 х 6 см)", "Набір Зайчик"].map((t, i) => ({ ...goods[0], id: String(i), t, g: "", ...(i === 0 ? { out: true } : {}) })));
    const ids = (list: any[]) => list.map((p) => p.id);
    expect(ids(await some.live("зайчик"))).toEqual(["1", "2"]);
    expect(ids(await some.live("зайчик", true))).toEqual(["1", "2", "0"]);
    expect(ids(await some.live("до 50 грн", true)).at(-1)).toBe("0");
    expect(ids(await some.pool(["зайчик"], null)).sort()).toEqual(["1", "2"]);
    expect(ids(await some.pool(["зайчик"], null, null, true))).toEqual(["0"]);
  });
  test("limits leave out what breaks them, an article goes first, another store's products are never found", async () => {
    const long = open(goods.map((p) => ({ ...p, id: String(100 + Number(p.id)) }))), ids = async (q: string) => (await long.live(q)).map((p: any) => p.id);
    expect(await ids("форма до 8 см")).toEqual(["101"]);
    expect((await ids("дешевше 20 грн")).sort()).toEqual(["100", "101"]);
    expect((await ids("104"))[0]).toBe("104");
    expect((await long.pool(["форма"], unit(0), long.read("форма до 8 см").limits)).map((p: any) => p.id)).toEqual(["101"]);
    const db = fakeDb(), { words: w, ...x } = pointOf({ key: "other001" }, goods[2]);
    db.points.set(x.id, { ...x, vector: { v: unit(2), w } });
    const mine = engine(shop, factsOf(goods, [], Array(DIM).fill(0)), db.ask);
    expect(await mine.live("троянда")).toEqual([]);
    expect(await mine.pool(["троянда"], unit(2))).toEqual([]);
    expect(await mine.byIds(["2"])).toEqual([]);
  });
});

describe("picking", () => {
  test("reads both lines, drops repeats and numbers outside the pool", () => {
    expect(readPick("Т: 2, 1, 2, 99\nС: 1, 3", [10, 11, 12])).toEqual({ exact: [11, 10], similar: [12] });
    expect(readPick("Т: 0\nС: 0", [10])).toEqual({ exact: [], similar: [] });
    expect(readPick("не знаю", [10])).toBeNull();
  });
  const two = goods.slice(0, 2);
  const ask = (plan: Record<string, () => Promise<string>>) => (_: unknown, model: string) => plan[model.split("/")[1].split("-")[0]]();
  const late = (ms: number, s: string) => () => new Promise<string>((r) => setTimeout(() => r(s), ms));
  test("the first model is held to a price and a precision, never to one provider that may leave", () => {
    const rule = (PROVIDERS as Record<string, any>)[PICK_MODELS[0]];
    expect(rule.max_price.prompt).toBeGreaterThan(0);
    expect(rule.quantizations).toEqual(["fp8"]);
    expect(rule.only).toBeUndefined();
  });

  test("a failed or slow first model is covered by the second", async () => {
    const good = late(1, "Т: 1\nС: 0");
    expect((await pick({}, "", "q", two, ["a", "b"], ask({ deepseek: async () => { throw new Error("503"); }, gemma: good }), 1000, 500))?.by).toContain("gemma");
    expect((await pick({}, "", "q", two, ["a", "b"], ask({ deepseek: late(300, "Т: 2\nС: 0"), gemma: good }), 20, 500))?.by).toContain("gemma");
    expect((await pick({}, "", "q", two, ["a", "b"], ask({ deepseek: good, gemma: async () => { throw new Error("not asked"); } }), 100, 500))?.by).toContain("deepseek");
    expect(await pick({}, "", "q", two, ["a", "b"], ask({ deepseek: async () => "?", gemma: async () => "?" }), 5, 500)).toBeNull();
  });
});

test("the query's vector; when it does not come in time the search goes on without it", async () => {
  const v = Array(DIM).fill(1), json = (x: unknown) => (async () => new Response(JSON.stringify(x))) as any;
  expect(await vectorOf({} as any, "q", json({ data: [{ embedding: v }] }))).toEqual({ vector: v, from: "openrouter" });
  expect(await vectorOf({} as any, "q", json({ data: [{ embedding: [1] }] }))).toBeNull();
  expect(await vectorOf({} as any, "q", (async () => { throw new Error("down"); }) as any)).toBeNull();
});
test("our own vector first; when it fails or is late OpenRouter answers, and ours rests for a while", async () => {
  const v = Array(DIM).fill(1), asked: string[] = [], good = () => new Response(JSON.stringify({ embedding: v, data: [{ embedding: v }] }));
  const net = (own: () => Promise<Response>) => (async (url: string) => { asked.push(url.includes("openrouter") ? "openrouter" : "own"); return asked.at(-1) === "own" ? own() : good(); }) as any;
  const run = async (own: () => Promise<Response>, env: any = { VECTORS_URL: "http://vectors:9100/" }) => { asked.length = 0; return { from: (await vectorOf(env, "q", net(own), 500, 20))?.from, asked: asked.join(), env }; };
  expect(await run(async () => good())).toMatchObject({ from: "own", asked: "own" });
  for (const own of [async () => new Response("{}", { status: 503 }), async () => { throw new Error("no such host"); }, () => new Promise<Response>(() => {})]) {
    const first = await run(own);
    expect(first).toMatchObject({ from: "openrouter", asked: "own,openrouter" });
    expect(await run(own, first.env)).toMatchObject({ from: "openrouter", asked: "openrouter" });
  }
  expect(await run(async () => good(), { VECTORS_URL: "http://vectors:9100/", ownRests: Date.now() - 1 })).toMatchObject({ from: "own" });
});

test("nothing writes down what a visitor asks, and nobody is drawn into a share", () => {
  const dir = join(import.meta.dirname, ".."), code = [...readdirSync(join(dir, "src")).map((f) => join(dir, "src", f)), join(dir, "store/panel.mjs")].map((f) => readFileSync(f, "utf8")).join("\n");
  expect(code).not.toMatch(/search_share|Math\.random|install\.share/);
});

test("a signed link works for its store and scope until it expires", async () => {
  const now = 1_800_000_000, t = await sign("secret", "store1", "test", now + 60);
  expect(await verify("secret", "store1", "test", t, now)).toBe(true);
  expect(await verify("secret", "store2", "test", t, now)).toBe(false);
  expect(await verify("secret", "store1", "report", t, now)).toBe(false);
  expect(await verify("secret", "store1", "test", t, now + 61)).toBe(false);
  expect(await verify("other", "store1", "test", t, now)).toBe(false);
  expect(await verify("secret", "store1", "test", null, now)).toBe(false);
});

describe("service", () => {
  const facts = { build: "b1", facts: factsOf(goods, [], Array(DIM).fill(0)) }, stopped: string[] = [];
  const base = { key: "shop0001", origins: ["https://shop.test"], about: "форм", synonyms: [], phrases: [], state: "off", dayLimit: 5, test: { script: "v2", config: "c2" }, live: { script: "v1", config: "c1" }, stop: null as any,
    index: { build: "b1" as string | null, products: 6, checkedAt: new Date().toISOString() } };
  const all: Record<string, any> = {
    shop0001: base, fresh001: { ...base, state: "live" }, stale001: { ...base, state: "live", index: { ...base.index, checkedAt: new Date(Date.now() - 37 * 3_600_000).toISOString() } },
    stopped1: { ...base, state: "live", stop: { why: "x" } }, unbuilt1: { ...base, index: { ...base.index, build: null } },
  };
  const db = fakeDb();
  goods.forEach((p, i) => { const { words: w, ...x } = pointOf(base, p); db.points.set(x.id, { ...x, vector: { v: unit(i), w } }); });
  let down = false;
  const env: any = {
    SIGNING_KEY: "secret", known: new Map(), cache: cache(), limit: limiter({ live: 100, smart: 0 }), ask: db.ask,
    meters: { hit: (_: string, ev: string) => (ev === "fail" ? { failed: 5, used: 6 } : null), report: async () => ({ hits: [], spent: [] }) },
    stores: { store: async (k: string) => { if (down) throw new Error("down"); return all[k] ?? null; }, facts: async () => facts, stop: async (k: string) => { stopped.push(k); }, script: async () => "code", config: async (_: string, id: string) => ({ color: id, hits: ["3", "gone", "0"] }) },
  };
  const call = async (path: string, origin = "https://shop.test", method = "GET") => {
    const r = await handle(new Request(`https://s.test${path}`, { method, headers: { origin } }), env, "1.1.1.1");
    return { status: r.status, body: await r.json() as any };
  };
  test("a store that is off answers only the test link, and only its own site", async () => {
    const t = await sign("secret", "shop0001", "test", Math.floor(Date.now() / 1000) + 60);
    expect((await call("/state/shop0001")).body).toEqual({ on: false });
    expect((await call("/live/shop0001?q=ялинка")).status).toBe(403);
    expect((await call("/start/shop0001")).status).toBe(403);
    expect((await call(`/start/shop0001?t=${t}`)).body.items.map((x: any) => x.id)).toEqual(["3", "0"]);
    expect((await call(`/state/shop0001?t=${t}`)).body).toMatchObject({ on: true, test: true, script: "v2", config: { color: "c2" } });
    expect((await call(`/live/shop0001?q=ялинка&t=${t}`)).body.items[0]).toMatchObject({ title: names[0], price: "10 UAH" });
    expect((await call(`/live/shop0001?q=ялинка&t=${t}`, "https://other.test")).status).toBe(403);
    expect((await call(`/smart/shop0001?q=ялинка&t=${t}`)).status).toBe(429);
    expect((await call("/report/shop0001")).status).toBe(403);
    expect((await call("/state/nobody01")).status).toBe(404);
    expect((await call("/healthz")).body).toEqual({ ok: true });
    const u = await sign("secret", "unbuilt1", "test", Math.floor(Date.now() / 1000) + 60);
    expect((await call(`/state/unbuilt1?t=${u}`)).body).toEqual({ on: false });
  });
  test("when no model answers, the words say what is exact and the nearest by meaning are only similar", async () => {
    const t = await sign("secret", "shop0001", "test", Math.floor(Date.now() / 1000) + 60), real = globalThis.fetch;
    const on = { ...env, known: new Map(), cache: cache(), limit: () => true, meters: { ...env.meters, take: async () => false } };
    globalThis.fetch = (async () => new Response(JSON.stringify({ data: [{ embedding: unit(4) }] }))) as any;
    const smart = async (q: string) => (await handle(new Request(`https://s.test/smart/shop0001?q=${encodeURIComponent(q)}&t=${t}`, { headers: { origin: "https://shop.test" } }), on, "1.1.1.1")).json() as any;
    try {
      const word = await smart("ялинка"), none = await smart("холодильник");
      expect(word.by).toBe("limit");
      expect(word.exact.map((x: any) => x.title)).toEqual([names[0]]);
      expect(word.similar.map((x: any) => x.title)).not.toContain(names[0]);
      expect(none.exact).toEqual([]);
      expect(none.similar[0].title).toBe(names[4]);
    } finally { globalThis.fetch = real; }
  });
  test("a sold-out product is sent marked, and only to a panel that asks for it", async () => {
    const t = await sign("secret", "shop0001", "test", Math.floor(Date.now() / 1000) + 60), point: any = [...db.points.values()].find((p: any) => p.payload.n === "0");
    point.payload.out = point.payload.x.out = true;
    try {
      expect((await call(`/live/shop0001?q=ялинка&t=${t}`)).body.items.map((x: any) => x.id)).not.toContain("0");
      expect((await call(`/live/shop0001?q=ялинка&out=1&t=${t}`)).body.items.at(-1)).toMatchObject({ id: "0", soldOut: true });
      expect((await call(`/start/shop0001?t=${t}`)).body.items.map((x: any) => x.id)).toEqual(["3"]);
    } finally { delete point.payload.out; delete point.payload.x.out; }
  });
  test("a live store is shown while its prices are fresh and it was not stopped", async () => {
    expect((await call("/state/fresh001")).body).toEqual({ on: true, test: false, script: "v1", config: expect.anything() });
    expect((await call("/state/stale001")).body.on).toBe(false);
    expect((await call("/state/stopped1")).body.on).toBe(false);
    expect((await call("/hit/fresh001?e=x", undefined, "POST")).status).toBe(400);
    expect((await call("/hit/fresh001?e=open", undefined, "POST")).status).toBe(200);
    expect(stopped).toEqual([]);
    // The database being away does not switch a known store off.
    down = true; env.known.get("fresh001").at = 0;
    expect((await call("/state/fresh001")).body.on).toBe(true);
    down = false;
    // Failures in browsers are told to a person and stop nothing.
    const told: any[] = [];
    env.failures = (install: any, x: any) => told.push([install.key, x.failed]);
    await call("/hit/fresh001?e=fail", undefined, "POST");
    delete env.failures;
    expect(told).toEqual([["shop0001", 5]]);
    expect(stopped).toEqual([]);
    expect((await call("/state/fresh001")).body.on).toBe(true);
  });
  test("a paused store gets its own search back, and its open pages still tell what they met", async () => {
    const rows: any[] = [], on = { ...env, guard: { paused: () => true }, journal: { came: () => {}, browser: (...a: any[]) => rows.push(a) } };
    const send = (path: string, body?: string) => handle(new Request(`https://s.test${path}`, { method: body ? "POST" : "GET", headers: { origin: "https://shop.test", "user-agent": "x" }, body }), on, "1.1.1.1");
    expect(await (await send("/state/fresh001")).json()).toEqual({ on: false });
    expect((await send("/live/fresh001?q=a")).status).toBe(403);
    expect((await send("/hit/fresh001", JSON.stringify([{ e: "fail", step: "live", why: "timeout", ms: 3001, rid: "00ff00ff" }, { e: "open" }]))).status).toBe(200);
    expect((await send("/hit/fresh001", "{")).status).toBe(400);
    expect(rows.map((r) => [r[0], r[1], r[2].step, r[2].why, r[2].ms])).toEqual([["fresh001", false, "live", "timeout", 3001]]);
  });
  test("a request leaves its route, number and parts for the journal, and a store can be tried from inside", async () => {
    const note: any = {};
    await handle(new Request("https://s.test/live/fresh001?q=a&r=0a1b2c3d", { headers: { origin: "https://shop.test" } }), env, "1.1.1.1", note);
    expect(note).toMatchObject({ route: "live", store: "fresh001", rid: "0a1b2c3d", known: true, test: false });
    await expect(probe({ ...env, ask: async () => { throw new Error("down"); } }, "fresh001")).rejects.toThrow("down");
    await expect(probe(env, "nobody01")).rejects.toThrow("no such store");
  });
});

describe("counting", () => {
  const sink = () => { const rows: any = { hits: [] }; return { rows, data: { spentToday: async () => 3, addHits: async (r: any[]) => { rows.hits.push(...r); } } as any }; };
  test("the day's limit goes on after a restart, also for requests that come together", async () => {
    const m = meters(sink().data);
    expect((await Promise.all([1, 2, 3].map(() => m.take("s", 5)))).filter(Boolean).length).toBe(2);
  });
  test("five visitors with an error are told to a person, one visitor, a small share or an old record is not", () => {
    const m = meters(sink().data), why = (n: number, s: string) => Array.from({ length: n }, (_, i) => m.hit(s, "fail", false, `v${i}`)).at(-1);
    expect(Array.from({ length: 9 }, () => m.hit("a", "fail", false, "one")).every((x) => x === null)).toBe(true);
    expect(why(5, "b")).toEqual({ failed: 5, used: 5 });
    expect(Array.from({ length: 9 }, (_, i) => m.hit("e", "fail", false, `v${i}`, true)).every((x) => x === null)).toBe(true);
    for (let i = 0; i < 60; i++) m.hit("c", "open", false, `w${i}`);
    expect(why(5, "c")).toBeNull();
    expect(Array.from({ length: 9 }, (_, i) => m.hit("d", "fail", true, `v${i}`)).every((x) => x === null)).toBe(true);
  });
  test("what could not be written is written next time, without a visitor in it", async () => {
    const { rows, data } = sink(), m = meters({ ...data, addHits: async (r: any[]) => { if (fail) throw new Error("down"); rows.hits.push(...r); } }, () => {});
    let fail = true;
    m.hit("s", "open", false, "1.2.3.4"); m.hit("s", "open", false, "1.2.3.4");
    await m.flush();
    fail = false;
    await m.flush(); await m.flush();
    expect(rows.hits).toEqual([{ store: "s", day: new Date().toISOString().slice(0, 10), event: "open", test: 0, n: 2 }]);
    expect(JSON.stringify(rows)).not.toContain("1.2.3.4");
  });
  test("answers are kept a day at most and up to a number; requests are limited per visitor", () => {
    const c = cache(2);
    c.set("a", 1); c.set("b", 2); c.get("a"); c.set("c", 3);
    expect([c.get("a"), c.get("b"), c.get("c"), cache(2, -1).get("a")]).toEqual([1, null, 3, null]);
    const l = limiter({ live: 2 });
    expect([l("live", "x"), l("live", "x"), l("live", "x"), l("live", "y")]).toEqual([true, true, false, true]);
  });
});

test("a query names an article, a limit or the symbol of a year", () => {
  const day = new Date("2026-12-23");
  expect(readQuery("артикул 2365", day).code).toBe("2365");
  expect(readQuery("2365", day).code).toBe("2365");
  expect(readQuery("2027", day).code).toBeNull();
  expect(readQuery("насадка 37", day)).toEqual({ text: "насадка 37", code: null, limits: [] });
  expect(readQuery("форма ялинка до 5,5 см", day)).toEqual({ text: "форма ялинка", code: null, limits: [{ what: "size", least: false, value: 5.5 }] });
  expect(readQuery("топер дешевше 50 грн", day).limits).toEqual([{ what: "price", least: false, value: 50 }]);
  expect(readQuery("символ 2027 року", day).text).toBe("коза вівця баранчик");
  expect(readQuery("форма символ року", day).text).toBe("форма коза вівця баранчик");
  expect(readQuery("подарунок до дня народження 5 років", day).limits).toEqual([]);
  expect([sizeOf("Зайчик (5 х 5,5см)"), sizeOf("Форма (80 мм)"), sizeOf("Насадка 37"), sizeOf("Лоток (12 шт)")]).toEqual([5.5, 8, null, null]);
});

describe("build", () => {
  const store = { key: "shop0001", origins: ["https://shop.test"], about: "форм", synonyms: [], phrases: [], index: {} as any };
  const row = (i: number, price = "10", more = {}) => ({ product_id: String(i), title: `Форма ${["Ялинка", "Зірка", "Кінь"][i]}`, link: `https://shop.test/${i}`, image: `https://shop.test/${i}.jpg`, price, sale_price: null, price_currency: "UAH", availability: "in_stock", product_type: "Форми", ...more });
  const world = () => {
    const db = fakeDb(), vectors = new Map<string, number[]>(), embedded: string[] = [], lines: string[] = [];
    const tags = new Map([0, 1, 2].map((i) => [tagKey({ t: row(i).title, i: row(i).image }), "Новий Рік"]));
    const w = {
      db, embedded, lines, tags, rows: [row(0), row(1), row(2)] as any[],
      run: (last: any = null, s: any = store, more: any = {}) => buildIndex(s, "1", last, {
        ask: db.ask, openRouterKey: "", maxUsd: more.maxUsd ?? 0, readPhoto: more.readPhoto, log: (l: string) => { lines.push(l); },
        embed: async (t: string[]) => { embedded.push(...t); return t.map((_, i) => unit(embedded.length - t.length + i)); },
        data: {
          products: async () => w.rows, tags: async (k: string[]) => new Map(k.filter((x) => tags.has(x)).map((x) => [x, tags.get(x)])), saveTags: async (rows: any[]) => { more.saved?.push(...rows); }, lexicon: async () => new Map([["новий", []], ["рік", []]]), saveLexicon: async () => {},
          knownVectors: async (k: string[]) => new Set(k.filter((x) => vectors.has(x))), saveVectors: async (r: any[]) => { for (const [k, v] of r) vectors.set(k, [...v]); }, vectors: async (k: string[]) => new Map(k.map((x) => [x, vectors.get(x)])), middle: async () => Array(DIM).fill(0),
        },
      } as any),
    };
    return w;
  };
  test("a changed price writes one product and asks no model again; a sold-out product stays marked, one to order leaves", async () => {
    const w = world(), one = await w.run();
    expect([one.products, one.broken, w.embedded.length, w.db.points.size]).toEqual([3, null, 3, 3]);
    w.rows[0] = row(0, "12");
    await new Promise((r) => setTimeout(r, 2)); // the number of a build is made of the time in milliseconds
    const two = await w.run({ products: 3, build: one.build });
    expect(two.build).not.toBe(one.build);
    expect(w.embedded.length).toBe(3);
    expect(w.lines.at(-2)).toContain("1 written, 0 removed");
    expect([...w.db.points.values()].map((p) => p.payload.x.p).sort()).toEqual(["10 UAH", "10 UAH", "12 UAH"]);
    w.rows[1] = row(1, "10", { availability: "out_of_stock" });
    const three = await w.run({ products: 3, build: two.build });
    expect([...w.db.points.values()].filter((p) => p.payload.out).map((p) => [p.payload.n, p.payload.x.out])).toEqual([["1", true]]);
    expect([w.db.points.size, w.embedded.length]).toEqual([3, 3]);
    w.rows[1] = row(1, "10", { availability: "preorder" });
    await w.run({ products: 3, build: three.build });
    expect(w.db.points.size).toBe(2);
    w.rows = w.rows.map((r: any) => ({ ...r, availability: "out_of_stock" }));
    await expect(w.run({ products: 3, build: three.build })).rejects.toThrow("no product is in stock");
  });
  test("a catalog that cannot be trusted changes nothing", async () => {
    const w = world(), { build } = await w.run(), before = JSON.stringify([...w.db.points]);
    w.rows = [row(0, "99")];
    await expect(w.run({ products: 3, build })).rejects.toThrow("not replacing");
    w.rows = [row(0, "99"), row(1, "99", { link: "https://other.test/1" }), row(2)];
    await expect(w.run({ products: 3, build })).rejects.toThrow("another site");
    expect(JSON.stringify([...w.db.points])).toBe(before);
    const fresh = world(); fresh.tags.clear();
    await expect(fresh.run()).rejects.toThrow("no tags");
    expect(fresh.db.points.size).toBe(0);
  });
  test("a product whose photo cannot be read is left out, the others of its group are asked for under their own numbers", async () => {
    const w = world(), saved: any[] = [], sent: any[] = [], real = globalThis.fetch;
    w.tags.clear();
    globalThis.fetch = (async (_: string, init: any) => { sent.push(JSON.parse(init.body)); return new Response(JSON.stringify({ choices: [{ message: { content: "1|зірка\n2|кінь\n3|зайве" } }], usage: { cost: 0.001 } })); }) as any;
    // One product of three without tags stops a first index, and what was paid for is kept.
    try { await expect(w.run(null, store, { maxUsd: 1, readPhoto: async (u: string) => { if (u.endsWith("/0.jpg")) throw new Error("photo 404"); return "data:x"; }, saved })).rejects.toThrow("1 products have no tags"); } finally { globalThis.fetch = real; }
    expect(sent.map((x) => x.model)).toEqual(["deepseek/deepseek-v4.1-flash-1214"]);
    expect(sent[0].messages[1].content.filter((c: any) => c.type === "text").map((c: any) => c.text)).toEqual(["1|Форма Зірка", "2|Форма Кінь"]);
    expect(saved).toEqual([[tagKey({ t: row(1).title, i: row(1).image }), "зірка"], [tagKey({ t: row(2).title, i: row(2).image }), "кінь"]]);
  });
  test("one photo that cannot be read does not hold back a store of 20 products", async () => {
    const w = world(), good = tagKey({ t: "Форма 1", i: "https://shop.test/1.jpg" });
    w.rows = Array.from({ length: 20 }, (_, i) => row(0, "10", { product_id: String(i), title: `Форма ${i}`, link: `https://shop.test/${i}`, image: `https://shop.test/${i}.jpg` }));
    for (const r of w.rows) w.tags.set(tagKey({ t: r.title, i: r.image }), "Новий Рік");
    w.tags.delete(good);
    expect((await w.run()).products).toBe(20);
    for (const r of w.rows.slice(0, 3)) w.tags.delete(tagKey({ t: r.title, i: r.image }));
    await expect(w.run()).rejects.toThrow("3 products have no tags");
  });
  test("a photo refused with 429 is asked for again, one that is gone is not", async () => {
    const real = globalThis.fetch, answers = [429, 503, 200, 404]; let asked = 0;
    globalThis.fetch = (async () => new Response("x", { status: answers[asked++] })) as any;
    try {
      expect((await getPhoto("https://shop.test/1.jpg", [1, 1])).status).toBe(200);
      await expect(getPhoto("https://shop.test/2.jpg", [1, 1])).rejects.toThrow("photo 404");
      expect(asked).toBe(4);
    } finally { globalThis.fetch = real; }
  });
  test("the second model describes what the first one left out or failed on", async () => {
    const ask = async (first: () => Response) => {
      const w = world(), saved: any[] = [], models: string[] = [], real = globalThis.fetch;
      w.tags.clear();
      globalThis.fetch = (async (_: string, init: any) => { const { model } = JSON.parse(init.body); models.push(model); return model.startsWith("deepseek") ? first() : new Response(JSON.stringify({ choices: [{ message: { content: "1|a\n2|b\n3|c" } }] })); }) as any;
      try { await w.run(null, store, { maxUsd: 1, readPhoto: async () => "data:x", saved }); } finally { globalThis.fetch = real; }
      return { saved: saved.map((x) => x[1]), models: models.slice(0, 2) };
    };
    const models = ["deepseek/deepseek-v4.1-flash-1214", "openai/gpt-6-luna"];
    expect(await ask(() => new Response(JSON.stringify({ choices: [{ message: { content: "1|ялинка" } }] })))).toEqual({ saved: ["ялинка", "b", "c"], models });
    expect(await ask(() => new Response("{}", { status: 503 }))).toEqual({ saved: ["a", "b", "c"], models });
  });
  test("tags are read with one comma between them and none twice", () => {
    expect([...readTags("1|форма; кінь | грива, Кінь\nбез номера\n2| ,\n3|напис CHASE, напис CHASE, 5,5 см")]).toEqual([[1, "форма, кінь, грива"], [3, "напис CHASE, 5,5 см"]]);
  });
  test("the model gets a photo of at most 512 pixels, a small one as it is", async () => {
    const { default: sharp } = await import("sharp");
    const size = async (width: number, height: number) => { const m = await sharp(await smaller(await sharp({ create: { width, height, channels: 4, background: "#f00" } }).png().toBuffer())).metadata(); return [m.format, m.width, m.height]; };
    expect(await size(1800, 900)).toEqual(["jpeg", 512, 256]);
    expect(await size(300, 200)).toEqual(["jpeg", 300, 200]);
    await expect(smaller(Buffer.from("not a picture"))).rejects.toThrow();
  });
  test("builds only what changed; one store that fails does not stop the others and waits before the next try", async () => {
    const at = new Date("2026-12-24T10:00:00Z"), done: string[] = [], said: any = { built: [], checked: [], failed: [], stopped: [] }, failed = new Map();
    const mk = (key: string, index: any) => ({ ...store, key, index });
    const stores = [mk("broken01", {}), mk("fresh001", {}), mk("known001", { build: "x", load: "7", rules: "?" })];
    const inDb = new Set(["fresh001", "known001"]);
    const d: any = {
      ask: async () => ({ hits: [...inDb].map((value) => ({ value })) }),
      stores: { all: async () => stores, loadedAt: async () => new Map(stores.map((s) => [s.key, at])), built: async (k: string, x: any) => said.built.push([k, x.load]), checked: async (k: string) => said.checked.push(k), failed: async (k: string, why: string) => said.failed.push([k, why]), stop: async (k: string) => said.stopped.push(k) },
      data: { versions: async () => new Map([["broken01", "7"], ["fresh001", "7"], ["known001", "7"]]) },
      build: async (s: any) => { done.push(s.key); if (s.key === "broken01") throw new Error("feed https://secret.test/x is bad"); return { build: "b", products: 1, facts: {}, broken: s.key === "fresh001" ? "bad" : null }; },
    };
    await look(d, failed);
    expect(done).toEqual(["broken01", "fresh001", "known001"]);
    expect(said.failed).toEqual([["broken01", "feed <url> is bad"]]);
    expect(said.stopped).toEqual(["fresh001"]);
    const { rulesOf } = await import("../src/build.mjs");
    for (const s of stores.slice(1)) s.index = { build: "b", load: "7", rules: rulesOf(s) };
    await look(d, failed);
    expect(done.length).toBe(3);
    expect(said.checked).toEqual(["fresh001", "known001"]);
    // The search database lost a store: it is filled again.
    inDb.delete("known001");
    await look(d, failed);
    expect(done.at(-1)).toBe("known001");
  });
  test("products of a store that left are removed, the collection is made once", async () => {
    const db = fakeDb();
    await ensureCollection(db.ask); await ensureCollection(db.ask);
    expect(db.calls.filter((c) => c.startsWith("PUT")).length).toBe(7);
    for (const key of ["shop0001", "gone0001"]) { const { words: w, ...x } = pointOf({ key }, goods[0]); db.points.set(x.id, { ...x, vector: { w } }); }
    await clean({ ask: db.ask } as any, [store] as any);
    expect([...db.points.values()].map((p) => p.payload.s)).toEqual(["shop0001"]);
  });
  test("a row of the catalog: the sale price wins, a product without a price or a safe address is refused", () => {
    const r = readProducts([row(0, "210", { sale_price: "150" }), row(1, "0"), row(2, "10", { image: "http://shop.test/a.jpg" })]);
    expect(r.items).toMatchObject([{ id: "0", p: "150 UAH", o: "210 UAH", s: "in" }]);
    expect(r.refused).toEqual(["1", "2"]);
  });
  test("photos of the platform's size", () => {
    expect(photo("https://s.test/content/images/5/a.jpeg", "300x300l80mc0")).toBe("https://s.test/content/images/5/300x300l80mc0/a.jpeg");
    expect(photo("https://s.test/content/images/5/1_+4875ab.jpeg", "300x300l80mc0")).toBe("https://s.test/content/images/5/300x300l80mc0/1.jpeg");
    expect(photo("https://s.test/content/images/5/886x886l80mc0/a.jpeg", "300x300l80mc0")).toBe("https://s.test/content/images/5/300x300l80mc0/a.jpeg");
  });
  test("a catalog that leads to another site is noticed", () => {
    const at = (id: string, u: string) => ({ id, t: "Форма", u, i: "https://cdn.test/a.jpg", p: "10 UAH", c: "", s: true });
    const items = [at("1", "https://shop.test/a"), at("2", "https://www.shop.test/b"), at("3", "https://other.test/a"), at("4", "https://shop.test.other.test/a")];
    expect(elsewhere(items, "https://shop.test").map((x) => x.id)).toEqual(["3", "4"]);
  });
  test("vectors keep their direction as bytes", () => {
    const v = Array(DIM).fill(0); v[0] = 0.5; v[1] = -0.25;
    expect([...toBytes(v).slice(0, 3)]).toEqual([127, -63, 0]);
  });
});

describe("journal", () => {
  const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
  test("only known words and numbers of a browser are kept, and no text of a query or an address", () => {
    const [r] = readRows(JSON.stringify([{ e: "fail", step: "живий", why: "ялинка", ms: 1e12, rid: "ялинка", v: "a b", ago: -5, on: false, detail: 'no "ялинка" at https://shop.test/x' }]));
    expect(r).toMatchObject({ event: "fail", step: "", why: "unknown", ms: 3_600_000, rid: "", panel: "", ago: 0, online: 0 });
    expect(r.detail).toBe("no … at <url>");
    for (const bad of ["{}", "[]", '[{"e":"x"}]', JSON.stringify(Array(21).fill({ e: "open" }))]) expect(() => readRows(bad)).toThrow();
    expect(cleanText("bad `ялинка`\nend")).toBe("bad … end");
  });
  test("a browser is named by its kind and main version", () => {
    expect(deviceOf(IPHONE)).toEqual({ device: "phone ios", browser: "safari 18" });
    expect(deviceOf(`${IPHONE} Instagram 300.0`)).toEqual({ device: "phone ios", browser: "instagram app" });
    expect(deviceOf("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0")).toEqual({ device: "computer windows", browser: "edge 143" });
    expect(deviceOf("Googlebot/2.1")).toEqual({ device: "bot", browser: "" });
  });
  test("a browser's record says what the service did with the same request, and waits for a database that is down", async () => {
    let t = 10_000_000, down = true;
    const out: any[] = [], j = journal({ addLog: async (r: any[]) => { if (down && r.length) throw new Error("down"); out.push(...r); } } as any, () => {}, () => t);
    await j.flush();
    t += 60_000;
    j.came("aaaaaaaa"); j.went("aaaaaaaa", 42); j.came("bbbbbbbb");
    for (const rid of ["aaaaaaaa", "bbbbbbbb", "cccccccc"]) j.browser("s", false, readRows(JSON.stringify([{ e: "fail", rid, ago: 1000 }]))[0], IPHONE);
    j.browser("s", false, readRows(JSON.stringify([{ e: "fail", rid: "cccccccc", ago: 3_000_000 }]))[0], IPHONE);
    await j.flush();
    expect(out).toEqual([]);
    down = false;
    await j.flush(); await j.flush();
    expect(out.map((r) => [r.server, r.server_ms])).toEqual([["answered", 42], ["working", 0], ["not_seen", 0], ["unknown", 0]]);
    expect(out[0]).toMatchObject({ source: "browser", store: "s", device: "phone ios", at: new Date(t - 1000).toISOString() });
    expect(out[0]).not.toHaveProperty("ago");
  });
  test("only the service's own bad answers pause a store, and it comes back after three good tries", async () => {
    let t = 1_000_000, works = false;
    const said: string[] = [], g = guard(async () => { if (!works) throw new Error("down"); }, (s: string, e: string) => said.push(`${s} ${e}`), () => t);
    for (let i = 0; i < 9; i++) g.answered("one", "same visitor", "live", 500, 5);
    for (let i = 0; i < 5; i++) g.answered("slow", `v${i}`, "smart", 200, 4000);
    for (let i = 0; i < 40; i++) g.answered("few", `v${i}`, "live", i < 5 ? 500 : 200, 5);
    expect(said).toEqual(["few pause"]);
    for (let i = 0; i < 5; i++) g.answered("late", `v${i}`, "live", 200, 2000);
    expect(said).toEqual(["few pause", "late pause"]);
    await g.look();
    works = true; t += 10_000;
    await g.look(); await g.look();
    expect(g.paused("late")).toBe(true);
    await g.look();
    expect(g.paused("late")).toBe(false);
    expect(said.filter((x) => x.endsWith("resume")).length).toBe(2);
  });
  test("an alert is said once, again after a failed sending, and never without a chat", async () => {
    const sent: any[] = [];
    let ok = false;
    const a = alerts({ token: "T", chat: "1", place: "stage" }, () => {}, (async (_: string, o: any) => { sent.push(JSON.parse(o.body).text); return new Response("", { status: ok ? 200 : 500 }); }) as any, async () => {});
    expect(await a("k", "text")).toBe(false);
    expect(sent.length).toBe(3);
    ok = true;
    expect([await a("k", "text"), await a("k", "text")]).toEqual([true, false]);
    expect(sent.at(-1)).toBe("Smart search (stage)\ntext");
    expect(await alerts({} as any, () => {}, (() => { throw new Error("sent"); }) as any)("k", "x")).toBe(false);
  });
  test("a neighbour that is silent for two minutes is told once, and once more when it is back", async () => {
    let t = 0, works = false;
    const said: string[] = [], rows: any[] = [], look = watch({ search: async () => { if (!works) throw new Error("no"); } }, (async (k: string) => { said.push(k); }) as any, (r: any) => rows.push(r.event), () => t);
    await look(); t = 60_000; await look();
    expect(said).toEqual([]);
    t = 120_000; await look(); t = 150_000; await look();
    works = true; await look(); await look();
    expect(said).toEqual(["down search", "up search"]);
    expect(rows).toEqual(["down", "up"]);
  });
});

test("settings: only known fields with allowed values", () => {
  const good = {
    fields: [".s input"], openers: [], header: "header", width: 900, z: 101, currency: "грн", hits: ["1"], popular: { uk: ["кінь"] }, langs: { uk: { prefix: "" }, ru: { prefix: "/ru" } },
    theme: { ink: "#2c2c2c", mute: "#636363", line: "#ebebeb", accent: "#ff971d", soft: "#fff1de", button: "#ffb35c", radius: 4 },
    categories: [{ name: "Форми", url: "/formy/", title: { uk: "Форми" } }], empty: { text: { uk: "Напишіть нам" }, buttons: [{ text: { uk: "Telegram" }, url: "https://t.me/x" }] },
  };
  expect(checkConfig(good)).toBe(true);
  expect(() => checkConfig({ ...good, css: "*{}" })).toThrow("css");
  expect(() => checkConfig({ ...good, theme: { ...good.theme, ink: "red;}" } })).toThrow("ink");
  expect(() => checkConfig({ ...good, empty: { ...good.empty, buttons: [{ text: { uk: "x" }, url: "javascript:alert(1)" }] } })).toThrow("url");
  expect(() => checkConfig({ ...good, categories: [{ name: "x", url: "//evil.test", title: {} }] })).toThrow();
});

test("the loader is one closed expression with the store in it", () => {
  const s = loaderSource("https://s.test", "shop1");
  expect(s.endsWith('("https://s.test","shop1");')).toBe(true);
  expect(() => new Function(s)).not.toThrow();
});
