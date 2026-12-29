// `npm run demo`: a small shop with a plain search of its own, and the smart search connected to it. Needs Qdrant on this computer (docs/own-server.md).
// With OPENROUTER_API_KEY in the environment or in .env the real models are asked (12 products, a fraction of a cent), otherwise a stand-in answers.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { model } from "./model.mjs";

const root = join(import.meta.dirname, "../.."), dir = join(root, "data/demo"), SHOP = 8090, SEARCH = 8091, site = `http://localhost:${SHOP}`, KEY = "demo-shop";
if (existsSync(join(root, ".env"))) process.loadEnvFile(join(root, ".env"));
const GOODS = [["Форма для пряників Ялинка (10 см)", 65, "#2e7d4f"], ["Форма для пряників Зайчик (8 см)", 55, "#b08968"], ["Форма для пряників Сніжинка (7 см)", 60, "#5b9bd5"], ["Форма для пряників Кінь (9 см)", 70, "#8d5524"],
  ["Трафарет Троянда", 45, "#d64550"], ["Трафарет Ялинкова гілка", 48, "#40916c"], ["Топер З днем народження", 90, "#e0a100"], ["Топер Метелик", 85, "#9b5de5"],
  ["Насадка для крему Зірка", 40, "#8d99ae"], ["Насадка для крему Листок", 42, "#74a57f"], ["Коробка для пряників із вікном", 25, "#c9ada7"], ["Стрічка атласна червона", 30, "#c1121f"]]
  .map(([title, price, color], i) => ({ id: String(i + 1), title, price, color, type: title.split(" ")[0] }));

const esc = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const feed = () => `<?xml version="1.0"?><rss version="2.0" xmlns:g="http://base.google.com/ns/1.0"><channel>${GOODS.map((p) => `<item><g:id>${p.id}</g:id><title>${esc(p.title)}</title><link>${site}/p/${p.id}</link>
<g:image_link>${site}/img/${p.id}.svg</g:image_link><g:price>${p.price}.00 UAH</g:price><g:availability>${p.id === "7" ? "out of stock" : "in stock"}</g:availability><g:product_type>${p.type}</g:product_type></item>`).join("")}</channel></rss>`;
const image = (p) => `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="400" height="400" fill="#f6f3ee"/><circle cx="200" cy="170" r="110" fill="${p.color}"/><text x="200" y="350" font-family="sans-serif" font-size="30" text-anchor="middle" fill="#333">${esc(p.title.replace(/ \(.*| для пряників| для крему/g, ""))}</text></svg>`;
const page = (body) => `<!doctype html><html lang="uk"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Demo shop</title><style>body{margin:0;font:16px system-ui;color:#222}header{display:flex;gap:24px;align-items:center;padding:16px 24px;border-bottom:1px solid #ddd}
input{width:min(420px,50vw);padding:10px;font:inherit}main{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:20px;padding:24px}main img{width:100%}a{color:inherit;text-decoration:none}#open{display:none}@media(max-width:600px){header form{display:none}#open{display:block}}</style>
<script async src="http://localhost:${SEARCH}/s/${KEY}.js"></script><header><a href="/"><b>Demo shop</b></a><form action="/search"><input type="search" name="q" placeholder="Пошук" autocomplete="off"></form><button id="open">Пошук</button></header><main>${body}</main></html>`;
const tile = (p) => `<a href="/p/${p.id}"><img src="/img/${p.id}.svg" alt="">${esc(p.title)}<br><b>${p.price} грн</b></a>`;

createServer(async (req, res) => {
  const url = new URL(req.url, site), send = (type, body, status = 200) => { res.writeHead(status, { "content-type": `${type}; charset=utf-8` }); res.end(body); }, [, what, id] = url.pathname.split("/");
  const one = GOODS.find((p) => p.id === id?.replace(".svg", ""));
  if (what === "v1") {
    const parts = [];
    for await (const x of req) parts.push(x);
    const r = await model(new Request(url, { method: "POST", body: Buffer.concat(parts) }));
    return send("application/json", await r.text());
  }
  if (what === "feed.xml") return send("text/xml", feed());
  if (what === "img" && one) return send("image/svg+xml", image(one));
  if (what === "p" && one) return send("text/html", page(tile(one)));
  if (what === "search") return send("text/html", page(GOODS.filter((p) => p.title.toLowerCase().includes((url.searchParams.get("q") ?? "").toLowerCase())).map(tile).join("") || "Нічого не знайдено"));
  return what ? send("text/plain", "not found", 404) : send("text/html", page(GOODS.map(tile).join("")));
}).listen(SHOP, "127.0.0.1");

const real = Boolean(process.env.OPENROUTER_API_KEY), env = {
  ...process.env, ALLOW_LOCAL: "1", DATA_FILE: join(dir, real ? "search.db" : "search-stand-in.db"), PORT: String(SEARCH), PUBLIC_URL: `http://localhost:${SEARCH}`, SIGNING_KEY: "only-for-the-demo-on-this-computer",
  QDRANT_URL: process.env.DEMO_QDRANT_URL ?? "http://127.0.0.1:6333", QDRANT_API_KEY: "", SEARCH_HEALTH_URL: `http://127.0.0.1:${SEARCH}/healthz`, NODE_NO_WARNINGS: "1", TELEGRAM_BOT_TOKEN: "", VECTORS_URL: "",
  ...(real ? {} : { OPENROUTER_API_KEY: "stand-in", MODELS_URL: `http://127.0.0.1:${SHOP}/v1` }),
};
mkdirSync(dir, { recursive: true });
const write = (name, x) => { const f = join(dir, name); writeFileSync(f, JSON.stringify(x)); return f; };
const cli = (...args) => { const r = spawnSync(process.execPath, [join(root, "src/cli.mjs"), ...args], { env, encoding: "utf8" }); if (r.status) throw new Error(r.stderr); return r.stdout; };
cli("connect", write("store.json", { key: KEY, origin: site, feed: `${site}/feed.xml`, about: "форм для пряників і приладдя для кондитерів", synonyms: [["вирубка", "форма"]] }));
const link = cli("publish", KEY, write("config.json", {
  fields: ["header input"], openers: ["#open"], header: "header", width: 900, z: 100, currency: "грн", theme: { ink: "#222222", mute: "#666666", line: "#e5e5e5", accent: "#e07a1f", soft: "#fdeedd", button: "#ffb35c", radius: 6 },
  langs: { uk: { prefix: "" } }, popular: { uk: ["ялинка", "насадка", "топер"] }, hits: ["1", "2", "5", "9"], categories: [{ name: "Форма", url: "/search?q=форма", title: { uk: "Форми" } }, { name: "Насадка", url: "/search?q=насадка", title: { uk: "Насадки" } }],
  empty: { text: { uk: "Спробуйте інше слово" }, buttons: [] },
})).trim().split("\n").at(-1);
for (const f of ["server", "builder"]) spawn(process.execPath, [join(root, `src/${f}.mjs`)], { env, stdio: "inherit" }).on("exit", (code) => process.exit(code ?? 1));
console.log(`\nThe models are ${real ? "real" : "a stand-in: no key, no meaning, only letters"}.\nThe shop with its own search:  ${site}\nWith the smart search:         ${link}\n(wait for "found by own name", then try: сніжнка, zkbyrf, до 45 грн)\n`);
