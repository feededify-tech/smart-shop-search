// The search service: answers the panel. The build of the indexes is a process of its own (builder.mjs), so a large catalog never slows an answer.
import { createServer } from "node:http";
import { alerts, siteOf } from "./alert.mjs";
import { database } from "./db.mjs";
import { settings } from "./env.mjs";
import { guard } from "./guard.mjs";
import { handle, probe } from "./handler.mjs";
import { clean, journal, SLOW } from "./journal.mjs";
import { cache, limiter } from "./memory.mjs";
import { meters } from "./meter.mjs";
import { qdrant } from "./qdrant.mjs";

const s = settings(), db = database(s.dataFile), counted = meters(db), log = journal(db), alert = alerts(s.telegram);
const env = {
  known: new Map(), stores: db, meters: counted, publicUrl: s.publicUrl, ask: qdrant(s.qdrant.url, s.qdrant.key), cache: cache(), limit: limiter({ live: 300, smart: 40 }),
  OPENROUTER_API_KEY: s.openRouterKey, SIGNING_KEY: s.signingKey, VECTORS_URL: s.vectorsUrl, journal: log,
  failures: (install, x) => void alert(`failures ${install.key}`, `${siteOf(install)}: the panel failed for ${x.failed} of ${x.used} buyers within an hour. Smart search stays on; these buyers got the store's own search.`),
};
env.guard = guard((key) => probe(env, key), (key, event, why) => {
  const site = siteOf(env.known.get(key)?.install ?? { key });
  console.error(`store ${key} ${event}: ${why}`);
  log.add({ source: "service", event, store: key, detail: why });
  void alert(`${event} ${key}`, event === "pause" ? `${site}: smart search is paused, the service answers with errors or too late. Buyers see the store's own search. It comes back by itself when the service works.` : `${site}: the service works again, smart search is back on.`, 1_800_000);
});

/** What the journal and the guard learn from one answer. */
function noted(note, visitor, status, ms, error) {
  const { route, store, test, rid, parts, warn, known } = note;
  if (!route) return;
  log.went(rid, ms);
  if (known && !test && (status < 400 || status >= 500)) env.guard.answered(store, visitor, route, status, ms);
  if (known && route !== "state" && status < 400) counted.answered(store, route, test);
  const event = status >= 500 ? "error" : status === 429 ? "refused" : ms > SLOW ? "slow" : warn ? "warn" : null;
  if (event) log.add({ source: "service", event, store: known ? store : "", test: test ? 1 : 0, step: route, why: warn ?? "", status, ms, rid, parts: JSON.stringify(parts ?? {}), detail: error ? clean(error.message ?? error) : "" });
}
/** The body of a report from a browser; anything longer is cut and then refused as not readable. */
async function bodyOf(req) {
  let text = "";
  for await (const part of req.setEncoding("utf8")) { text += part; if (text.length > 16_000) break; }
  return text;
}
const server = createServer(async (req, res) => {
  // The reverse proxy in front writes the address it saw last; anything before it is the caller's own word.
  const visitor = String(req.headers["x-forwarded-for"] ?? req.socket.remoteAddress).split(",").at(-1).trim(), note = {}, came = Date.now();
  let out, error;
  try {
    const headers = new Headers();
    for (const h of ["origin", "user-agent"]) if (req.headers[h]) headers.set(h, req.headers[h]);
    const body = req.method === "POST" ? await bodyOf(req) : undefined;
    out = await handle(new Request(new URL(req.url, s.publicUrl), { method: req.method, headers, body }), env, visitor, note);
  } catch (e) {
    error = e;
    // The store script treats any error as "use the store's own search", so the body says nothing more.
    console.error(e?.stack ?? String(e));
    out = new Response('{"error":"internal"}', { status: 500, headers: { "content-type": "application/json", "access-control-allow-origin": "*" } });
  }
  noted(note, visitor, out.status, Date.now() - came, error);
  req.resume();
  res.writeHead(out.status, Object.fromEntries(out.headers));
  res.end(Buffer.from(await out.arrayBuffer()));
});
server.keepAliveTimeout = 65_000;
// The stores' words are read before the first visitor comes, so that nobody waits for them after a release.
await Promise.race([
  db.all().then((all) => Promise.allSettled(all.filter((x) => x.state === "live" && x.index.build).map((x) => probe(env, x.key)))).catch((e) => console.error(`stores not read at the start: ${clean(e.message)}`)),
  new Promise((r) => setTimeout(r, 8000)),
]);
server.listen(Number(process.env.PORT ?? 8080), () => console.log("search service is listening"));
const timer = setInterval(() => { counted.flush(); log.flush(); env.guard.look(); }, 10_000);
process.on("SIGTERM", () => {
  clearInterval(timer);
  server.close(async () => { await Promise.all([counted.flush(), log.flush()]); await db.close(); process.exit(0); });
  setTimeout(() => process.exit(1), 8000).unref();
});
