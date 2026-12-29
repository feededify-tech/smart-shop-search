// How one store is searched. The words of its products are known here, so a query is repaired and matched to them without a database; the search
// database then finds the products that have them and the nearest by meaning, and their order is counted here.
import { readQuery } from "./query.mjs";
import { sparse, wordId } from "./qdrant.mjs";
import { field, norm, repair, sameWords, words } from "./text.mjs";

export const VECTOR_MODEL = "baai/bge-m3";
// The second one is asked when the first fails or is late.
export const PICK_MODELS = ["deepseek/deepseek-v4.1-flash-1214", "google/gemma-4-26b-a4b-it"];
// Who serves the first one: whoever answers soonest, of the same precision and no dearer than this (USD per million tokens). Never one by name: a
// provider drops a model without notice, and then every request fails.
export const PROVIDERS = { "deepseek/deepseek-v4.1-flash-1214": { sort: "latency", quantizations: ["fp8"], max_price: { prompt: 0.15, completion: 0.6 } } };
const POOL = 40, SHOWN = 8, HINTS = 4;
// A word result below this share of the query's weight is noise (live search only).
const LIVE_FLOOR = 0.45;
// While typing, a sold-out product takes a place only from one that matches worse by more than this share; then it still stands after those in stock.
const SOLD_OUT = 0.1;
// A word known in more than this share of the products does not tell them apart.
const COMMON = 0.08;
// The model reads this many tags of a product: the first one, then those said of no more than this share of the products.
const MODEL_TAGS = 4, COMMON_TAG = 0.04;
// How many products the database hands over to be put in order, and how many equal ones it looks at to do so.
const NEAR = 100, EQUAL = 1000;
// Short beginnings can stand for thousands of words of a large store; the closest and most frequent ones are enough.
const MAX_WORDS = 300;
// Of products that match equally the plainest name goes first, as the model does too: the list then changes less when its answer comes.
const PLAIN = 1e-6;

export const plainness = (title) => words(title.replace(/\(.*$/, "")).filter((w) => !/\d/.test(w)).length;
export const wordsOf = (s) => new Set(norm(s).split(" ").filter(Boolean));

/**
 * `store`: { key, synonyms, phrases }. `facts` are written by the build: { n, words: [word, in titles, in tags, in either][], hints: [tag, products][],
 * lexicon: [word, ...names][], middle: number[] }. `ask` is the search database (qdrant.mjs). A product is { id, t, u, i, p, o, c, g, out }; `out` says it is sold out.
 * Products in stock and sold-out ones are asked for apart, so that a shop with many sold-out ones still gets all its candidates in stock.
 */
export function engine(store, facts, ask) {
  const { n, middle } = facts, also = sameWords(store.synonyms, facts.lexicon), of = (i) => facts.words.filter((x) => x[i]).map((x) => [x[0], x[i]]);
  const titles = field(of(1), n, also), tags = field(of(2), n, also), either = field(of(3), n, also);
  const hints = facts.hints.map(([t, count]) => ({ t, count, words: norm(t).split(" ") }));
  const common = new Set(facts.hints.filter(([, count]) => count >= n * COMMON_TAG).map(([t]) => t));
  // Corrections written for the store by hand: [what buyers type, what its products say].
  const phrases = (store.phrases ?? []).map(([from, to]) => [new RegExp(`(?<![\\p{L}\\d])${from}(?![\\p{L}\\d])`, "giu"), to]);
  const read = (q) => {
    const { text, code, limits } = readQuery(phrases.reduce((t, [from, to]) => t.replace(from, to), q));
    return { text, code, limits: limits.length ? limits : null };
  };
  const SOLD = { key: "out", match: { value: true } };
  /** `out`: true for sold-out products, false for those in stock, null for both. */
  const filter = (limits, out, ...more) => ({ must: [
    { key: "s", match: { value: store.key } }, ...more, ...(out ? [SOLD] : []),
    ...(limits ?? []).map(({ what, least, value }) => ({ key: what === "size" ? "z" : "p", range: least ? { gte: value } : { lte: value } })),
  ], ...(out === false ? { must_not: [SOLD] } : {}) });
  const products = (points) => points.map((p) => ({ ...p.payload.x, score: p.score }));
  const byIds = async (ids) => {
    if (!ids.length) return [];
    const { points } = await ask("/points/scroll", "POST", { filter: filter(null, null, { key: "n", match: { any: ids } }), limit: ids.length, with_payload: ["x"] });
    const found = new Map(products(points).map((p) => [p.id, p]));
    return ids.map((id) => found.get(id)).filter(Boolean);
  };
  const text = (q, typing) => {
    const a = titles.read(q, typing), b = tags.read(q, typing), pairs = [];
    for (const [where, { plan, weight }, share] of [["t", a, 1], ["g", b, 0.6]]) for (const { hits, idf } of plan) {
      const best = hits.size > MAX_WORDS ? [...hits].sort((x, y) => y[1] - x[1]).slice(0, MAX_WORDS) : hits;
      for (const [w, v] of best) pairs.push([wordId(where, w), (share * v * idf) / weight]);
    }
    return { query: pairs.length ? sparse(pairs) : null, rate: (p) => titles.rate(a, wordsOf(p.t)) + 0.6 * tags.rate(b, wordsOf(p.g)) };
  };
  const plain = (p) => plainness(p.t) * PLAIN;
  const order = (list, value) => list.map((p) => [value(p), p]).sort((x, y) => y[0] - x[0]);
  /** Products with the words of `query`; of equal ones the plainest names, because hundreds can be equal. */
  const byWords = (query, limits, out) => ({
    prefetch: { query, using: "w", limit: EQUAL, filter: filter(limits, out) }, query: { formula: { sum: ["$score", { mult: [-PLAIN, "l"] }] } }, limit: NEAR,
  });
  return {
    size: n, read, byIds,
    /** A product as the model reads it. The size in the title is left out: a size in a query is a limit, kept by the database. */
    line(p) {
      const tags = p.g.split(",").map((t) => t.trim()).filter((t, i) => i === 0 || !common.has(t.toLowerCase()));
      return `${p.t.replace(/\s*\([^()]*\d\s*(?:см|мм|cm|mm)\.?\s*\)\s*$/iu, "")}|${tags.slice(0, MODEL_TAGS).join(", ")}`;
    },
    repair: (q) => repair(q, titles),
    /** What the words alone find. `sold`: also what is sold out, always after what is in stock; only an article asked for by its number stands first. */
    async live(q, sold = false) {
      const { text: asked, code, limits } = read(q), halves = sold ? [false, true] : [false], first = (code ? await byIds([code]) : []).filter((p) => sold || !p.out);
      if (limits && !asked) {
        const lists = await Promise.all(halves.map((out) => ask("/points/scroll", "POST", { filter: filter(limits, out), limit: SHOWN, with_payload: ["x"], order_by: "l" })));
        return lists.flatMap((a) => products(a.points)).slice(0, SHOWN);
      }
      const { query, rate } = text(asked, true);
      const answers = query ? await Promise.all(halves.map((out) => ask("/points/query", "POST", { ...byWords(query, limits, out), with_payload: ["x"] }))) : [];
      const good = order(answers.flatMap((a) => products(a.points)), (p) => rate(p) - plain(p)).filter(([s, p]) => s >= LIVE_FLOOR && p.id !== first[0]?.id);
      const best = good.map(([s, p]) => [p.out ? s - SOLD_OUT : s, p]).sort((x, y) => y[0] - x[0]).slice(0, SHOWN - first.length).map(([, p]) => p);
      return [...first, ...best.filter((p) => !p.out), ...best.filter((p) => p.out)];
    },
    /** Up to four phrases that go on from what is typed: the last word may be unfinished, the ones before it are whole. */
    suggest(q) {
      const typed = norm(q).split(" "), last = typed.pop(), whole = typed.join(" ");
      if (last.length < 2) return [];
      return hints.filter((x) => x.words.some((w) => w.startsWith(last)) && typed.every((w) => x.words.includes(w)) && x.t !== `${whole} ${last}`.trim())
        .sort((a, b) => b.words[0].startsWith(typed[0] ?? last) - a.words[0].startsWith(typed[0] ?? last) || b.count - a.count).slice(0, HINTS).map((x) => x.t);
    },
    /**
     * The words of a query that tell products of this store apart. "Cutter for gingerbread horse" is about the horse: the rest is said of
     * hundreds of products and would fill the candidates with any of them. Empty when every word is common.
     */
    core: (q) => words(q).filter((w) => (either.read(w).plan[0]?.docs(0.5) ?? 0) < n * COMMON).join(" "),
    /** Names the store itself gave to words of the query, for the model: it sees titles and tags, not the store's list of equal words. */
    names(q) {
      const known = words(q).map((w) => [w, (store.synonyms ?? []).find((g) => g.includes(w))]).filter(([, g]) => g);
      return known.map(([w, g]) => `${w} = ${g.filter((x) => x !== w).slice(0, 4).join(", ")}`).join("; ");
    },
    /** Candidates for the picking model: `queries` are the query and its core, taken in turn, both with the vector of the whole query. Without it, by words alone. `out`: of the sold-out products. */
    async pool(queries, vector, limits = null, out = false) {
      const texts = queries.map((q) => text(q, false)), asked = texts.filter((t) => t.query);
      let found, meaning = () => 0;
      if (vector) {
        // The nearest by meaning and those with the words, all of them measured by meaning.
        const near = { query: vector, using: "v", limit: NEAR, filter: filter(limits, out), params: { hnsw_ef: 128 } };
        const { points } = await ask("/points/query", "POST", { prefetch: [near, ...asked.map((t) => byWords(t.query, limits, out))], query: vector, using: "v", limit: NEAR * (asked.length + 1), with_payload: ["x"] });
        found = products(points);
        // Scaled so that the best product has 1 and the middle one of the store 0.
        const size = Math.hypot(...vector), top = found[0]?.score ?? 1, mid = middle.reduce((s, x, i) => s + x * vector[i], 0) / size;
        meaning = (p) => (p.score - mid) / (top - mid || 1);
      } else {
        const answers = asked.length ? await ask("/points/query/batch", "POST", { searches: asked.map((t) => ({ ...byWords(t.query, limits, out), with_payload: ["x"] })) }) : [];
        found = [...new Map(answers.flatMap((a) => products(a.points)).map((p) => [p.id, p])).values()];
      }
      const lists = texts.map((t) => order(found, (p) => t.rate(p) + meaning(p)).slice(0, POOL)), taken = new Map();
      for (let i = 0; i < POOL; i++) for (const l of lists) if (taken.size < POOL && i < l.length) taken.set(l[i][1].id, l[i][1]);
      return [...taken.values()];
    },
  };
}
export const card = ({ id, t, u, i, p, o, c, out }) => ({ id, title: t, url: u, image: i, price: p, ...(o ? { oldPrice: o } : {}), category: c, ...(out ? { soldOut: true } : {}) });

export const pickPrompt = (about) =>
  `Ти відбираєш товари для пошуку в магазині ${about}. Дано запит покупця і список номер|назва|ознаки з фото. Відповідай рівно двома рядками. ` +
  "Перший: Т: номери товарів, що точно відповідають запиту, найкращі перші, до 8. Точний товар має І той тип, І той мотив, свято чи номер моделі, які названо в запиті; " +
  "якщо тип не названо або названо загально (прикраси, декор, подарунок, приладдя), підходить будь-який. Не викидай точні, поки їх менше восьми. Другий: С: до 8 схожих, які варто запропонувати натомість: той самий мотив в іншому типі, " +
  "або той самий тип із близьким мотивом. Схожість слів без спільного змісту не рахується. Якщо для рядка немає нічого, пиши 0.";

/** Reads the model's two lines into positions of the pool; null when the answer is not in that form. */
export function readPick(answer, pool) {
  const cut = answer.search(/[СC]\s*:/);
  if (cut < 0 || !/[ТT]\s*:/.test(answer.slice(0, cut))) return null;
  const read = (s) => [...new Set((s.match(/\d+/g) ?? []).map(Number))].filter((x) => x > 0 && x <= pool.length).slice(0, SHOWN).map((x) => pool[x - 1]);
  const exact = read(answer.slice(0, cut));
  return { exact, similar: read(answer.slice(cut)).filter((i) => !exact.includes(i)) };
}
