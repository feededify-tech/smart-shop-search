// The build process looks at its neighbour, the service, and at the search database: a service that does not run cannot say so itself.
const DOWN = 120_000;
/** `parts`: { name: () => Promise }, a part is down while its promise fails. `tell(key, text, every)`. */
export function watch(parts, tell, add, now = Date.now) {
  const since = new Map(), said = new Set();
  return () => Promise.all(Object.entries(parts).map(async ([name, ask]) => {
    try {
      await ask();
      if (said.delete(name)) { const s = Math.round((now() - since.get(name)) / 1000); add({ event: "up", step: name, ms: s * 1000 }); await tell(`up ${name}`, `Works again: ${name}. It did not answer for ${Math.max(1, Math.round(s / 60))} min.`, 0); }
      since.delete(name);
    } catch (e) {
      if (!since.has(name)) since.set(name, now());
      if (said.has(name) || now() - since.get(name) < DOWN) return;
      said.add(name);
      add({ event: "down", step: name, detail: String(e?.message ?? e).slice(0, 200) });
      await tell(`down ${name}`, `No answer for more than 2 minutes: ${name}. Buyers see the store's own search.`, 0);
    }
  }));
}
