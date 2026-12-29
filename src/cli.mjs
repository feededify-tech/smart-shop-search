// The commands of a person: connect a store, publish its panel, switch the search on and off. See docs/own-server.md.
import { readFileSync } from "node:fs";
import { checkConfig } from "./config.mjs";
import { database } from "./db.mjs";
import { dataFile, LOCAL, publicUrl, signingKey } from "./env.mjs";
import { sign } from "./token.mjs";

const USAGE = `usage: node src/cli.mjs <command>
  connect <store.json>             writes a store down, or its new settings; the index is then built by itself
  publish <key> <config.json>      checks the settings of the panel and opens them to the test link
  link    <key> [test|report]      prints a link that works for 24 hours
  live    <key>                    shows the tested panel to every buyer
  off     <key>                    gives the store its own search back
  limit   <key> <number>           the most paid searches a day
  report  <key> [days] [--log]     the index, how often the panel opened and failed, the paid searches
  list                             every store
  remove  <key>                    forgets a store`;

/** The settings of a store as a person writes them, checked. */
export function checkStore(x) {
  const known = ["key", "origin", "feed", "about", "everyMinutes", "synonyms", "phrases", "imageSize"], extra = Object.keys(x).find((k) => !known.includes(k));
  if (extra) throw new Error(`store: unknown field ${extra}`);
  if (!/^[\w-]{8,64}$/.test(x.key ?? "")) throw new Error("store: key is 8 to 64 letters, digits, _ or -");
  const web = (v) => { try { const u = new URL(v); return u.protocol === "https:" || (LOCAL && u.protocol === "http:") ? u : null; } catch { return null; } };
  if (web(x.origin)?.origin !== x.origin) throw new Error("store: origin is an address like https://shop.com, without a path");
  if (!web(x.feed)) throw new Error("store: feed is an https address");
  if (typeof x.about !== "string" || !x.about || x.about.length > 300) throw new Error("store: about says what the store sells, up to 300 characters");
  const everyMinutes = x.everyMinutes ?? 60;
  if (!Number.isInteger(everyMinutes) || everyMinutes < 5 || everyMinutes > 1440) throw new Error("store: everyMinutes is 5 to 1440");
  const words = (v = [], size) => { if (!Array.isArray(v) || !v.every((g) => Array.isArray(g) && (!size || g.length === size) && g.every((w) => typeof w === "string" && w))) throw new Error("store: synonyms and phrases are lists of lists of words"); return v; };
  return { key: x.key, feed: x.feed, everyMinutes, origins: [x.origin], about: x.about, synonyms: words(x.synonyms), phrases: words(x.phrases, 2), imageSize: x.imageSize };
}

async function main([command, key, value]) {
  const db = database(dataFile()), json = (f) => JSON.parse(readFileSync(f, "utf8")), said = (ok) => { if (!ok) throw new Error("nothing changed: is the store connected and its panel published?"); };
  const the = async () => (await db.store(key ?? "")) ?? (() => { throw new Error("no such store"); })();
  const link = async (scope, store) => { const t = await sign(signingKey(), store.key, scope, Math.floor(Date.now() / 1000) + 86_400); return scope === "test" ? `${store.origins[0]}/?search_test=${t}` : `${publicUrl()}/report/${store.key}?t=${t}`; };
  const commands = {
    async connect() {
      const store = checkStore(json(key));
      await db.connect(store);
      console.log(`connected ${store.key}. Put this line into every page of the store:\n<script async src="${publicUrl()}/s/${store.key}.js"></script>`);
    },
    async publish() {
      const store = await the(), config = json(value), code = readFileSync(new URL("../store/panel.mjs", import.meta.url), "utf8").replaceAll("\r\n", "\n");
      checkConfig(config);
      await db.publish(key, code, config);
      console.log(`published. Only this link shows it, for 24 hours:\n${await link("test", store)}`);
    },
    async link() { console.log(await link(value === "report" ? "report" : "test", await the())); },
    async live() { if (!(await the()).index.build) throw new Error("the index is not built yet"); said(await db.goLive(key)); console.log("live"); },
    async off() { said(await db.goOff(key)); console.log("off"); },
    async limit() { const n = Number(value); if (!Number.isInteger(n) || n < 0) throw new Error("the limit is a whole number"); said(await db.setLimit(key, n)); console.log(`up to ${n} paid searches a day`); },
    async report() {
      const store = await the(), days = Number(value) || 7;
      console.log(JSON.stringify({ state: store.state, stop: store.stop, index: { ...store.index, rules: undefined }, ...await db.report(key, days), ...(process.argv.includes("--log") ? { log: await db.readLog(key, days) } : {}) }, null, 1));
    },
    async list() { for (const s of await db.all()) console.log([s.key, s.origins[0], s.stop ? `stopped: ${s.stop.why}` : s.state, `${s.index.products} products`, s.index.error ?? ""].join("  ")); },
    async remove() { said(await db.remove(key)); console.log("removed; its products leave the search database within a day"); },
  };
  try {
    if (!Object.hasOwn(commands, command ?? "")) { console.error(USAGE); return 2; }
    await commands[command]();
    return 0;
  } catch (e) { console.error(e.message); return 1; } finally { await db.close(); }
}
if (import.meta.main ?? process.argv[1]?.endsWith("cli.mjs")) process.exitCode = await main(process.argv.slice(2));
