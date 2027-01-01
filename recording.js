import { post } from "./storage.js";

const clean = (value) =>
  String(value || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const parts = (artist) =>
  String(artist || "")
    .split(/\s*(?:,|&|;|\bfeat\.?\s|\bft\.?\s)\s*/i)
    .map(clean)
    .filter(Boolean);
const title = (text) =>
  clean(
    text
      .replace(/[\[(]?(?:feat|ft)\.?\s+[^)\]]+[)\]]?/gi, "")
      .replace(/\b(?:official audio|official video)\b/gi, ""),
  );
export function match(track, candidates) {
  const artists = parts(track.artist),
    target = title(track.title);
  if (!target || !artists.length) return null;
  let best = null,
    score = -Infinity;
  for (const item of candidates) {
    if (!["SoundCloud", "YouTube Music"].includes(item.source) || !item.url)
      continue;
    const split = item.title.split(/\s+[—–-]\s+/);
    const names = parts(
      item.artist + (split.length === 2 ? ", " + split[0] : ""),
    );
    if (
      title(item.title) !== target &&
      !(split.length === 2 && title(split[1]) === target)
    )
      continue;
    const hits = artists.filter((a) => names.includes(a)).length;
    if (!hits) continue;
    const delta =
      track.duration && item.duration
        ? Math.abs(track.duration - item.duration)
        : null;
    if (delta !== null && delta > Math.min(7, track.duration * 0.05)) continue;
    const rank = hits * 2 - (delta ?? 6);
    if (rank > score) {
      best = item;
      score = rank;
    }
  }
  return best;
}
const matches = new Map();
const pending = new Map();
export const preferred = () =>
  localStorage.audioPreference === "YouTube Music"
    ? "YouTube Music"
    : "SoundCloud";
export async function findRecording(track, source = preferred()) {
  const key = JSON.stringify([
    source,
    track.url,
    track.artist,
    track.title,
    track.duration,
  ]);
  if (matches.has(key)) return { recording: matches.get(key) };
  if (!pending.has(key)) {
    pending.set(
      key,
      versions(track, source)
        .then((rows) => {
          const recording = match(track, rows);
          if (recording) matches.set(key, recording);
          return { recording, rows };
        })
        .finally(() => pending.delete(key)),
    );
  }
  return pending.get(key);
}
export async function versions(
  track,
  source,
  query,
  signal = AbortSignal.timeout(14000),
) {
  const artist = track.artist.split(/[,;&]/)[0].trim();
  const response = await post(
    "search",
    { source, query: query || artist + " " + track.title },
    signal,
  );
  const rows = await response.json();
  if (!Array.isArray(rows)) throw Error(rows.error || "Поиск недоступен");
  return rows;
}

export function backup(track, rows, tried) {
  if (!track.duration) return null;
  return match(
    track,
    rows.filter(
      (item) =>
        item.duration > 0 &&
        !item.preview &&
        !tried.has(item.url) &&
        (parts(item.artist)[0] === parts(track.artist)[0] ||
          clean(item.title.split(/\s+[—–-]\s+/)[0]) ===
            parts(track.artist)[0]) &&
        (!item.id || !tried.has(item.id)) &&
        (item.source !== "YouTube Music" || /^[\w-]{11}$/.test(item.id)),
    ),
  );
}
