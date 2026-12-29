import { post } from "./storage.js";
import { lrc } from "./core.js";
const pending = new Map(),
  memory = new Map();
const day = 86400000;
export const lyricsKey = (t) =>
  JSON.stringify([
    t.artist.trim().toLowerCase(),
    t.title.trim().toLowerCase(),
    Math.round(t.duration || 0),
  ]);
export function peekLyrics(t) {
  const k = lyricsKey(t),
    cached = memory.get(k);
  if (cached?.expires > Date.now()) return cached;
  memory.delete(k);
}
function remember(result) {
  memory.set(result.key, result);
  if (memory.size > 64) memory.delete(memory.keys().next().value);
  return result;
}
async function fetchLyrics(t, key) {
  let store, addr;
  try {
    store = await caches.open("vona-lyrics-v1");
    addr = "/cached-lyrics/" + encodeURIComponent(key);
    const cached = await store.match(addr);
    if (cached) {
      const value = await cached.json();
      if (value.expires > Date.now() && value.key === key)
        return remember(value);
    }
  } catch {
    store = null;
  }
  const { artist, title, duration } = t;
  const data = await (
    await post("lyrics", { artist, title, duration }, AbortSignal.timeout(7000))
  ).json();
  if (data.error) throw Error(data.error);
  const timed = lrc(data.syncedLyrics || "");
  const lines = timed.length
    ? timed
    : (data.plainLyrics || "")
        .split("\n")
        .filter(Boolean)
        .map((text) => ({ text }));
  const result = remember({
    key,
    lines,
    synced: !!timed.length,
    expires: Date.now() + (lines.length ? 7 * day : 600000),
  });
  if (store && lines.length) {
    store
      .put(addr, new Response(JSON.stringify(result)))
      .then(async () => {
        const keys = await store.keys();
        if (keys.length > 256)
          await Promise.all(
            keys.slice(0, keys.length - 256).map((k) => store.delete(k)),
          );
      })
      .catch(() => {});
  }
  return result;
}
export function lookupLyrics(t) {
  const k = lyricsKey(t),
    cached = peekLyrics(t);
  if (cached) return Promise.resolve(cached);
  if (!pending.has(k))
    pending.set(
      k,
      fetchLyrics(t, k)
        .catch(() => ({ key: k, err: true }))
        .finally(() => pending.delete(k)),
    );
  return pending.get(k);
}
