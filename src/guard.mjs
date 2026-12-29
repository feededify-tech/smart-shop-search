// Whether the service itself works for a store. Failures in browsers alone do not switch a store off, because a poor connection looks the same there
// (five visitors with a bad connection must not stop a healthy store). A store is paused when our own answers fail or come late, and
// comes back by itself after three good tries in a row.
const WINDOW = 300_000, REQUESTS = 5, PEOPLE = 3, SHARE = 0.2, GOOD = 3;
/** An answer that comes later than this is too late for hints. A smart answer may take longer. */
const LATE = 1500;

/** `probe(store)` throws or takes long when the service does not work; `say(store, event, why)` hears of a pause and of its end. */
export function guard(probe, say, now = Date.now) {
  const lately = new Map(), paused = new Map();
  return {
    paused: (store) => paused.has(store),
    answered(store, who, route, status, ms) {
      const list = (lately.get(store) ?? []).filter((x) => now() - x.at < WINDOW);
      list.push({ at: now(), who, bad: status >= 500 || (route !== "smart" && ms > LATE) });
      lately.set(store, list);
      const bad = list.filter((x) => x.bad);
      if (paused.has(store) || bad.length < REQUESTS || bad.length < list.length * SHARE || new Set(bad.map((x) => x.who)).size < PEOPLE) return;
      paused.set(store, { at: now(), good: 0 });
      say(store, "pause", `${bad.length} of ${list.length} answers failed or were late within 5 minutes`);
    },
    /** Called every few seconds. */
    async look() {
      await Promise.all([...paused].map(async ([store, x]) => {
        const t = now();
        try { await probe(store); x.good = now() - t > LATE ? 0 : x.good + 1; } catch { x.good = 0; }
        if (x.good < GOOD) return;
        paused.delete(store);
        lately.delete(store);
        say(store, "resume", `after ${Math.round((now() - x.at) / 1000)} s`);
      }));
    },
  };
}
