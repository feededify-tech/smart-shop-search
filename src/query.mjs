// What a query says besides words: an article number, a limit of size or price, the symbol of a year. Plain rules, no model.
const NUMBER = String.raw`(\d+(?:[.,]\d+)?)`;
const LIMIT = new RegExp(String.raw`(?:^|\s)(не більше|не больше|до|менше|меньше|дешевше|дешевле|не менше|не меньше|від|от|понад|більше|больше)\s+(?:за\s+|ніж\s+|чем\s+)?${NUMBER}\s*(см|мм|грн|гривень|гривні|гривен|гривны|₴)(?=$|[\s.,])`, "giu");
const AT_LEAST = /^(не менше|не меньше|від|от|понад|більше|больше)$/;
const CODE = /^(?:(арт[а-яії]*|код|sku|№)[\s.:№]*)?(\d{3,})$/iu;
// The twelve-year calendar, from a year of the rat; several names, because stores call the animal differently.
const ANIMALS = ["щур миша", "бик корова", "тигр", "кролик кіт", "дракон", "змія", "кінь", "коза вівця баранчик", "мавпа", "півень", "собака", "свиня"];
const YEAR = /символ[а-яі]*\s+(?:(20\d\d)(?:\s*(?:року|рік|года|год|г|р)(?=$|[\s.,]))?|(?:нового\s+)?(?:року|года)(?:\s+(20\d\d))?)/iu;

const number = (s) => Number(s.replace(",", "."));
/** The largest side in centimetres, from the brackets of a title; null when it names none. */
export function sizeOf(title) {
  const inside = [...title.matchAll(/\(([^)]*)\)/g)].map((m) => m[1]).filter((x) => /см|мм/i.test(x)).join(" ");
  const all = (inside.match(/\d+(?:[.,]\d+)?/g) ?? []).map(number);
  return all.length ? Math.max(...all) / (/мм/i.test(inside) && !/см/i.test(inside) ? 10 : 1) : null;
}

/** { text, code, limits }: the words left to search by, the article number asked for, and the limits a product must keep. */
export function readQuery(q, today = new Date()) {
  const code = CODE.exec(q.trim());
  // "2027" alone is more often a year than an article.
  if (code && (code[1] || !/^20[0-4]\d$/.test(code[2]))) return { text: q, code: code[2], limits: [] };
  const limits = [];
  let text = q.replace(LIMIT, (_, how, n, unit) => {
    const u = unit.toLowerCase(), size = u === "см" || u === "мм";
    limits.push({ what: size ? "size" : "price", least: AT_LEAST.test(how.toLowerCase()), value: number(n) / (u === "мм" ? 10 : 1) });
    return " ";
  });
  text = text.replace(YEAR, (_, a, b) => {
    // From September on people buy for the next year.
    const year = Number(a ?? b ?? today.getFullYear() + (today.getMonth() >= 8 ? 1 : 0));
    return ANIMALS[(((year - 2020) % 12) + 12) % 12];
  });
  return { text: text.replace(/\s+/g, " ").trim(), code: null, limits };
}
