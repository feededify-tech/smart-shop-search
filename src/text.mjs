// Word search over titles and tags: typos (letter triples), word forms (common beginning), wrong keyboard layout, transliteration.
// No model and no network. The scoring is the one measured in the smart search evaluation; change it only with a new measurement.

export const norm = (s) => s.toLowerCase().replace(/ё/g, "е").replace(/[ʼ’'`"]/g, "").replace(/[^a-zа-яіїєґ0-9]+/g, " ").trim();
const STOP = new Set("для на в з і та до щось по the of у".split(" "));
export const words = (s) => norm(s).split(" ").filter((w) => w && !STOP.has(w));

const triples = (w) => {
  const s = ` ${w} `, out = new Set();
  for (let i = 0; i < s.length - 2; i++) out.add(s.slice(i, i + 3));
  return out;
};

const ENDING = /[аяоуюиіїеєы]/;
const similarity = (a, aSize, w, wSize, common) => {
  if (a === w) return 1;
  if (a.length > 3 && (w.startsWith(a) || (w.length > 3 && a.startsWith(w)))) return 0.85;
  // A short word in another form: "ялина" and "ялини" share a beginning, "елка" and "елки" are too short for that rule.
  if (a.length === 4 && w.length === 4 && a.slice(0, 3) === w.slice(0, 3) && ENDING.test(a[3]) && ENDING.test(w[3])) return 0.8;
  const stem = Math.max(4, Math.min(a.length, w.length) - 2);
  if (a.length > 4 && a.slice(0, stem) === w.slice(0, stem)) return 0.8;
  const dice = (2 * common) / (aSize + wSize);
  return dice >= 0.5 && a.length > 3 ? dice * 0.8 : 0;
};

// One product often has several forms of a word, so the products of all forms together are between the most frequent form and the sum.
const about = (list) => (list.length ? (Math.max(...list) + list.reduce((a, b) => a + b, 0)) / 2 : 0);
/**
 * The words of one field of all products and how many products have each: `counts` is [word, products][]. The products themselves are not
 * needed: a query is matched to the words here, and the search database finds who has them. `also(word)` gives other words of the store that
 * mean the same.
 */
export function field(counts, n, also = () => []) {
  const vocab = counts.map(([w, docs]) => { const ts = triples(w); return { w, docs, size: ts.size, ts }; }), byTriple = new Map();
  vocab.forEach((x, id) => { for (const t of x.ts) byTriple.has(t) ? byTriple.get(t).push(id) : byTriple.set(t, [id]); delete x.ts; });
  // A word of two or three letters is only the start of one: every word it begins counts.
  const starts = (word, hits) => vocab.forEach((x, id) => { if (x.w.startsWith(word)) hits.set(id, Math.max(hits.get(id) ?? 0, x.w === word ? 1 : 0.7)); });
  const near = (word, factor, hits) => {
    const ts = triples(word), common = new Map();
    for (const x of ts) for (const id of byTriple.get(x) ?? []) common.set(id, (common.get(id) ?? 0) + 1);
    for (const [id, c] of common) {
      const v = similarity(word, ts.size, vocab[id].w, vocab[id].size, c) * factor;
      if (v > (hits.get(id) ?? 0)) hits.set(id, v);
    }
  };
  /** Words of the products that a query's words stand for: per word { hits: Map(word, 0..1), idf }; `typing` when the last one may be unfinished. */
  const read = (query, typing = false) => {
    const toks = words(query), plan = toks.map((t) => {
      const ids = new Map();
      near(t, 1, ids);
      if (typing && t === toks.at(-1) && t.length > 1 && t.length < 4) starts(t, ids);
      for (const alt of also(t)) near(alt, 0.9, ids);
      let freq = 0;
      for (const id of ids.keys()) freq += vocab[id].docs;
      return { hits: new Map([...ids].map(([id, v]) => [vocab[id].w, v])), idf: Math.log(1 + n / (1 + freq)), docs: (least) => about([...ids].filter(([, v]) => v > least).map(([id]) => vocab[id].docs)) };
    });
    return { plan, weight: plan.reduce((s, t) => s + t.idf, 0) };
  };
  return {
    read,
    /** How well a product answers, 0..1; `has` are the words of its field. */
    rate({ plan, weight }, has) {
      let sum = 0;
      for (const { hits, idf } of plan) {
        let best = 0;
        for (const w of has) { const v = hits.get(w); if (v > best) best = v; }
        sum += best * idf;
      }
      return weight ? sum / weight : 0;
    },
    /** How well the query's words are known at all, 0..1. */
    match(query) {
      const { plan } = read(query);
      return plan.length ? plan.reduce((s, t) => s + Math.max(0, ...t.hits.values()), 0) / plan.length : 0;
    },
  };
}

/**
 * Other names of a word: `synonyms` are groups of equal words written for the store by hand; `lexicon` lists, for a word of its tags, what
 * buyers call it, in Ukrainian and Russian: [word, name, name, ...]. Names are matched with typos and word forms too.
 */
export function sameWords(synonyms = [], lexicon = []) {
  const meant = new Map(), known = new Map();
  for (const [word, ...list] of lexicon) for (const name of list) for (const w of norm(name).split(" ")) if (w) meant.set(w, [...(meant.get(w) ?? []), norm(word)]);
  const names = field([...meant.keys()].map((w) => [w, 1]), meant.size);
  return (t) => {
    if (known.has(t)) return known.get(t);
    const out = new Set(synonyms.find((g) => g.includes(t)));
    if (t.length > 2) for (const { hits } of names.read(t).plan) for (const [w, v] of hits) if (v >= 0.8) for (const word of meant.get(w)) out.add(word);
    out.delete(t);
    if (known.size > 5000) known.clear();
    known.set(t, [...out]);
    return known.get(t);
  };
}

const LATIN = "qwertyuiop[]asdfghjkl;'zxcvbnm,.", CYRILLIC = "йцукенгшщзхїфівапролджєячсмитьбю";
const swapLayout = (q) => [...q.toLowerCase()].map((c) => { const i = LATIN.indexOf(c); return i < 0 ? c : CYRILLIC[i]; }).join("");
const TRANSLIT = [["shch", "щ"], ["zh", "ж"], ["kh", "х"], ["ts", "ц"], ["ch", "ч"], ["sh", "ш"], ["ye", "є"], ["yi", "ї"], ["yu", "ю"], ["ya", "я"],
  ...[..."abvhgdezyiklmnoprstufcj"].map((c, i) => [c, [..."абвггдезиіклмнопрстуфкй"][i]])];
const translit = (q) => TRANSLIT.reduce((s, [a, b]) => s.replaceAll(a, b), q.toLowerCase());

/** A query typed in Latin letters is read as a wrong layout or as transliteration when the store knows those words better. */
export function repair(query, titles) {
  if (!/[a-z]/i.test(query) || /[а-яіїєґ]/i.test(query)) return query;
  const best = [query, swapLayout(query), translit(query)].map((v, i) => ({ v, m: titles.match(v) - (i ? 0.05 : 0) })).sort((a, b) => b.m - a.m)[0];
  return best.m > 0.55 ? best.v : query;
}
