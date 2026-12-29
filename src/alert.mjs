// Messages to a Telegram chat, for what a person should know at once. The same thing is said once per `every`.
export function alerts({ token, chat, place = "" }, log = console.error, fetcher = fetch, wait = (ms) => new Promise((r) => setTimeout(r, ms))) {
  const last = new Map();
  return async (key, text, every = 6 * 3_600_000) => {
    if (Date.now() - (last.get(key) ?? -Infinity) < every) return false;
    last.set(key, Date.now());
    console.log(`alert ${key}: ${text}`);
    if (!token || !chat) return false;
    for (let i = 0; i < 3; i++) {
      try {
        const r = await fetcher(`https://api.telegram.org/bot${token}/sendMessage`, {
          method: "POST", signal: AbortSignal.timeout(10_000), headers: { "content-type": "application/json" },
          body: JSON.stringify({ chat_id: chat, text: `Smart search${place ? ` (${place})` : ""}\n${text}`, link_preview_options: { is_disabled: true } }),
        });
        if (r.ok) return true;
        log(`Telegram answered ${r.status}`);
      } catch (e) { log(`Telegram did not answer: ${e.name}`); }
      if (i < 2) await wait(5000);
    }
    last.delete(key);
    return false;
  };
}
/** The address of a store without https://, for a message. */
export const siteOf = (store) => (store?.origins?.[0] ?? store?.key ?? "").replace("https://", "");
