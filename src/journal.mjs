// The journal of smart search: what failed or was slow, in a browser and in the service.
// It holds no query, address, cookie or visitor id. One number per request joins what a browser saw with what the service did for it.
export const SLOW = 1000;
const EVENTS = ["open", "fail", "warn"], STEPS = ["state", "script", "start", "live", "smart", "draw"];
const WHY = ["timeout", "late", "network", "offline", "http", "answer", "draw", "error", "not_ready"];
const NETS = ["slow-2g", "2g", "3g", "4g"], WEEK = 7 * 86_400_000, KEEP = 600_000, MAX_ROWS = 2000, MAX_SEEN = 20_000;
const one = (list, v, other = "") => (list.includes(v) ? v : other), whole = (v, max) => Math.min(max, Math.max(0, Math.round(Number(v)) || 0));
/** What a message may hold of a query stands in quotes, and an address can be a secret. */
export const clean = (s) => String(s ?? "").replace(/https?:\S+/g, "<url>").replace(/(["'`«“])[^"'`»”]*["'`»”]/g, "…").replace(/[\r\n]+/g, " ").slice(0, 200);

/** What browsers send to /hit: up to 20 rows, only known words and numbers. Throws when it is not that. */
export function readRows(text) {
  const list = JSON.parse(text);
  if (!Array.isArray(list) || !list.length || list.length > 20) throw new Error("not a list of rows");
  return list.map((x) => {
    if (!EVENTS.includes(x?.e)) throw new Error("no such event");
    return {
      event: x.e, step: one(STEPS, x.step), why: one(WHY, x.why, x.e === "open" ? "" : "unknown"), status: whole(x.status, 599), ms: whole(x.ms, 3_600_000), attempt: whole(x.try, 9),
      rid: /^[\da-f]{8}$/.test(x.rid) ? x.rid : "", panel: /^\w{1,16}$/.test(x.v) ? x.v : "", net: one(NETS, x.net), online: x.on === false ? 0 : 1, hidden: x.hid === true ? 1 : 0,
      detail: clean(x.detail), ago: whole(x.ago, WEEK),
    };
  });
}

/** A kind of device and a browser with its main version, never the whole name a browser gives itself. */
export function deviceOf(agent = "") {
  if (/bot|crawl|spider|headless|lighthouse/i.test(agent)) return { device: "bot", browser: "" };
  const os = /iPhone|iPad|iPod/.test(agent) ? "ios" : /Android/.test(agent) ? "android" : /Windows/.test(agent) ? "windows" : /Mac OS X/.test(agent) ? "mac" : /Linux/.test(agent) ? "linux" : "other";
  const kind = /iPad|Tablet/.test(agent) || (os === "android" && !/Mobile/.test(agent)) ? "tablet" : os === "ios" || os === "android" ? "phone" : "computer";
  const inside = [["instagram", /Instagram/], ["facebook", /FBAN|FBAV/], ["tiktok", /BytedanceWebview|musical_ly/]].find(([, r]) => r.test(agent));
  const known = [["edge", /Edg(?:A|iOS)?\/(\d+)/], ["opera", /OPR\/(\d+)/], ["samsung", /SamsungBrowser\/(\d+)/], ["firefox", /(?:Firefox|FxiOS)\/(\d+)/], ["chrome", /(?:Chrome|CriOS)\/(\d+)/], ["safari", /Version\/(\d+)[\d.]* .*Safari/]];
  const hit = known.map(([name, r]) => [name, r.exec(agent)?.[1]]).find(([, v]) => v);
  return { device: `${kind} ${os}`, browser: inside ? `${inside[0]} app` : hit ? hit.join(" ") : "other" };
}

/** Rows wait in memory and are written every few seconds; when the database does not answer they wait for the next time. */
export function journal(data, log = console.error, now = Date.now) {
  const seen = new Map(), since = now();
  let rows = [], lost = 0, busy = false;
  const add = (row) => { if (rows.length < MAX_ROWS) rows.push({ at: new Date(now()).toISOString(), ...row }); else lost++; };
  return {
    add,
    /** A request came, and later its answer went out. */
    came(rid) { if (rid) { if (seen.size >= MAX_SEEN) seen.delete(seen.keys().next().value); seen.set(rid, { at: now(), ms: -1 }); } },
    went(rid, ms) { const x = seen.get(rid); if (x) x.ms = ms; },
    /** What the service knows of a request a browser complains about: "answered", "working" or "not_seen"; "unknown" when it is too long ago to tell. */
    server(rid, ago) {
      const x = seen.get(rid);
      if (x) return { server: x.ms < 0 ? "working" : "answered", server_ms: Math.max(0, x.ms) };
      return { server: !rid || ago > KEEP / 2 || now() - ago - 30_000 < since ? "unknown" : "not_seen", server_ms: 0 };
    },
    browser(store, test, row, agent) {
      const { ago, ...rest } = row;
      add({ ...rest, ...this.server(row.rid, ago), ...deviceOf(agent), source: "browser", store, test: test ? 1 : 0, at: new Date(now() - ago).toISOString() });
    },
    async flush() {
      for (const [k, x] of seen) { if (now() - x.at < KEEP) break; seen.delete(k); }
      if (busy || (!rows.length && !lost)) return;
      busy = true;
      if (lost) { rows.push({ at: new Date(now()).toISOString(), source: "service", event: "lost", detail: `${lost} rows did not fit` }); lost = 0; }
      const out = rows;
      rows = [];
      try {
        await data.addLog(out);
      } catch (e) {
        rows = [...out, ...rows].slice(0, MAX_ROWS);
        log(`journal not written: ${clean(e.message)}`);
      } finally { busy = false; }
    },
  };
}
