// Turns a query into its vector: POST / with the text, the answer is { embedding }. Private network only. It may be missing or busy at any time:
// the search service then asks OpenRouter (vectorOf in ../src/handler.mjs).
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { Tokenizer } from "@huggingface/tokenizers";
import * as ort from "onnxruntime-node";

const DIM = 1024, MAX_TEXT = 400;
// Behind this many others OpenRouter is the faster way.
const MAX_WAITING = 4;
// The server is shared: with less free memory (MiB) the model is not loaded, and it is looked at again later.
const NEEDS = 2048, LOOK_AGAIN = 300_000;

let embed = null, waiting = 0, last = Promise.resolve();
const free = () => Number(readFileSync("/proc/meminfo", "utf8").match(/MemAvailable:\s+(\d+)/)[1]) / 1024;

async function load() {
  const has = Math.round(free());
  if (has < NEEDS) {
    console.log(`the model waits: ${has} MiB of memory free on the server, ${NEEDS} needed`);
    setTimeout(() => load().catch(stop), LOOK_AGAIN);
    return;
  }
  const json = (name) => JSON.parse(readFileSync(new URL(`model/${name}`, import.meta.url), "utf8"));
  const tokenizer = new Tokenizer(json("tokenizer.json"), json("tokenizer_config.json"));
  // One thread that does not spin while it waits: more of them take cores from the search itself.
  const session = await ort.InferenceSession.create(new URL("model/model_int8.onnx", import.meta.url).pathname, {
    intraOpNumThreads: 1, interOpNumThreads: 1, enableCpuMemArena: false, extra: { session: { intra_op: { allow_spinning: "0" } } },
  });
  const run = async (text) => {
    const { ids } = tokenizer.encode(text), shape = [1, ids.length];
    const tensor = (values) => new ort.Tensor("int64", BigInt64Array.from(values, BigInt), shape);
    const out = await session.run({ input_ids: tensor(ids), attention_mask: tensor(ids.map(() => 1)) });
    // The first token stands for the whole text; its length is made 1, as OpenRouter returns it.
    const v = out[session.outputNames[0]].data.slice(0, DIM), size = Math.hypot(...v);
    return Array.from(v, (x) => x / size);
  };
  const t0 = performance.now();
  for (let i = 0; i < 5; i++) await run("форма для пряників зайчик");
  console.log(`the model is ready: ${Math.round((performance.now() - t0) / 5)} ms a query, ${has} MiB were free, ${Math.round(free())} MiB are free now`);
  embed = run;
}
const stop = (e) => { console.error(e?.stack ?? String(e)); process.exit(1); };

const server = createServer(async (req, res) => {
  const reply = (status, body) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
  try {
    if (req.url === "/healthz") return reply(200, { ok: true, ready: Boolean(embed) });
    let text = "";
    for await (const part of req.setEncoding("utf8")) if ((text += part).length > MAX_TEXT) return reply(413, { error: "too_long" });
    if (req.method !== "POST" || !text.trim()) return reply(400, { error: "text" });
    if (!embed || waiting >= MAX_WAITING) return reply(503, { error: embed ? "busy" : "not_ready" });
    waiting++;
    // One at a time. Who has already gone to OpenRouter is not counted for.
    const turn = last.then(() => (res.destroyed ? null : embed(text)));
    last = turn.catch(() => {}).then(() => { waiting--; });
    const embedding = await turn;
    if (embedding) reply(200, { embedding });
  } catch (e) {
    console.error(e?.stack ?? String(e));
    if (!res.headersSent) reply(500, { error: "internal" });
  }
});
server.listen(Number(process.env.PORT ?? 9100), () => console.log("vectors are listening"));
process.on("SIGTERM", () => process.exit(0));
load().catch(stop);
