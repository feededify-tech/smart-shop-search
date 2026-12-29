// The one file a store embeds. It asks for the store's state and loads the script version named there; with no answer it does nothing
// and the store keeps its own search. It hardly ever changes, because the line in the store never does.
function load(base, store) {
  if (window.__smartSearch) return;
  window.__smartSearch = { base, store };
  // Naming a blocked storage already throws, so it is looked up inside the try.
  const read = (s, k) => { try { return window[s].getItem(k); } catch { return null; } };
  const write = (s, k, v) => { try { window[s].setItem(k, v); } catch { /* storage is off: the test link then works for one page */ } };
  const here = new URL(location.href);
  let token = here.searchParams.get("search_test");
  if (token) {
    write("sessionStorage", "search_test", token);
    here.searchParams.delete("search_test");
    history.replaceState(history.state, "", here);
  } else token = read("sessionStorage", "search_test");
  const t = token ? `?t=${encodeURIComponent(token)}` : "", began = Date.now();
  let version = "", leaving = false;
  addEventListener("pagehide", () => { leaving = true; });
  addEventListener("pageshow", () => { leaving = false; });
  // What happened to the panel, with no visitor id and no query. What cannot be sent now waits in the browser for the connection or the next page.
  const kept = () => { try { return JSON.parse(read("localStorage", "search_log")) || []; } catch { return []; } };
  const send = (rows) => {
    const now = Date.now(), body = JSON.stringify(rows.map((x) => ({ ...x, ago: now - x.at })));
    fetch(`${base}/hit/${store}${t}`, { method: "POST", keepalive: true, credentials: "omit", body })
      .then((r) => { if (r.status >= 500) throw r.status; })
      .catch(() => write("localStorage", "search_log", JSON.stringify([...kept(), ...rows].slice(-20))));
  };
  const again = () => { const rows = kept(); if (rows.length) { write("localStorage", "search_log", "[]"); send(rows); } };
  const tell = (e, more) => {
    if (leaving && e !== "open") return;
    send([{ e, at: Date.now(), v: version, on: navigator.onLine, hid: document.hidden, net: navigator.connection?.effectiveType, ...more }]);
  };
  addEventListener("online", again);
  fetch(`${base}/state/${store}${t}`)
    .then((r) => { if (r.status >= 500) throw Object.assign(new Error("state"), { status: r.status }); return r.ok ? r.json() : null; })
    .then((s) => {
      if (!s || !s.on) return;
      version = s.script;
      again();
      Object.assign(window.__smartSearch, { config: s.config, token: s.test ? token : null, tell });
      const el = document.createElement("script");
      el.async = true;
      el.src = `${base}/v/${s.script}.js`;
      const asked = Date.now();
      el.onerror = () => tell("fail", { step: "script", why: navigator.onLine ? "network" : "offline", ms: Date.now() - asked });
      el.onload = () => { if (!window.__smartSearch.ready) tell("fail", { step: "script", why: "not_ready" }); };
      document.head.append(el);
    })
    .catch((e) => setTimeout(() => tell("warn", { step: "state", why: e.status ? "http" : navigator.onLine ? "network" : "offline", status: e.status, ms: Date.now() - began }), 300));
}

export const loaderSource = (base, store) => `(${load})(${JSON.stringify(base)},${JSON.stringify(store)});`;
