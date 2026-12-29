// Everything the search keeps: one SQLite file, used by both processes and by the commands (cli.mjs). Tags, names and vectors were paid for once and
// outlive a feed, so this file is the one thing to copy; the index in Qdrant is made from it again.
import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

const SCHEMA = `
create table if not exists stores (
  key text primary key, feed text not null, every_minutes integer not null, origins text not null, about text not null,
  synonyms text not null, phrases text not null, image_size text,
  state text not null default 'off' check (state in ('off', 'live')), day_limit integer not null default 3000 check (day_limit >= 0),
  test_script text, test_config text, live_script text, live_config text, stopped_at integer, stopped_why text, created_at integer not null
);
-- Settings and scripts of the panel never change under one id, so the service keeps them in memory.
create table if not exists configs (store_key text not null references stores (key) on delete cascade, id text not null, body text not null, primary key (store_key, id));
create table if not exists scripts (id text primary key, body text not null);
-- The last feed of a store. load_id changes only when the feed says something new; loaded_at is when it last confirmed its prices.
create table if not exists feeds (
  store_key text primary key references stores (key) on delete cascade, load_id integer not null default 0, hash text, rows text,
  loaded_at integer not null default 0, tried_at integer not null default 0, error text
);
create table if not exists indexes (
  store_key text primary key references stores (key) on delete cascade, build text, load_id text, rules text, facts text,
  products integer not null default 0, built_at integer, checked_at integer, error text
);
create table if not exists tags (hash text primary key, tags text not null, model text not null) without rowid;
create table if not exists vectors (model text not null, hash text not null, v blob not null, primary key (model, hash));
-- What buyers call a word of the tags. An empty list means the model was asked and knew no other name.
create table if not exists lexicon (store_key text not null, word text not null, names text not null, primary key (store_key, word)) without rowid;
create table if not exists hits (store text not null, day text not null, event text not null, test integer not null, n integer not null, primary key (store, day, event, test)) without rowid;
create table if not exists log (at text not null, store text not null, row text not null);
create index if not exists log_at on log (at);
`;
const KEEP_DAYS = 90, DAY = 86_400_000;
const sha = (s) => createHash("sha256").update(s).digest("hex").slice(0, 16), iso = (ms) => (ms ? new Date(ms).toISOString() : undefined), day = (ms) => new Date(ms).toISOString().slice(0, 10);

const install = (r) => ({
  key: r.key, feed: r.feed, everyMinutes: r.every_minutes, origins: JSON.parse(r.origins), about: r.about, synonyms: JSON.parse(r.synonyms), phrases: JSON.parse(r.phrases), imageSize: r.image_size ?? undefined,
  state: r.state, dayLimit: r.day_limit, test: { script: r.test_script, config: r.test_config }, live: { script: r.live_script, config: r.live_config },
  stop: r.stopped_at && { at: iso(r.stopped_at), why: r.stopped_why },
  feedState: { loadedAt: r.loaded_at ?? 0, triedAt: r.tried_at ?? 0, error: r.feed_error },
  index: { build: r.build, load: r.index_load, rules: r.rules, products: r.products ?? 0, builtAt: iso(r.built_at), checkedAt: iso(r.checked_at), error: r.error ?? r.feed_error },
});
const STORE = `select s.*, f.loaded_at, f.tried_at, f.error feed_error, x.build, x.load_id index_load, x.rules, x.products, x.built_at, x.checked_at, x.error
  from stores s left join feeds f on f.store_key = s.key left join indexes x on x.store_key = s.key`;

/** The functions are async because their callers wait for them; SQLite itself answers at once. */
export function database(file) {
  if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file, { timeout: 10_000 });
  db.exec("pragma journal_mode = wal; pragma synchronous = normal; pragma foreign_keys = on;");
  db.exec(SCHEMA);
  const kept = new Map(), sql = (text) => kept.get(text) ?? kept.set(text, db.prepare(text)).get(text);
  const all = (text, ...p) => sql(text).all(...p), one = (text, ...p) => sql(text).get(...p), run = (text, ...p) => sql(text).run(...p);
  /** All the rows or none of them. */
  const together = (f) => { db.exec("begin immediate"); try { const x = f(); db.exec("commit"); return x; } catch (e) { db.exec("rollback"); throw e; } };
  const among = "hash in (select value from json_each(?))";
  const vectorsOf = (keys, model) => all(`select hash, v from vectors where model = ? and ${among}`, model, JSON.stringify(keys)).map((r) => [r.hash, new Int8Array(r.v.buffer, r.v.byteOffset, r.v.byteLength)]);

  return {
    // ---- stores
    store: async (key) => { const r = one(`${STORE} where s.key = ?`, key); return r ? install(r) : null; },
    all: async () => all(`${STORE} order by s.created_at, s.key`).map(install),
    /** Writes a store down, or its new settings. The key belongs to one address for good: another one would show a store's products on a site that is not its own. */
    connect: async (x) => together(() => {
      const known = one("select origins from stores where key = ?", x.key);
      if (known && !x.origins.some((o) => JSON.parse(known.origins).includes(o))) throw new Error("this key belongs to a store with another address");
      run(`insert into stores (key, feed, every_minutes, origins, about, synonyms, phrases, image_size, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?)
        on conflict (key) do update set feed = excluded.feed, every_minutes = excluded.every_minutes, origins = excluded.origins, about = excluded.about, synonyms = excluded.synonyms, phrases = excluded.phrases, image_size = excluded.image_size`,
      x.key, x.feed, x.everyMinutes, JSON.stringify(x.origins), x.about, JSON.stringify(x.synonyms), JSON.stringify(x.phrases), x.imageSize ?? null, Date.now());
      // The feed is read again at the next look.
      run("update feeds set loaded_at = 0, tried_at = 0 where store_key = ?", x.key);
    }),
    remove: async (key) => run("delete from stores where key = ?", key).changes > 0,
    /** Uploads the panel and its settings, and makes them the pair the test link opens. */
    publish: async (key, code, config) => together(() => {
      const body = JSON.stringify(config), pair = { script: sha(code), config: sha(body) };
      run("insert into scripts (id, body) values (?, ?) on conflict do nothing", pair.script, code);
      run("insert into configs (store_key, id, body) values (?, ?, ?) on conflict do nothing", key, pair.config, body);
      run("update stores set test_script = ?, test_config = ? where key = ?", pair.script, pair.config, key);
      return pair;
    }),
    /** Shows the tested pair to every buyer. It is also a person's answer to an automatic stop. */
    goLive: async (key) => run("update stores set live_script = test_script, live_config = test_config, state = 'live', stopped_at = null, stopped_why = null where key = ? and test_script is not null", key).changes > 0,
    goOff: async (key) => run("update stores set state = 'off' where key = ?", key).changes > 0,
    setLimit: async (key, n) => run("update stores set day_limit = ? where key = ?", n, key).changes > 0,
    stop: async (key, why) => { run("update stores set stopped_at = ?, stopped_why = ? where key = ? and stopped_at is null", Date.now(), why, key); },
    config: async (key, id) => { const r = one("select body from configs where store_key = ? and id = ?", key, id); return r ? JSON.parse(r.body) : null; },
    script: async (id) => one("select body from scripts where id = ?", id)?.body ?? null,

    // ---- feeds and indexes
    /** Keeps a feed that was read; true when it differs from the last one. */
    saveFeed: async (key, rows, at) => together(() => {
      const text = JSON.stringify(rows), hash = sha(text), last = one("select load_id, hash from feeds where store_key = ?", key), fresh = last?.hash !== hash;
      if (fresh) run("insert into feeds (store_key, load_id, hash, rows) values (?, 1, ?, ?) on conflict (store_key) do update set load_id = load_id + 1, hash = excluded.hash, rows = excluded.rows", key, hash, text);
      run("update feeds set loaded_at = ?, tried_at = ?, error = null where store_key = ?", at, at, key);
      return fresh;
    }),
    feedFailed: async (key, error, at) => { run("insert into feeds (store_key, tried_at, error) values (?, ?, ?) on conflict (store_key) do update set tried_at = excluded.tried_at, error = excluded.error", key, at, error); },
    versions: async () => new Map(all("select store_key, load_id from feeds where load_id > 0").map((r) => [r.store_key, String(r.load_id)])),
    loadedAt: async () => new Map(all("select store_key, loaded_at from feeds where loaded_at > 0").map((r) => [r.store_key, new Date(r.loaded_at)])),
    products: async (key) => JSON.parse(one("select rows from feeds where store_key = ?", key)?.rows ?? "[]"),
    facts: async (key) => { const r = one("select build, facts from indexes where store_key = ? and build is not null", key); return r ? { build: r.build, facts: JSON.parse(r.facts) } : null; },
    built: async (key, x) => { run(`insert into indexes (store_key, build, load_id, rules, facts, products, built_at, checked_at) values (?, ?, ?, ?, ?, ?, ?, ?)
      on conflict (store_key) do update set build = excluded.build, load_id = excluded.load_id, rules = excluded.rules, facts = excluded.facts, products = excluded.products, built_at = excluded.built_at,
        checked_at = excluded.checked_at, error = null`, key, x.build, x.load, x.rules, JSON.stringify(x.facts), x.products, Date.now(), x.checkedAt ? Number(x.checkedAt) : null); },
    failed: async (key, error) => { run("insert into indexes (store_key, error) values (?, ?) on conflict (store_key) do update set error = excluded.error", key, error); },
    checked: async (key, at) => { run("update indexes set checked_at = ?, error = null where store_key = ?", Number(at), key); },

    // ---- what was paid for
    tags: async (keys) => new Map(all(`select hash, tags from tags where ${among}`, JSON.stringify(keys)).map((r) => [r.hash, r.tags])),
    saveTags: async (rows, model) => together(() => { for (const [hash, tags] of rows) run("insert or replace into tags (hash, tags, model) values (?, ?, ?)", hash, tags, model); }),
    lexicon: async (key) => new Map(all("select word, names from lexicon where store_key = ?", key).map((r) => [r.word, JSON.parse(r.names)])),
    saveLexicon: async (key, rows) => together(() => { for (const [word, names] of rows) run("insert or replace into lexicon (store_key, word, names) values (?, ?, ?)", key, word, JSON.stringify(names)); }),
    knownVectors: async (keys, model) => new Set(all(`select hash from vectors where model = ? and ${among}`, model, JSON.stringify(keys)).map((r) => r.hash)),
    saveVectors: async (rows, model) => together(() => { for (const [hash, v] of rows) run("insert or replace into vectors (model, hash, v) values (?, ?, ?)", model, hash, new Uint8Array(v.buffer, v.byteOffset, v.byteLength)); }),
    vectors: async (keys, model) => new Map(vectorsOf(keys, model).map(([k, v]) => [k, Array.from(v)])),
    /** The mean direction of the vectors, each taken with the length 1. */
    middle: async (keys, model) => {
      const list = vectorsOf(keys, model), sum = new Array(list[0]?.[1].length ?? 0).fill(0);
      for (const [, v] of list) { const size = Math.hypot(...v) || 1; v.forEach((x, i) => { sum[i] += x / size; }); }
      return sum.map((x) => x / list.length);
    },

    // ---- counters and the journal
    addHits: async (rows) => together(() => { for (const x of rows) run("insert into hits (store, day, event, test, n) values (?, ?, ?, ?, ?) on conflict do update set n = n + excluded.n", x.store, x.day, x.event, x.test, x.n); }),
    spentToday: async (key) => one("select sum(n) n from hits where store = ? and day = ? and event = 'smart'", key, day(Date.now())).n ?? 0,
    report: async (key, days) => {
      const from = day(Date.now() - days * DAY);
      return {
        hits: all("select day, event, test, n from hits where store = ? and day >= ? and event != 'smart' order by day, event", key, from),
        spent: all("select day, sum(n) n from hits where store = ? and day >= ? and event = 'smart' group by day order by day", key, from),
      };
    },
    addLog: async (rows) => together(() => { for (const x of rows) run("insert into log (at, store, row) values (?, ?, ?)", x.at, x.store ?? "", JSON.stringify(x)); }),
    /** The newest rows of a store and of what concerns all stores. */
    readLog: async (key, days) => all("select row from log where store in (?, '') and at >= ? order by at desc limit 200", key, new Date(Date.now() - days * DAY).toISOString()).map((r) => JSON.parse(r.row)),
    forget: async () => { run("delete from log where at < ?", new Date(Date.now() - KEEP_DAYS * DAY).toISOString()); run("delete from hits where day < ?", day(Date.now() - KEEP_DAYS * DAY)); },
    close: async () => db.close(),
  };
}
