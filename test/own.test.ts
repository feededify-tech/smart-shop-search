// What stands around the search: the database file, the feed reader, the settings of a store and the loading of feeds.
import { expect } from "expect";
import { test } from "node:test";
import { refresh } from "../src/builder.mjs";
import { checkStore } from "../src/cli.mjs";
import { database } from "../src/db.mjs";
import { parseFeed, readPrice } from "../src/feed.mjs";

const store = { key: "shop0001", origin: "https://shop.test", feed: "https://shop.test/feed.xml", about: "cookie cutters" };
const XML = `<?xml version="1.0"?><rss xmlns:g="http://base.google.com/ns/1.0"><channel><title>The shop</title>
<item><g:id>1</g:id><title><![CDATA[Форма <b>&</b> Ялинка]]></title><description><![CDATA[</item> <title>no</title>]]></description><link>https://shop.test/1?a=1&amp;b=2</link>
<g:shipping><g:country>UA</g:country><g:price>99 UAH</g:price></g:shipping><g:image_link>https://shop.test/1.jpg</g:image_link><g:price>1 299,50 UAH</g:price><g:sale_price>999.00 UAH</g:sale_price>
<g:availability>in stock</g:availability><g:product_type>Форми &gt; Зимові</g:product_type></item>
<item><g:id>2</g:id><title>Зірка &#38; &#x421;</title></item></channel></rss>`;

test("an XML feed: CDATA, entities, and never a price of the delivery", () => {
  const [a, b] = parseFeed(XML);
  expect(a).toEqual({ product_id: "1", title: "Форма <b>&</b> Ялинка", link: "https://shop.test/1?a=1&b=2", image: "https://shop.test/1.jpg", price: "1299.5", sale_price: "999", price_currency: "UAH", availability: "in stock", product_type: "Форми > Зимові" });
  expect(b.title).toBe("Зірка & С");
  expect(parseFeed('<feed><entry><id>7</id><link rel="alternate" href="https://shop.test/7"/></entry></feed>')[0]).toMatchObject({ product_id: "7", link: "https://shop.test/7" });
  expect(() => parseFeed("<!DOCTYPE html><html></html>")).toThrow("web page");
});
test("CSV and TSV feeds: quotes, a comma and a new line inside a value", () => {
  const rows = parseFeed('\uFEFFid,title,image link,price\r\n1,"Star, ""big""\nblue",https://shop.test/1.jpg,10 UAH\r\n2,Moon,,5 UAH');
  expect(rows.map((r) => [r.product_id, r.title, r.image, r.price])).toEqual([["1", 'Star, "big"\nblue', "https://shop.test/1.jpg", "10"], ["2", "Moon", "", "5"]]);
  expect(parseFeed("g:id\ttitle\n5\tA, b")[0]).toMatchObject({ product_id: "5", title: "A, b" });
});
test("prices as stores write them", () => {
  for (const [s, n] of [["10.00 UAH", 10], ["1,299.50 UAH", 1299.5], ["1 299,50 грн", 1299.5], ["1,299", 1299], ["12,5", 12.5], ["1.299,00", 1299], ["", 0], ["ask us", 0]] as const) expect(readPrice(s).amount).toBe(n);
  expect(readPrice("USD 5").currency).toBe("USD");
});
test("the settings of a store are checked", () => {
  expect(checkStore(store)).toMatchObject({ origins: ["https://shop.test"], everyMinutes: 60, synonyms: [] });
  for (const bad of [{ key: "x" }, { origin: "https://shop.test/a" }, { origin: "http://shop.test" }, { feed: "file:///etc/passwd" }, { about: "" }, { everyMinutes: 1 }, { phrases: [["one"]] }, { extra: 1 }]) expect(() => checkStore({ ...store, ...bad })).toThrow("store:");
});
test("a store lives in the database from its connection to its removal", async () => {
  const db = database(":memory:"), s = checkStore(store);
  await db.connect(s);
  expect(await db.goLive(s.key)).toBe(false);
  await expect(db.connect({ ...s, origins: ["https://other.test"] })).rejects.toThrow("another address");
  const pair = await db.publish(s.key, "code", { a: 1 });
  expect([await db.script(pair.script), await db.config(s.key, pair.config), await db.config("other", pair.config)]).toEqual(["code", { a: 1 }, null]);
  await db.stop(s.key, "bad index");
  expect((await db.store(s.key))?.stop).toMatchObject({ why: "bad index" });
  expect(await db.goLive(s.key)).toBe(true);
  expect(await db.store(s.key)).toMatchObject({ state: "live", live: pair, stop: null, index: { products: 0 } });
  const at = new Date();
  await db.failed(s.key, "x");
  await db.built(s.key, { build: "b", load: "1", rules: "r", facts: { n: 1 }, products: 1, checkedAt: at });
  expect(await db.facts(s.key)).toEqual({ build: "b", facts: { n: 1 } });
  expect((await db.store(s.key))?.index).toMatchObject({ load: "1", checkedAt: at.toISOString(), error: null });
  expect(await db.remove(s.key)).toBe(true);
  expect([await db.store(s.key), await db.facts(s.key)]).toEqual([null, null]);
});
test("tags, names, vectors, counters and the journal are read as they were written", async () => {
  const db = database(":memory:");
  await db.saveTags([["a", "star"], ["b", "moon"]], "m");
  expect(await db.tags(["a", "' or 1"])).toEqual(new Map([["a", "star"]]));
  await db.saveLexicon("s", [["star", ["sun"]], ["moon", []]]);
  expect(await db.lexicon("s")).toEqual(new Map([["star", ["sun"]], ["moon", []]]));
  await db.saveVectors([["a", Int8Array.of(127, 0)], ["b", Int8Array.of(0, -127)]], "m");
  expect([await db.vectors(["b"], "m"), await db.knownVectors(["a", "c"], "m"), await db.middle(["a", "b"], "m")]).toEqual([new Map([["b", [0, -127]]]), new Set(["a"]), [0.5, -0.5]]);
  const day = new Date().toISOString().slice(0, 10), hit = { store: "s", day, event: "smart", test: 0, n: 2 };
  await db.addHits([hit]); await db.addHits([hit, { ...hit, event: "open" }]);
  expect(await db.spentToday("s")).toBe(4);
  expect(await db.report("s", 7)).toMatchObject({ hits: [{ event: "open", n: 2 }], spent: [{ day, n: 4 }] });
  await db.addLog([{ at: new Date().toISOString(), store: "s", event: "slow" }, { at: "2020-01-01T00:00:00.000Z", store: "s", event: "old" }]);
  expect((await db.readLog("s", 7)).map((x: any) => x.event)).toEqual(["slow"]);
  await db.forget();
  expect((await db.readLog("s", 9999)).length).toBe(1);
});
test("a feed is loaded when its time comes; one that fails keeps the last products and is tried again in ten minutes", async () => {
  const db = database(":memory:"), row = (price: string) => ({ product_id: "1", price });
  let t = 1_800_000_000_000, asked = 0, answer: () => any = () => [row("10")];
  const go = (minutes: number) => { t += minutes * 60_000; return refresh({ stores: db, data: db, readFeed: async () => { asked++; return answer(); } } as any, () => t); };
  await db.connect(checkStore(store));
  await go(0); await go(30);
  expect([asked, (await db.versions()).get(store.key)]).toEqual([1, "1"]);
  await go(30);
  // The same products: prices are confirmed, there is nothing to build.
  expect([asked, (await db.versions()).get(store.key), Number((await db.loadedAt()).get(store.key))]).toEqual([2, "1", t]);
  const good = t;
  answer = () => { throw new Error("no answer from https://secret.test/x"); };
  await go(60); await go(5);
  expect([asked, Number((await db.loadedAt()).get(store.key)), (await db.store(store.key))?.index.error]).toEqual([3, good, "feed: no answer from <url>"]);
  answer = () => [row("12")];
  await go(5);
  expect([asked, (await db.versions()).get(store.key), await db.products(store.key)]).toEqual([4, "2", [row("12")]]);
});
