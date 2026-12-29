import { post } from "./storage.js";

const clean = (value) =>
  String(value || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const parts = (artist) =>
  artist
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
  const rows = await versions(track, source);
  const recording = match(track, rows);
  if (recording) matches.set(key, recording);
  return { recording, rows };
}
export async function versions(track, source, query) {
  const artist = track.artist.split(/[,;&]/)[0].trim();
  const response = await post(
    "search",
    { source, query: query || artist + " " + track.title },
    AbortSignal.timeout(14000),
  );
  const rows = await response.json();
  if (!Array.isArray(rows)) throw Error("search");
  return rows;
}
