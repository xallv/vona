import { setTimeout as delay } from "node:timers/promises";
const enc = encodeURIComponent;
import { parseYandex, readYandex, normalize, YM } from "./yandex.js";
const bad = "Вставь ссылку на SoundCloud или Яндекс Музыку";
export function parse(input) {
  let u;
  try {
    u = new URL(input);
  } catch {
    throw Error(bad);
  }
  const h = u.hostname.replace(/^(www|m)\./, ""),
    p = u.pathname.replace(/\/+$/, "");
  if (!/^https?:$/.test(u.protocol) || u.username || u.password || u.port)
    throw Error(bad);
  if (h === "soundcloud.com" && /^\/[\w-]+\/sets\/[\w-]+$/.test(p))
    return {
      source: "SoundCloud",
      set: true,
      url: "https://soundcloud.com" + p,
    };
  if (
    h === "soundcloud.com" &&
    /^\/[\w-]+(?:\/[\w-]+)?$/.test(p) &&
    !/^\/(you|discover|search)\b/.test(p)
  ) {
    return {
      source: "SoundCloud",
      url: "https://soundcloud.com" + p,
      likes: p.endsWith("/likes") || p.split("/").length === 2,
    };
  }
  if (h === "on.soundcloud.com" && /^\/[\w-]+$/.test(p))
    return { short: true, url: "https://on.soundcloud.com" + p };
  if (/^music\.yandex\.(ru|com|kz|by|uz|am|kg|az|md|tj|ge|com\.tr)$/.test(h))
    return parseYandex(p);
  throw Error(bad);
}
async function request(url, redirect = "follow", timeout = 18000) {
  const r = await fetch(url, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/133.0.0.0 Safari/537.36",
    },
    signal: AbortSignal.timeout(timeout),
    redirect,
  });
  if (!r.ok && redirect !== "manual")
    throw Error("Сервис ответил HTTP " + r.status);
  return r;
}
export async function hydration(url) {
  const html = await (await request(url)).text();
  const raw = html.match(
    /window\.__sc_hydration\s*=\s*(\[.*?\]);\s*<\/script>/s,
  );
  if (!raw) throw Error("SoundCloud не вернул данные страницы");
  const a = JSON.parse(raw[1]);
  return (k) => a.find((i) => i.hydratable === k)?.data;
}
export function song(t) {
  let artist = t.publisher_metadata?.artist || t.user?.username || "SoundCloud",
    title = t.title || "Без названия";
  if (title.includes(" - ")) {
    let [a, ...rest] = title.split(" - ");
    artist = a;
    title = rest.join(" - ");
  }
  return {
    source: "SoundCloud",
    url: t.permalink_url,
    album: t.publisher_metadata?.album_title || "",
    added: t.likedAt || null,
    title,
    artist,
    cover: (t.artwork_url || t.user?.avatar_url || "").replace(
      "-large.",
      "-t500x500.",
    ),
    duration: Math.round(t.duration / 1000),
  };
}
export async function* pages(first, read) {
  const seen = new Set();
  for (let next = first; next;) {
    if (seen.has(next) || !next.startsWith("https://api-v2.soundcloud.com/"))
      throw Error("Некорректное продолжение списка");
    seen.add(next);
    const data = await read(next);
    if (!Array.isArray(data.collection))
      throw Error("Не удалось прочитать страницу лайков");
    yield data.collection
      .map((x) => x.track && { ...x.track, likedAt: x.created_at })
      .filter((t) => t?.permalink_url)
      .map(song);
    next = data.next_href;
  }
}
export async function* resolve(input, report = () => {}) {
  let t = parse(input);
  if (t.short) {
    const r = await request(t.url, "manual");
    t = parse(r.headers.get("location"));
    if (t.source !== "SoundCloud") throw Error(bad);
  }
  if (t.source === "SoundCloud") {
    const get = await hydration(t.url);
    if (t.set) {
      const set = get("playlist") || get("system-playlist");
      if (!set?.tracks?.length) throw Error("Плейлист пуст или закрыт");
      report(set.track_count || set.tracks.length, {
        name: set.title,
        cover: set.artwork_url,
        url: t.url,
      });
      for (let i = 0; i < set.tracks.length; i += 40) {
        const part = set.tracks.slice(i, i + 40),
          ids = part.filter((x) => !x.permalink_url).map((x) => x.id);
        const records = ids.length
          ? await scRead(
              "https://api-v2.soundcloud.com/tracks?ids=" + ids.join(","),
              get("apiClient")?.id,
            )
          : [];
        const byId = new Map(records.map((r) => [r.id, r]));
        yield part
          .map((x) => byId.get(x.id) || x)
          .filter((x) => x.permalink_url)
          .map(song);
      }
      return;
    }
    if (!t.likes) {
      const track = get("sound");
      if (!track?.permalink_url) throw Error("Трек недоступен");
      yield [song(track)];
      return;
    }
    const uid = get("user")?.id,
      client = get("apiClient")?.id;
    if (!uid || !client) throw Error("Не удалось загрузить публичный профиль");
    report(get("user").likes_count, {
      name: get("user").username + " — Лайки",
      url: get("user").permalink_url + "/likes",
      cover: get("user").avatar_url?.replace("-large.", "-t500x500."),
    });
    yield* pages(
      "https://api-v2.soundcloud.com/users/" + uid + "/likes?limit=50",
      (next) => scRead(next, client),
    );
    return;
  }
  yield* resolveYandex(t, report);
}
async function scRead(next, client) {
  const u = new URL(next);
  u.searchParams.set("client_id", client);
  for (let i = 0; i < 3; i++) {
    await delay([150, 900, 2600][i]);
    try {
      return await (await request(u)).json();
    } catch (e) {
      if (i === 2 || /HTTP 4(?!29)/.test(e.message)) throw e;
    }
  }
}
async function catalog(path) {
  const r = await fetch("https://api.music.yandex.net/" + path, {
    signal: AbortSignal.timeout(9000),
  });
  if (r.status === 451) throw Error("Яндекс Музыка недоступна в этом регионе.");
  if (!r.ok)
    throw Error(
      "Яндекс не открыл список. Проверь доступ по ссылке (HTTP " +
        r.status +
        ").",
    );
  return (await r.json()).result;
}
async function* resolveYandex(info, report) {
  let result;
  if (info.uuid) {
    try {
      const data = await catalog("playlist/" + info.uuid);
      if (data) result = readYandex(JSON.stringify(data), info);
    } catch {
      /* A shared page may still contain the full list. */
    }
  }
  if (!result) {
    const html = await (await request(info.url)).text();
    if (/captcha|подтвердите, что вы не робот/i.test(html.slice(0, 1200)))
      throw Error(
        "Яндекс запросил проверку в браузере. Воспользуйся импортом из файла.",
      );
    result = readYandex(html, info);
  }
  if (!result && !info.uuid) {
    let data;
    if (info.owner)
      data = await catalog(
        "users/" +
          encodeURIComponent(info.owner) +
          "/playlists/" +
          info.kind +
          "?rich-tracks=true",
      );
    else if (info.track) data = await catalog("tracks/" + info.track);
    else data = await catalog("albums/" + info.album + "/with-tracks");
    if (data) result = readYandex(JSON.stringify(data), info);
  }
  if (!result)
    throw Error(
      "Яндекс не вернул треки. Проверь, что плейлист открыт для всех, или выбери файл HTML / JSON.",
    );
  if (!info.track)
    report(result.expected, {
      name: result.name,
      url: info.url,
      limited: result.partial,
    });
  let rich = true;
  for (let i = 0; i < result.tracks.length; i += 50) {
    const part = result.tracks.slice(i, i + 50);
    const missing = part.filter((t) => t.artist === YM);
    if (rich && missing.length) {
      try {
        const rows = await catalog(
          "tracks?track-ids=" +
            missing.map((x) => x.id.split("/")[0]).join(","),
        );
        const lookup = new Map(rows.map((t) => [String(t.id), t]));
        for (const t of missing) {
          const meta = normalize(
            lookup.get(t.id.split("/")[0]),
            t.id.split("/")[1],
          );
          if (meta) Object.assign(t, meta, { url: t.url, id: t.id });
        }
      } catch {
        rich = false;
      }
    }
    yield part;
  }
}
export async function search(query) {
  const get = await hydration("https://soundcloud.com/tycho");
  const key = get("apiClient")?.id;
  if (!key) throw Error("SoundCloud недоступен");
  const data = await (
    await request(
      "https://api-v2.soundcloud.com/search/tracks?q=" +
        enc(query) +
        "&limit=12&client_id=" +
        key,
    )
  ).json();
  return data.collection
    .filter(
      (t) =>
        t.embeddable_by === "all" &&
        !["BLOCK", "SNIP"].includes(t.policy) &&
        t.streamable !== false,
    )
    .map(song);
}
export async function lyrics({ title, artist, duration }) {
  const params = new URLSearchParams({
    track_name: title,
    artist_name: artist,
  });
  const data = await (
    await request("https://lrclib.net/api/search?" + params, "follow", 5500)
  ).json();
  const score = (t) =>
    Math.abs((duration || t.duration) - t.duration) + (t.syncedLyrics ? 0 : 4);
  return (
    data
      .filter((t) => t.syncedLyrics || t.plainLyrics)
      .sort((a, b) => score(a) - score(b))[0] || {}
  );
}
