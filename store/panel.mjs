// The store script: finds the store's search field, opens our panel under it (full screen on a phone) and shows results while the
// visitor types. One file for all stores; everything about one store comes from its settings (src/config.mjs). Published as it is, no build.
// It takes the field from the store's own search only while our service answers, and gives it back for good when hints fail twice in a row.
(() => {
  const boot = window.__smartSearch;
  if (!boot?.config || boot.running) return;
  boot.running = true;
  const { base, store, token, config } = boot, { theme } = config;

  const TEXTS = {
    uk: { popular: "Часто шукають", categories: "Категорії", hits: "Хіти продажу", hints: "Підказки", products: "Товари", similar: "Схожі товари", soldOut: "Немає в наявності", more: "Показати ще", all: "Усі", close: "Закрити", clear: "Очистити", field: "пошук товарів", panel: "Результати пошуку", wait: "Шукаємо…", noExact: (q) => `Точного збігу за запитом «${q}» немає`, nothing: (q) => `За запитом «${q}» нічого не знайшли`, found: (n) => `Знайдено товарів: ${n}` },
    ru: { popular: "Часто ищут", categories: "Категории", hits: "Хиты продаж", hints: "Подсказки", products: "Товары", similar: "Похожие товары", soldOut: "Нет в наличии", more: "Показать ещё", all: "Все", close: "Закрыть", clear: "Очистить", field: "поиск товаров", panel: "Результаты поиска", wait: "Ищем…", noExact: (q) => `Точного совпадения по запросу «${q}» нет`, nothing: (q) => `По запросу «${q}» ничего не нашли`, found: (n) => `Найдено товаров: ${n}` },
  };
  const page = document.documentElement.lang.slice(0, 2).toLowerCase();
  const lang = config.langs[page] && TEXTS[page] ? page : Object.keys(config.langs)[0], T = TEXTS[lang], prefix = config.langs[lang].prefix;
  const say = (byLang) => byLang?.[lang] ?? "";
  const address = (u) => { const a = new URL(u, location.origin); return a.origin === location.origin && prefix && !a.pathname.startsWith(`${prefix}/`) ? prefix + a.pathname + a.search : a.href; };

  // What failed, for the journal (src/journal.mjs): the step, the reason, how long it took. Never what was typed.
  const tell = (event, more) => boot.tell?.(event, more);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const LIVE_WAIT = 80, SMART_WAIT = 350, LIVE_TIMEOUT = 3000, SMART_TIMEOUT = 6000, AGAIN_AFTER = 300, SHOWN = 8;
  let released = false, opened = null, field = null, query = "", live = null, smart = null, smartFailed = false, start = null, more = false, only = null, timers = [], turn = 0, scrollBefore = "";

  // ---- requests
  async function get(route, params, timeout) {
    const u = new URL(`${base}/${route}/${store}`);
    for (const [k, v] of Object.entries({ ...params, ...(token ? { t: token } : {}) })) u.searchParams.set(k, v);
    // The number of this request, new each time: it joins this browser's record with the service's own.
    const rid = [...crypto.getRandomValues(new Uint8Array(4))].map((x) => x.toString(16).padStart(2, "0")).join("");
    u.searchParams.set("r", rid);
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), timeout), began = Date.now();
    let status = 0;
    try {
      const r = await fetch(u, { signal: stop.signal, credentials: "omit" });
      status = r.status;
      if (!r.ok) throw new Error("status");
      return await r.json();
    } catch {
      const ms = Date.now() - began;
      // A device that slept wakes up long after the time was over; that says nothing about the service.
      const why = stop.signal.aborted ? (ms > timeout + 1500 ? "late" : "timeout") : status >= 400 ? "http" : status ? "answer" : navigator.onLine ? "network" : "offline";
      throw Object.assign(new Error(`search ${why}`), { row: { step: route, why, status, ms, rid } });
    } finally { clearTimeout(timer); }
  }

  /** Asks once more when it fails, unless the service refused or nobody waits for the answer any longer. */
  async function getTwice(route, params, wanted) {
    try { return await get(route, params, LIVE_TIMEOUT); } catch (e) {
      const { row } = e;
      if (row.why === "http" && row.status < 500) throw e;
      await wait(AGAIN_AFTER);
      tell("warn", { ...row, try: 1 });
      if (!wanted()) throw e;
    }
    try { return await get(route, params, LIVE_TIMEOUT); } catch (e) { e.row.try = 2; throw e; }
  }

  /** Our service failed: close the panel and let the store's own search work from here on, with what is already typed. */
  function release(row) {
    if (released) return;
    const typed = query, own = field, phone = opened === "phone";
    released = true;
    // Refused because search was switched off meanwhile: nothing failed.
    tell(row?.status === 403 ? "warn" : "fail", row);
    close();
    if (phone) { lastOpener?.click(); return; }
    if (own && typed) for (const type of ["input", "keyup"]) own.dispatchEvent(new Event(type, { bubbles: true }));
  }

  function ask(q, now) {
    timers.forEach(clearTimeout);
    timers = [];
    const mine = ++turn;
    query = q;
    // What is on screen stays there until the first answer to the new text.
    if (smart) live = { items: smart.exact.length ? smart.exact : smart.similar };
    phoneBody.scrollTop = 0;
    smart = null; smartFailed = false; more = false; only = null;
    if (!q) { live = null; loadStart(); return draw(); }
    timers.push(setTimeout(async () => {
      try {
        const a = await getTwice("live", { q, out: 1 }, () => mine === turn && !smart);
        if (mine !== turn) return;
        live = a;
        if (!smart) draw();
      } catch (e) { if (mine === turn && !smart) release(e.row); else if (e.row?.try === 2) tell("warn", e.row); }
    }, now ? 0 : LIVE_WAIT));
    if (q.length > 2 || now) timers.push(setTimeout(async () => {
      try {
        const a = await get("smart", { q, out: 1 }, SMART_TIMEOUT);
        if (mine !== turn) return;
        smart = a;
      } catch (e) { if (mine === turn) smartFailed = true; tell("warn", e.row); }
      if (mine === turn && !released) draw();
    }, now ? 0 : SMART_WAIT));
    draw();
  }

  function loadStart() {
    if (start) return;
    start = { items: [] };
    // Best sellers are an extra: without them the panel still searches, and they are asked for again when it opens next.
    getTwice("start", {}, () => true).then((a) => { start = a; if (opened) draw(); }, (e) => { start = null; tell("warn", e.row); });
  }

  // ---- drawing
  const h = (tag, props, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props ?? {})) if (v !== undefined && v !== null) k.startsWith("on") ? e.addEventListener(k.slice(2), v) : k === "class" ? (e.className = v) : e.setAttribute(k, v);
    e.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false));
    return e;
  };
  const ICONS = { search: ["M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13Z", "M15.5 15.5 21 21"], x: ["M5 5l14 14M19 5 5 19"] };
  const icon = (name, size) => {
    const ns = "http://www.w3.org/2000/svg", s = document.createElementNS(ns, "svg");
    for (const [k, v] of Object.entries({ viewBox: "0 0 24 24", width: size, height: size, fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "round", "aria-hidden": "true" })) s.setAttribute(k, v);
    for (const d of ICONS[name]) { const p = document.createElementNS(ns, "path"); p.setAttribute("d", d); s.append(p); }
    return s;
  };
  const money = (p) => {
    const m = /^([\d.,]+)\s*([A-Z]{3})?/.exec(p ?? "");
    if (!m) return p ?? "";
    return `${Number(m[1].replace(",", ".")).toLocaleString("uk-UA", { maximumFractionDigits: 2 })} ${config.currency}`;
  };
  // A size in brackets stays on one line.
  const title = (t) => t.replace(/\([^)]*\)/g, (s) => s.replaceAll(" ", "\u00a0")).replace(/\s*\(\)\s*$/, "");
  const price = (p) => h("span", { class: "price" }, money(p.price), p.oldPrice ? h("s", {}, money(p.oldPrice)) : null);
  const picture = (src) => h("img", { src, alt: "", loading: "lazy", decoding: "async" });
  // A product that stays on screen keeps its element, so its photo does not blink when the answer changes.
  const cards = new Map();
  const card = (p) => {
    if (!cards.has(p.id)) cards.set(p.id, h("a", { class: p.soldOut ? "card out" : "card", href: address(p.url) }, h("span", { class: "photo" }, picture(p.image), p.soldOut ? h("span", { class: "sold" }, T.soldOut) : null), h("span", { class: "name" }, title(p.title)), price(p)));
    return cards.get(p.id);
  };
  const grid = (items) => h("div", { class: "grid" }, items.map(card));
  const head = (t) => h("h2", { class: "head" }, t);
  const big = (t, sub) => h("div", { class: "big" }, h("h2", {}, t), sub ? h("p", {}, sub) : null);
  const group = (t, body) => h("div", { class: "group" }, head(t), body);
  const mark = (w) => {
    const last = query.split(/\s+/).pop().toLowerCase(), at = last ? w.toLowerCase().indexOf(last) : -1;
    return at < 0 ? [w] : [w.slice(0, at), h("b", {}, w.slice(at, at + last.length)), w.slice(at + last.length)];
  };
  const use = (w) => () => { setText(w); ask(w, true); };
  const wordList = (list) => h("div", { class: "words" }, list.map((w) => h("button", { type: "button", onclick: use(w) }, icon("search", 15), h("span", {}, mark(w)))));
  const chips = (list) => h("div", { class: "chips" }, list.map(([t, act, on]) => h("button", { type: "button", onclick: act, class: on ? "on" : null, ...(on === undefined ? {} : { "aria-pressed": String(on) }) }, t)));
  const top = (p) => (p.category ?? "").split(" > ")[0];
  const categoriesOf = (items) => {
    const n = new Map();
    for (const p of items) n.set(top(p), (n.get(top(p)) ?? 0) + 1);
    return config.categories.filter((c) => n.has(c.name)).sort((a, b) => n.get(b.name) - n.get(a.name)).slice(0, 4);
  };
  const categoryList = (list) => h("div", { class: "cats" }, list.map((c) => h("a", { href: address(c.url) }, c.image ? picture(c.image) : null, h("span", {}, say(c.title)))));
  const buttons = () => config.empty.buttons.length ? h("div", { class: "buttons" }, config.empty.buttons.map((b, i) => h("a", { class: i ? "button" : "button main", href: b.url, target: "_blank", rel: "noopener" }, say(b.text)))) : null;

  /** What to show now: { left, right, items } for both layouts. */
  function view() {
    const phone = opened === "phone", defaults = config.categories.slice(0, 4), hits = start?.items ?? [];
    // One or two letters that find nothing yet leave the first screen as it is, instead of an empty one.
    if (!query || (query.length < 3 && !smart && !live?.items.length && !live?.suggest?.length)) {
      const popular = say(config.popular) || [];
      return {
        left: [popular.length ? group(T.popular, wordList(popular)) : null, defaults.length ? group(T.categories, categoryList(defaults)) : null],
        right: [phone && popular.length ? [head(T.popular), h("div", { class: "popular" }, chips(popular.map((w) => [w, use(w)])))] : null, hits.length ? [head(T.hits), grid(hits)] : null],
      };
    }
    const settled = smart || smartFailed;
    let exact = smart?.exact ?? [], similar = smart?.similar ?? [];
    // The model did not answer: words are what we have.
    if (!exact.length && !similar.length && (!settled || smartFailed)) exact = live?.items ?? [];
    const all = exact.length ? exact : similar, cats = categoriesOf(all);
    const hints = settled ? [] : live?.suggest ?? [];
    const left = [hints.length ? group(T.hints, wordList(hints)) : null, group(T.categories, categoryList(cats.length ? cats : defaults))];
    const right = [];
    // One row of buttons above the products all the time, so that they do not move when the answer comes.
    if (phone && hints.length) right.push(chips(hints.map((w) => [w, use(w)])));
    else if (phone && exact.length && cats.length) right.push(chips([[T.all, () => { only = null; draw(); }, !only], ...cats.map((c) => [say(c.title), () => { only = c.name; draw(); }, only === c.name])]));
    const shown = only ? all.filter((p) => top(p) === only) : all;
    if (exact.length) {
      if (!phone) right.push(head(T.products));
      // Too little of it can be bought: what is similar is shown at once.
      const few = exact.filter((p) => !p.soldOut).length < 4;
      right.push(grid(more || only || few ? shown : shown.slice(0, SHOWN)));
      if (settled && !only && (similar.length || exact.length > SHOWN)) right.push(more || few ? (similar.length ? [head(T.similar), grid(similar)] : null) : h("div", { class: "center" }, h("button", { type: "button", class: "button", onclick: () => { more = true; draw(); } }, T.more)));
    } else if (similar.length) right.push(big(T.noExact(query), T.similar), grid(shown));
    else if (!settled && query.length > 2) right.push(h("p", { class: "wait" }, T.wait));
    else if (settled) right.push(big(T.nothing(query), say(config.empty.text)), buttons(), hits.length ? [head(T.hits), grid(hits.slice(0, 4))] : null);
    return { left, right, count: settled ? exact.length + similar.length : undefined };
  }

  const CSS = `
:host{all:initial}
*{box-sizing:border-box;margin:0}
.shade{position:fixed;left:0;right:0;bottom:0;background:rgba(0,0,0,.38)}
.panel{position:fixed;display:flex;gap:28px;padding:20px;background:#fff;color:var(--ink);border-radius:0 0 var(--r) var(--r);box-shadow:0 12px 28px rgba(0,0,0,.18);overflow:auto;overscroll-behavior:contain;font:400 14px/18px var(--font)}
.left{flex:none;width:184px;display:flex;flex-direction:column;gap:20px}
.right{flex:1;min-width:0;display:flex;flex-direction:column;gap:16px}
.group{display:flex;flex-direction:column;gap:6px}
a,button{color:inherit;font:inherit;text-decoration:none;cursor:pointer}
a:hover .name,.cats a:hover span,.words button:hover span{text-decoration:underline;text-underline-offset:2px}
a:focus-visible,button:focus-visible{outline:2px solid var(--ink);outline-offset:2px;border-radius:2px}
.head{font-size:13px;line-height:18px;font-weight:700;color:var(--mute)}
.big h2{font-size:17px;line-height:24px;font-weight:700;overflow-wrap:anywhere}.big p,.wait{margin-top:4px;line-height:20px;color:var(--mute)}
.words button{display:flex;align-items:center;gap:10px;width:100%;min-height:36px;padding:0;border:0;background:none;text-align:left}.words svg{flex:none;color:var(--mute)}
.cats a{display:flex;align-items:center;gap:10px;min-height:44px}.cats img{width:32px;height:32px;object-fit:contain}
.grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px 12px}
.card{display:flex;flex-direction:column;gap:8px;min-width:0}
.photo{position:relative;display:block;border:1px solid var(--line);border-radius:var(--r);overflow:hidden}.photo img{display:block;width:100%;aspect-ratio:1;object-fit:cover}
.out .photo img{opacity:.45}.out .name,.out .price{color:var(--mute)}
.sold{position:absolute;left:8px;bottom:8px;max-width:calc(100% - 16px);padding:3px 8px;background:#fff;border:1px solid #d6d6d6;border-radius:var(--r);font-size:12px;line-height:16px;color:var(--ink)}
.card .name{font-size:13px;line-height:17px;overflow-wrap:anywhere}
.price{display:flex;align-items:baseline;gap:6px;font-size:15px;font-weight:700;color:#000;white-space:nowrap}.price s{font-size:12px;font-weight:400;color:var(--mute)}
.chips{display:flex;flex-wrap:wrap;gap:8px}.chips button{min-height:44px;padding:0 16px;background:#fff;border:1px solid #d6d6d6;border-radius:var(--r)}.chips .on{font-weight:700;background:var(--soft);border-color:var(--accent)}
.center{display:flex;justify-content:center}.buttons{display:flex;gap:8px}
.button{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:0 20px;font-weight:700;background:#fff;border:1px solid #c9c9c9;border-radius:var(--r)}.main{background:var(--button);border-color:var(--button)}
.phone{position:fixed;inset:0;height:100dvh;display:flex;flex-direction:column;background:#fff;color:var(--ink);font:400 14px/18px var(--font)}
.bar{flex:none;height:60px;padding:0 4px 0 16px;display:flex;align-items:center;gap:10px;border-bottom:1px solid var(--line)}
.bar input{flex:1;min-width:0;height:48px;border:0;outline:0;background:none;color:inherit;font:400 16px var(--font)}
.bar button{min-height:44px;padding:0 12px;border:0;background:none}.bar .x{min-width:44px;padding:0;display:grid;place-items:center;color:var(--mute)}
.phone .right{overflow:auto;overscroll-behavior:contain;padding:16px}.phone .grid{grid-template-columns:repeat(auto-fill,minmax(min(160px,44%),1fr))}.phone .buttons{flex-direction:column}
.phone .chips{flex:none;flex-wrap:nowrap;overflow-x:auto;margin:0 -16px;padding:0 16px;scrollbar-width:none}.phone .chips button{flex:none}.phone .popular .chips{flex-wrap:wrap;margin:0;padding:0}
.status{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
[hidden]{display:none!important}`;
  const host = document.createElement("div"), root = host.attachShadow({ mode: "open" });
  host.id = "smart-search";
  const left = h("div", { class: "left" }), right = h("div", { class: "right" }), status = h("div", { class: "status", role: "status" });
  const shade = h("div", { class: "shade", onclick: () => close() }), panel = h("section", { class: "panel", "aria-label": T.panel }, left, right);
  const own = h("input", { type: "text", enterkeyhint: "search", placeholder: T.field, "aria-label": T.field, autocomplete: "off", maxlength: "80", oninput: () => ask(own.value.trim()), onkeydown: (e) => { if (e.key === "Enter") { e.preventDefault(); ask(own.value.trim(), true); own.blur(); } } });
  const wipe = h("button", { type: "button", class: "x", "aria-label": T.clear, onclick: () => { setText(""); ask(""); own.focus(); } }, icon("x", 14));
  const phoneBody = h("div", { class: "right" });
  const phone = h("section", { class: "phone", role: "dialog", "aria-modal": "true", "aria-label": T.panel }, h("div", { class: "bar" }, icon("search", 18), own, wipe, h("button", { type: "button", onclick: () => close() }, T.close)), phoneBody);
  root.append(h("style", {}, CSS), shade, panel, phone, status);

  function setText(t) { if (opened === "phone") own.value = t; else if (field) field.value = t; }

  /** An error of ours while drawing must not leave a visitor with an empty panel. */
  function draw() {
    try { paint(); } catch (e) { release({ step: "draw", why: "draw", detail: e instanceof Error ? e.name : "" }); throw e; }
  }

  function paint() {
    if (!opened) return;
    const v = view(), full = opened === "phone";
    shade.hidden = panel.hidden = full;
    phone.hidden = !full;
    wipe.hidden = !own.value;
    const flat = (x) => x.flat(3).filter(Boolean);
    if (full) phoneBody.replaceChildren(...flat(v.right));
    else { left.replaceChildren(...flat(v.left)); right.replaceChildren(...flat(v.right)); place(); }
    if (v.count !== undefined) status.textContent = T.found(v.count);
  }

  function place() {
    if (opened !== "desk" || !field) return;
    const f = field.getBoundingClientRect(), bar = (field.closest(config.header) ?? field).getBoundingClientRect();
    const w = Math.min(config.width, innerWidth - 24), y = Math.max(0, bar.bottom);
    shade.style.top = `${y}px`;
    Object.assign(panel.style, { top: `${y}px`, width: `${w}px`, left: `${Math.max(12, Math.min(f.left, document.documentElement.clientWidth - w - 12))}px`, maxHeight: `${innerHeight - y - 12}px` });
  }

  function open(kind, input) {
    if (released || opened === kind) return;
    opened = kind;
    if (!told) { told = true; tell("open"); }
    field = input ?? field;
    if (!host.isConnected) document.body.append(host);
    for (const [k, v] of Object.entries({ "--ink": theme.ink, "--mute": theme.mute, "--line": theme.line, "--accent": theme.accent, "--soft": theme.soft, "--button": theme.button, "--r": `${theme.radius}px`, "--font": getComputedStyle(document.body).fontFamily })) host.style.setProperty(k, v);
    // Under the header on a computer, over everything on a phone.
    host.style.position = "relative";
    host.style.zIndex = kind === "phone" ? "2147483000" : String(config.z);
    host.hidden = false;
    if (kind === "phone") {
      scrollBefore = document.documentElement.style.overflow;
      document.documentElement.style.overflow = "hidden";
      phone.hidden = false;
      own.value = "";
      own.focus();
      ask("");
    } else ask(field.value.trim());
  }

  function close() {
    if (!opened) return;
    if (opened === "phone") document.documentElement.style.overflow = scrollBefore;
    opened = null;
    turn++;
    timers.forEach(clearTimeout);
    host.hidden = true;
  }

  // ---- the store's own field
  let lastOpener = null, told = false;
  const at = (e, list) => { const t = e.composedPath()[0]; return t instanceof Element ? list.map((s) => t.closest(s)).find(Boolean) : null; };
  const mine = (e) => e.composedPath().includes(host);

  // Listening on the window in the capture phase, before any handler of the store; its own search then never hears the field.
  for (const type of ["focusin", "focus", "input", "keydown", "keyup", "keypress", "change", "paste", "search", "click"]) {
    window.addEventListener(type, (e) => {
      if (released || mine(e)) return;
      const f = at(e, config.fields);
      if (!f) return;
      e.stopImmediatePropagation();
      if (type === "keydown") {
        if (e.key === "Escape") { close(); f.blur(); }
        else if (e.key === "Enter") { e.preventDefault(); if (f.value.trim()) { open("desk", f); ask(f.value.trim(), true); } }
        else if (e.key === "ArrowDown") { const a = panel.querySelector(".right a, .right button"); if (opened && a) { e.preventDefault(); a.focus(); } }
      } else if (type === "input") { if (opened) ask(f.value.trim()); else open("desk", f); }
      else if (type === "focusin" || type === "click") open("desk", f);
    }, true);
  }
  window.addEventListener("submit", (e) => {
    const f = !released && e.target instanceof Element && config.fields.map((s) => e.target.querySelector(s)).find(Boolean);
    if (!f) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    open("desk", f);
    if (f.value.trim()) ask(f.value.trim(), true);
  }, true);
  window.addEventListener("click", (e) => {
    const o = !released && !mine(e) && at(e, config.openers);
    if (!o) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    lastOpener = o;
    open("phone");
  }, true);

  window.addEventListener("pointerdown", (e) => { if (opened === "desk" && !mine(e) && !at(e, config.fields)) close(); }, true);
  window.addEventListener("focusin", (e) => { if (opened === "desk" && !mine(e) && !at(e, config.fields)) close(); }, true);
  window.addEventListener("scroll", place, { passive: true });
  window.addEventListener("resize", place);
  host.addEventListener("keydown", (e) => {
    // Keys pressed in our panel are not the store's business.
    e.stopPropagation();
    if (e.key === "Escape") { const f = field, desk = opened === "desk"; close(); if (desk) { f?.focus(); close(); } return; }
    if (opened !== "desk" || !/^Arrow/.test(e.key)) return;
    const all = [...panel.querySelectorAll(".right a, .right button")], i = all.indexOf(root.activeElement);
    if (i < 0) return;
    e.preventDefault();
    const next = i + { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 4, ArrowUp: -4 }[e.key];
    if (next < 0) field?.focus(); else all[Math.min(next, all.length - 1)].focus();
  });
  // Set last: the loader takes a script that stopped half way for a failure.
  boot.ready = true;
})();
