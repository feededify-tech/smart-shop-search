// Settings of one store for the store script. A fixed list of fields with limits: no JavaScript and no free CSS, so settings cannot run
// anything in a store. Checked before they are published.
const color = (v) => /^#[\da-f]{6}$/i.test(v);
const text = (max) => (v) => typeof v === "string" && v.length > 0 && v.length <= max;
const number = (min, max) => (v) => Number.isFinite(v) && v >= min && v <= max;
const list = (max, item) => (v) => Array.isArray(v) && v.length <= max && v.every(item);
const link = (v) => typeof v === "string" && /^(\/(?!\/)|https:\/\/)/.test(v);
const byLang = (item) => (v) => v !== null && typeof v === "object" && Object.entries(v).every(([k, x]) => /^[a-z]{2}$/.test(k) && item(x));
const shape = (fields) => (v) => {
  if (v === null || typeof v !== "object" || Array.isArray(v)) return false;
  const extra = Object.keys(v).find((k) => !(k in fields));
  if (extra) throw new Error(`settings: unknown field ${extra}`);
  for (const [k, ok] of Object.entries(fields)) if (!ok(v[k])) throw new Error(`settings: ${k} is missing or not allowed`);
  return true;
};

export const checkConfig = shape({
  /** The store's search fields, its phone search button and the header the panel hangs under: CSS selectors. */
  fields: list(5, text(120)), openers: list(5, text(120)), header: text(120),
  /** Panel width in pixels, and its layer: just under the header's own. */
  width: number(480, 1200), z: number(1, 2147483000),
  currency: text(8),
  theme: shape({ ink: color, mute: color, line: color, accent: color, soft: color, button: color, radius: number(0, 24) }),
  /** The first language is used on a page in any other one. `prefix` is the start of a page's path in that language. */
  langs: (v) => byLang(shape({ prefix: (p) => p === "" || /^\/[\w-]+$/.test(p) }))(v) && Object.keys(v).length > 0,
  popular: byLang(list(6, text(40))),
  /** Product ids shown before anything is typed. */
  hits: list(12, text(64)),
  /** `name` is the top level of the feed's product type. */
  categories: list(20, shape({ name: text(80), url: link, image: (v) => v === undefined || link(v), title: byLang(text(80)) })),
  empty: shape({ text: byLang(text(120)), buttons: list(2, shape({ text: byLang(text(40)), url: link })) }),
});
