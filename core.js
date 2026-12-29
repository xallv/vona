export function shuffle(items, rng = Math.random) {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
export function lrc(raw) {
  return raw
    .split("\n")
    .flatMap((line) =>
      Array.from(line.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g), (m) => ({
        time: +m[1] * 60 + +m[2],
        text: line.replace(/\[[^\]]*\]/g, "").trim(),
      })),
    )
    .filter((l) => l.text)
    .sort((a, b) => a.time - b.time);
}
export function active(lines, time) {
  let a = 0,
    b = lines.length;
  while (a < b) {
    const m = (a + b) >> 1;
    if (lines[m].time <= time) a = m + 1;
    else b = m;
  }
  return a - 1;
}
