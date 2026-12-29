// The build of the indexes: every minute it looks whether it is time to load the feed of a connected store, whether that brought a new version or its settings
// changed, and brings the index up to it. A store that fails keeps its index; when its prices were not confirmed for a day, the service stops
// showing it.
import { freemem, totalmem } from "node:os";
import { pathToFileURL } from "node:url";
import { alerts, siteOf } from "./alert.mjs";
import { buildIndex, embedder, rulesOf } from "./build.mjs";
import { database } from "./db.mjs";
import { settings } from "./env.mjs";
import { readFeed } from "./feed.mjs";
import { STALE } from "./handler.mjs";
import { journal } from "./journal.mjs";
import { ensureCollection, qdrant } from "./qdrant.mjs";
import { watch } from "./watch.mjs";

// A first index pays for the tags of the whole store, a later one for new products only.
const FIRST_USD = 5, NEW_USD = 0.2, AGAIN = 600_000;

/** Loads the feeds whose time has come. A feed that cannot be read leaves the last one in place and is tried again in ten minutes. */
export async function refresh(d, now = Date.now) {
  for (const store of await d.stores.all()) {
    const { triedAt, loadedAt } = store.feedState, last = Math.max(triedAt, loadedAt), every = triedAt > loadedAt ? AGAIN : store.everyMinutes * 60_000;
    if (now() - last < every) continue;
    try {
      const rows = await d.readFeed(store.feed);
      if (!rows.length) throw new Error("the feed has no products");
      const fresh = await d.data.saveFeed(store.key, rows, now());
      if (fresh) console.log(`${store.key} feed: ${rows.length} products, changed`);
    } catch (e) {
      // The address of a feed can be the store's secret.
      const why = `feed: ${String(e?.message ?? e).replace(/https?:\S+/g, "<url>").slice(0, 300)}`;
      console.error(`${store.key} ${why}`);
      await d.data.feedFailed(store.key, why, now());
    }
  }
}

/** One look at all stores. `d`: stores, data, ask, embed, openRouterKey, build; `failed` remembers when a store last failed. */
export async function look(d, failed) {
  // A search database that lost its data is filled again from our own.
  const { hits } = await d.ask("/facet", "POST", { key: "s", limit: 100_000 }, 60_000), filled = new Set(hits.map((x) => x.value));
  const all = await d.stores.all(), loads = await d.data.versions(), loaded = await d.stores.loadedAt();
  for (const store of all) {
    const load = loads.get(store.key), rules = rulesOf(store), { index } = store, at = loaded.get(store.key) ?? null, log = (line) => console.log(`${store.key} ${line}`);
    if (!load || Date.now() - (failed.get(store.key) ?? 0) < AGAIN) continue;
    try {
      if (index.build && filled.has(store.key) && index.load === load && index.rules === rules) {
        if (at && at.toISOString() !== index.checkedAt) await d.stores.checked(store.key, at);
        continue;
      }
      const x = await d.build(store, load, index.build ? index : null, { ...d, maxUsd: index.build ? NEW_USD : FIRST_USD, log });
      await d.stores.built(store.key, { ...x, load, rules, checkedAt: at });
      if (x.broken) { await d.stores.stop(store.key, x.broken); console.error(`store ${store.key} stopped: ${x.broken}`); d.stopped?.(store, x.broken); }
      failed.delete(store.key);
    } catch (e) {
      failed.set(store.key, Date.now());
      // An address in an error can be the store's secret.
      const why = String(e?.message ?? e).replace(/https?:\S+/g, "<url>").slice(0, 300);
      console.error(`build of ${store.key} failed: ${why}`);
      await d.stores.failed(store.key, why).catch(() => {});
    }
  }
  return all;
}

/** Products of stores that are no longer connected. */
export async function clean(d, all) {
  const { hits } = await d.ask("/facet", "POST", { key: "s", limit: 100_000 }, 60_000), known = new Set(all.map((s) => s.key));
  for (const { value } of hits) if (!known.has(value)) {
    await d.ask("/points/delete?wait=true", "POST", { filter: { must: [{ key: "s", match: { value } }] } }, 60_000);
    console.log(`${value} is no longer connected, its products are removed`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const s = settings(), db = database(s.dataFile);
  const d = { stores: db, data: db, readFeed, ask: qdrant(s.qdrant.url, s.qdrant.key), embed: embedder(s.openRouterKey), openRouterKey: s.openRouterKey, build: buildIndex };
  const failed = new Map(), log = journal(d.data), alert = alerts(s.telegram), add = (row) => log.add({ source: "service", ...row });
  d.stopped = (store, why) => { add({ event: "stop", store: store.key, detail: why }); void alert(`stop ${store.key}`, `${siteOf(store)}: smart search is stopped, the new index did not pass its check. Only a person can switch it on again.`, 0); };
  // Apart from the loop below, because a build can take an hour.
  const watching = watch({ "search service": async () => { const r = await fetch(process.env.SEARCH_HEALTH_URL, { signal: AbortSignal.timeout(5000) }); if (!r.ok) throw new Error(`health ${r.status}`); }, "search database": () => d.ask("", "GET", undefined, 5000) }, alert, add);
  setInterval(() => watching().then(() => log.flush()), 30_000);
  let daily = 0;
  console.log(`search build is running; the server has ${Math.round(freemem() / 1e6)} of ${Math.round(totalmem() / 1e6)} MB free`);
  for (;;) {
    try {
      await ensureCollection(d.ask);
      await refresh(d);
      const all = await look(d, failed);
      for (const x of all) if (x.state === "live" && !x.stop && x.index.build && Date.now() - Date.parse(x.index.checkedAt ?? 0) > STALE)
        void alert(`stale ${x.key}`, `${siteOf(x)}: prices were not confirmed for more than 36 hours, so buyers see the store's own search. Look at the feed.`, 86_400_000);
      if (Date.now() > daily) {
        await clean(d, all);
        await d.data.forget();
        daily = Date.now() + 86_400_000;
      }
    } catch (e) { console.error(`look failed: ${String(e?.message ?? e).slice(0, 300)}`); }
    await new Promise((r) => setTimeout(r, 60_000));
  }
}
