// How many paid searches were made today, how often the panel opened or failed. Counted in memory and written to
// the database every few seconds. Stores no query, address, cookie or visitor id; to tell one broken browser from many, addresses of the last hour are kept in
// memory only. One process answers for a store, so the counts are whole.
const HOUR = 3_600_000;
// A person is told when the panel failed for this many visitors within an hour, and for this share of those who used it. Nothing is stopped for it: a poor
// connection looks the same in a browser, and whether the service works is judged by guard.mjs.
const VISITORS = 5, SHARE = 0.1;
const today = () => new Date().toISOString().slice(0, 10);

export function meters(data, log = console.error) {
  const known = new Map(), hits = new Map();
  const count = (store, event, test) => { const k = JSON.stringify([store, today(), event, test ? 1 : 0]); hits.set(k, (hits.get(k) ?? 0) + 1); };
  const of = (store) => known.get(store) ?? known.set(store, { open: new Map(), fail: new Map(), day: "", used: 0 }).get(store);
  return {
    /** One request the service answered, for the share of what failed. */
    answered: (store, route, test) => count(store, `ask_${route}`, test),
    /** Counts what happened in a browser. When it failed for too many visitors: how many of how many, otherwise null. `old`: it happened earlier and was sent late. */
    hit(store, event, test, visitor, old = false) {
      count(store, event, test);
      if (old) return null;
      const lately = of(store);
      if (test || (event !== "open" && event !== "fail")) return null;
      const now = Date.now(), { open, fail } = lately;
      lately[event].set(visitor, now);
      for (const m of [open, fail]) for (const [k, t] of m) if (now - t > HOUR) m.delete(k);
      const used = new Set([...open.keys(), ...fail.keys()]).size;
      return event === "fail" && fail.size >= VISITORS && fail.size >= used * SHARE ? { failed: fail.size, used } : null;
    },
    /** Counts one paid search; false when today's limit is reached. After a restart the day goes on from what was written. */
    async take(store, limit) {
      const m = of(store), day = today();
      if (m.day !== day) {
        m.day = day; m.used = 0;
        m.ready = data.spentToday(store).then((n) => { m.used += n; }, (e) => log(`spent of ${store} not read: ${e.message}`));
      }
      await m.ready;
      if (m.used >= limit) return false;
      m.used++;
      count(store, "smart", false);
      return true;
    },
    report: (store, days) => data.report(store, days),
    log: (store, days) => data.readLog(store, days),
    /** Writes what was counted. When the database does not answer, it is kept for the next time. */
    async flush() {
      const seen = [...hits];
      hits.clear();
      try { await data.addHits(seen.map(([k, n]) => { const [store, day, event, test] = JSON.parse(k); return { store, day, event, test, n }; })); } catch (e) {
        for (const [k, n] of seen) hits.set(k, (hits.get(k) ?? 0) + n);
        log(`hits not written: ${e.message}`);
      }
    },
  };
}
