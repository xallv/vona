export const YM = "Яндекс Музыка";
const base = "https://music.yandex.ru";
const numeric = (n) => /^[1-9]\d{0,14}$/.test(String(n));
export function parseYandex(path) {
  const m = path.match(/^\/album\/(\d+)(?:\/track\/(\d+))?$/);
  if (m)
    return {
      source: YM,
      url: base + path,
      album: m[1],
      track: m[2],
      id: m[2] ? m[2] + "/" + m[1] : undefined,
    };
  const single = path.match(/^\/track\/(\d+)$/);
  if (single) return { source: YM, url: base + path, track: single[1] };
  const list = path.match(
    /^\/playlists\/((?:[a-z]{2}\.)?[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i,
  );
  if (list) return { source: YM, url: base + path, uuid: list[1] };
  const old = path.match(/^\/users\/([\w.@-]{1,128})\/playlists\/(\d+)$/);
  if (old) return { source: YM, url: base + path, owner: old[1], kind: old[2] };
  throw Error(
    "Вставь ссылку Яндекс Музыки на трек, альбом или открытый плейлист",
  );
}
export function normalize(raw, album) {
  const t = raw?.track || raw;
  const id = typeof t === "object" ? (t?.id ?? t?.trackId) : t;
  const albumId = t?.albums?.[0]?.id ?? t?.albumId ?? raw?.albumId ?? album;
  if (!numeric(id) || !numeric(albumId)) return null;
  const cover = t.coverUri || t.albums?.[0]?.coverUri || "";
  const artists = Array.isArray(t.artists)
    ? t.artists
        .map((a) => a?.name || a)
        .filter((a) => typeof a === "string")
        .join(", ")
    : null;
  return {
    source: YM,
    id: id + "/" + albumId,
    url: base + "/album/" + albumId + "/track/" + id,
    title: String(t.title || "Трек " + id),
    artist: artists || String(t.artist || YM),
    album: String(t.albums?.[0]?.title || ""),
    duration: Math.round((Number(t.durationMs) || 0) / 1000),
    cover: /^(?:https:\/\/)?avatars\.yandex\.(?:net|ru)\//.test(cover)
      ? "https://" + cover.replace(/^https:\/\//, "").replace("%%", "400x400")
      : undefined,
  };
}
// Read serialized Next.js data only. Saved pages are never evaluated.
function embedded(html) {
  const fragments = [];
  for (const m of html.matchAll(
    /self\.__next_f\.push\(\[\s*1\s*,\s*("(?:[^"\\]|\\.)*")\s*\]\)/g,
  )) {
    try {
      fragments.push(JSON.parse(m[1]));
    } catch {}
  }
  const result = {};
  for (const text of [fragments.join(""), html]) {
    for (const m of text.matchAll(
      /"(preloadedPlaylistByUuid|preloadedPlaylist|preloadedAlbum|preloadedTrack)"\s*:\s*(?=\{)/g,
    )) {
      const start = m.index + m[0].length;
      let n = 0,
        quote = false;
      for (let i = start; i < text.length; i++) {
        const c = text[i];
        if (quote && c === "\\") {
          i++;
          continue;
        }
        if (c === '"') quote = !quote;
        if (quote) continue;
        if (c === "{") n++;
        if (c === "}" && --n === 0) {
          try {
            result[m[1]] = JSON.parse(text.slice(start, i + 1));
          } catch {}
          break;
        }
      }
    }
    if (Object.keys(result).length) break;
  }
  return result;
}
export function readYandex(text, info = {}) {
  let data;
  if (/^\s*[\[{]/.test(text)) {
    const doc = JSON.parse(text);
    data = doc?.result ?? doc;
  } else {
    const dataMap = embedded(text);
    data = info.track
      ? dataMap.preloadedTrack
      : dataMap.preloadedPlaylistByUuid ||
        dataMap.preloadedPlaylist ||
        dataMap.preloadedAlbum;
    if (
      !data &&
      /недоступна в вашем регионе|not available in your (region|country)/i.test(
        text,
      )
    )
      throw Error(
        "Яндекс Музыка недоступна в этом регионе. Если у тебя есть сохранённый список, выбери HTML или JSON ниже.",
      );
    if (!data && !info.track) {
      const tracks = Array.from(
        text.matchAll(
          /href=["'](?:https:\/\/music\.yandex\.(?:ru|kz|by|com))?\/album\/(\d+)\/track\/(\d+)[^"']*["'][^>]*>([^<]*)/gi,
        ),
        (m) => ({ id: m[2], albumId: m[1], title: m[3]?.trim() }),
      );
      if (tracks.length) data = { tracks, partial: true };
    }
  }
  if (!data) return null;
  const entries = Array.isArray(data)
    ? data
    : info.track
      ? [data]
      : data.tracks || data.volumes?.flat() || data.likes?.tracks || [];
  if (!Array.isArray(entries) || !entries.length) return null;
  const name = String(
    data.title ||
      info.name ||
      (info.uuid?.startsWith("lk.") ? "Лайки Яндекс Музыки" : YM),
  );
  const tracks = entries
    .map((t) =>
      normalize(
        t,
        info.album || data.albumId || (data.volumes ? data.id : null),
      ),
    )
    .filter(Boolean);
  const unique = [...new Map(tracks.map((t) => [t.url, t])).values()];
  if (!unique.length) return null;
  return {
    tracks: unique,
    name,
    expected: Number(data.trackCount) || entries.length,
    partial: !!data.partial,
    uuid: data.playlistUuid,
  };
}
export async function savedYandex(file) {
  if (file.size > 50000000) throw Error("Файл больше 50 МБ");
  const result = readYandex(await file.text(), {
    name: file.name.replace(/\.[^.]+$/, ""),
  });
  if (!result)
    throw Error(
      "Не нашёл список треков. Нужна сохранённая страница или JSON с ID треков и альбомов.",
    );
  const { tracks, name, uuid, expected, partial } = result;
  let url;
  if (uuid)
    try {
      url = parseYandex("/playlists/" + uuid).url;
    } catch {}
  const notes = [];
  if (partial || tracks.length < expected)
    notes.push(
      "Из файла прочитано уникальных треков — " +
        tracks.length +
        ". Список может быть неполным.",
    );
  return {
    items: tracks,
    groups: [
      {
        url: url || "local:" + encodeURIComponent(name),
        name,
        ids: tracks.map((t) => t.url),
        local: !url,
      },
    ],
    notes,
  };
}
