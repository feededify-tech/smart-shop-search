// Small things one process keeps for itself: answers of the day and the limits per visitor.
/** Answers, the longest unused one leaves first. */
export function cache(size = 5000, keep = 86_400_000) {
  const m = new Map();
  return {
    get(k) {
      const x = m.get(k);
      if (!x) return null;
      m.delete(k);
      if (Date.now() - x.at > keep) return null;
      m.set(k, x);
      return x.value;
    },
    set(k, value) { m.delete(k); m.set(k, { at: Date.now(), value }); if (m.size > size) m.delete(m.keys().next().value); },
  };
}

/** `most`: requests a minute by kind. */
export function limiter(most) {
  let seen = new Map(), minute = 0;
  return (kind, who) => {
    const now = Math.floor(Date.now() / 60_000);
    if (now !== minute) { minute = now; seen = new Map(); }
    const k = `${kind}:${who}`, n = (seen.get(k) ?? 0) + 1;
    seen.set(k, n);
    return n <= most[kind];
  };
}
