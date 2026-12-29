// Everything the processes are told from outside (.env.example). A missing name stops the start, not the first request.
const need = (name) => { const v = process.env[name]; if (!v) throw new Error(`${name} is not set`); return v; };
/** An OpenRouter-compatible address: chat completions with pictures, and embeddings. */
export const MODELS_URL = (process.env.MODELS_URL ?? "https://openrouter.ai/api/v1").replace(/\/$/, "");
/** For trying things on your own computer only: a shop on http and photos from a private address are accepted. */
export const LOCAL = process.env.ALLOW_LOCAL === "1";
export const dataFile = () => process.env.DATA_FILE ?? "data/search.db";
export const signingKey = () => { const v = need("SIGNING_KEY"); if (v.length < 32) throw new Error("SIGNING_KEY is shorter than 32 characters"); return v; };
/** The address of this service as a buyer's browser sees it. */
export const publicUrl = () => new URL(process.env.PUBLIC_URL ?? "http://localhost:8080").origin;
export const settings = () => ({
  dataFile: dataFile(), publicUrl: publicUrl(), openRouterKey: need("OPENROUTER_API_KEY"), signingKey: signingKey(), vectorsUrl: process.env.VECTORS_URL,
  // Without a token and a chat an alert is only written to the log.
  telegram: { token: process.env.TELEGRAM_BOT_TOKEN, chat: process.env.TELEGRAM_CHAT_ID, place: process.env.ALERT_PLACE },
  qdrant: { url: need("QDRANT_URL"), key: process.env.QDRANT_API_KEY ?? "" },
});
