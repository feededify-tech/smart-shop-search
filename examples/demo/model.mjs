// Stands in for OpenRouter, so that the demo runs without a key and costs nothing. It knows no meaning, only letters: judge the search with real models.
const DIM = 1024, stem = (w) => w.toLowerCase().slice(0, 4);
const vector = (text) => {
  const v = Array(DIM).fill(0), s = ` ${text.toLowerCase()} `;
  for (let i = 0; i < s.length - 2; i++) { let h = 7; for (const c of s.slice(i, i + 3)) h = (h * 31 + c.charCodeAt(0)) % DIM; v[h]++; }
  const size = Math.hypot(...v) || 1;
  return v.map((x) => x / size);
};
function chat({ messages: [, { content }] }) {
  if (Array.isArray(content)) return content.filter((c) => c.type === "text").map((c) => c.text.replace(/(?<=[^|\s])\s*\(.*/, "")).join("\n");
  const [first, ...lines] = content.split("\n");
  if (!first.startsWith("Запит: ")) return content.split("\n").map((w) => `${w}||`).join("\n");
  // The products that have the most words of the query; an equal word in brackets, "(вирубка = форма)", counts too.
  const asked = [...new Set(first.slice(7).split(/[^\p{L}\d]+/u).filter((w) => w.length > 3).map(stem))];
  const rated = lines.map((l) => [l.split("|")[0], asked.filter((w) => l.toLowerCase().includes(w)).length]), best = Math.max(1, ...rated.map(([, n]) => n));
  const hits = rated.filter(([, n]) => n === best).map(([n]) => n);
  return `Т: ${hits.slice(0, 8).join(", ") || 0}\nС: 0`;
}
export async function model(req) {
  const body = await req.json();
  if (req.url.endsWith("/embeddings")) return Response.json({ data: body.input.map((t, index) => ({ index, embedding: vector(t) })) });
  return Response.json({ choices: [{ message: { content: chat(body) } }], usage: { cost: 0 } });
}
