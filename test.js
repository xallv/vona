import assert from "node:assert/strict";
import { shuffle, lrc, active } from "./core.js";
import { parse, pages, resolve } from "./sources.js";
const a = Array.from({ length: 10000 }, (_, i) => i);
for (let i = 0; i < 20; i++) {
  const b = shuffle(a);
  assert.deepEqual(
    b.slice().sort((x, y) => x - y),
    a,
  );
  assert.equal(b.length, 10000);
}
assert.equal(shuffle(a, () => 0)[9998], 9999);
let total = 0;
for await (const page of pages(
  "https://api-v2.soundcloud.com/0",
  async (url) => {
    const n = +url.split("/").pop();
    return {
      collection: Array.from({ length: 100 }, (_, j) => ({
        track: { title: "A - B", permalink_url: String(n * 100 + j) },
      })),
      next_href: n < 99 ? "https://api-v2.soundcloud.com/" + (n + 1) : null,
    };
  },
)) {
  total += page.length;
}
assert.equal(total, 10000);
assert.throws(() => parse("https://soundcloud.com.evil.org/test"));
assert.throws(() => parse("https://music.youtube.com/watch?v=abcdefghijk"));
assert.throws(() =>
  parse("https://open.spotify.com/intl-ru/track/0123456789012345678901"),
);
assert.equal(parse("https://music.yandex.ru/album/11/track/12").id, "12/11");
import { readYandex, savedYandex } from "./yandex.js";
const uuid = "lk.12345678-1234-1234-1234-123456789012";
const playlistUrl = "https://music.yandex.ru/playlists/" + uuid;
const info = parse(playlistUrl + "?ref_id=test&utm_medium=copy_link");
assert.equal(info.url, playlistUrl);
assert.equal(info.uuid, uuid);
assert.equal(parse("https://music.yandex.ru/users/test/playlists/3").kind, "3");
assert.throws(() =>
  parse("https://music.yandex.ru.evil.org/playlists/" + uuid),
);
assert.throws(
  () => readYandex("<h1>Яндекс Музыка недоступна в вашем регионе</h1>", info),
  /регионе/,
);
const fixture = {
  title: "Коллекция",
  playlistUuid: uuid,
  trackCount: 2,
  tracks: [
    { id: 7, albumId: 8 },
    {
      track: {
        id: 123,
        title: "Тест",
        artists: [{ name: "Исполнитель" }],
        albums: [{ id: 321 }],
        durationMs: 157000,
      },
    },
  ],
};
const serialized = JSON.stringify({ preloadedPlaylistByUuid: fixture });
const html = [serialized.slice(0, 49), serialized.slice(49)]
  .map(
    (str) =>
      "<script>self.__next_f.push([1," + JSON.stringify(str) + "])</script>",
  )
  .join("");
import { match } from "./recording.js";
const songInfo = {
  title: "Cadillac",
  artist: "MORGENSHTERN, Элджей",
  duration: 178,
};
const exact = {
  ...songInfo,
  source: "SoundCloud",
  url: "https://soundcloud.com/example/song",
};
const rejected = [
  { ...exact, title: "Cadillac (Remix)" },
  { ...exact, duration: 31 },
  { ...exact, artist: "Other" },
];
assert.equal(match(songInfo, rejected), null);
assert.equal(
  match(songInfo, [...rejected, { ...exact, artist: "Элджей" }, exact]),
  exact,
);
import { songsFromSearch } from "./youtube.js";
const column = (text) => ({
  musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text }] } },
});
const item = {
  musicResponsiveListItemRenderer: {
    playlistItemData: { videoId: "abcdefghijk" },
    flexColumns: [
      column("Cadillac"),
      column("MORGENSHTERN & Eldzhey • Cadillac • 2:58"),
    ],
  },
};
const songs = songsFromSearch({ contents: [item, item, {}] });
assert.equal(songs.length, 1);
assert.equal(songs[0].duration, 178);
assert.equal(match(songInfo, songs)?.source, "YouTube Music");
assert.equal(songsFromSearch({}).length, 0);
const originalFetch = globalThis.fetch;
try {
  globalThis.fetch = async (url) => {
    if (url.endsWith("/playlist/" + uuid))
      return new Response("", { status: 404 });
    if (url === playlistUrl) return new Response(html);
    assert.equal(url, "https://api.music.yandex.net/tracks?track-ids=7");
    return Response.json({ result: [{ id: 7, title: "Трек из каталога" }] });
  };
  let collection;
  const batches = await Array.fromAsync(
    resolve(playlistUrl + "?ref_id=test", (count, group) => {
      collection = { count, ...group };
    }),
  );
  assert.equal(collection.count, 2);
  assert.equal(collection.url, playlistUrl);
  assert.equal(batches[0][0].title, "Трек из каталога");
  assert.equal(batches[0][1].id, "123/321");
  globalThis.fetch = async (url) => {
    assert.equal(url, "https://api.music.yandex.net/playlist/" + uuid);
    return Response.json({ result: { tracks: [fixture.tracks[1]] } });
  };
  assert.equal((await resolve(playlistUrl).next()).value[0].id, "123/321");
  globalThis.fetch = async () =>
    new Response("Яндекс Музыка недоступна в вашем регионе");
  await assert.rejects(resolve(playlistUrl).next(), /регионе/);
} finally {
  globalThis.fetch = originalFetch;
}
const ym = readYandex(html, info);
assert.equal(ym.tracks[0].id, "7/8");
assert.equal(ym.tracks[1].duration, 157);
assert.equal(ym.tracks[1].artist, "Исполнитель");
assert.equal(
  (await savedYandex(new File([html], "source.html"))).groups[0].url,
  playlistUrl,
);
assert.equal(
  readYandex(JSON.stringify({ volumes: [[{ id: 1 }], [{ id: 2 }]] }), {
    album: 5,
  }).tracks.length,
  2,
);
assert.equal(parse("https://soundcloud.com/name/likes").likes, true);
const lines = lrc("[00:11.2][00:13]abc\n[00:02.30]def");
assert.equal(active(lines, 2), -1);
assert.equal(active(lines, 11.2), 1);
assert.equal(active(lines, 14), 2);
import { merge } from "./storage.js";
import { presence } from "./presence.js";
assert.equal(parse("https://soundcloud.com/name/sets/hello").set, true);
assert.throws(() =>
  parse("https://music.youtube.com/playlist?list=PLabcdefghij"),
);
const source = {
  items: [{ url: "a" }, { url: "b" }],
  groups: [{ url: "profile", ids: ["a", "b"] }],
};
const first = merge({ songs: [], lists: [] }, source);
first.lists[0].customCover = "data:image/webp;base64,abc";
first.lists[0].customName = "Мой список";
first.songs[0].alternate = exact;
const second = merge(first, {
  items: [{ url: "c" }, { url: "b" }],
  groups: [{ url: "profile", ids: ["c", "b"] }],
});
assert.equal(second.songs.length, 3);
assert.equal(second.lists[0].customCover, first.lists[0].customCover);
assert.equal(second.lists[0].customName, "Мой список");
assert.equal(second.songs.find((t) => t.url === "a").alternate, exact);
assert.deepEqual(second.lists[0].ids, ["c", "b", "a"]);
assert.ok((await presence({ title: "test", id: "invalid" })).error);
import { Client } from "@xhayper/discord-rpc";
import { mock } from "node:test";
const activities = [];
mock.method(Client.prototype, "login", async function () {
  Object.defineProperty(this, "user", {
    value: {
      setActivity: async (data) => {
        activities.push({ ...data });
        if (data.largeImageKey) throw Error("Image rejected");
        return { name: "Vona" };
      },
      clearActivity: async () => activities.push(null),
    },
  });
});
const details = {
  id: "123456789012345678",
  title: "Track",
  artist: "Artist",
  duration: 180,
  position: 30,
};
assert.ok((await presence(details)).confirmed);
assert.equal(activities[0].details, details.title);
assert.equal(activities[0].state, "Artist");
assert.equal(activities[0].statusDisplayType, 1);
assert.equal(activities[0].type, 2);
assert.equal(activities[0].endTimestamp - activities[0].startTimestamp, 180000);
await presence({});
assert.equal(activities[1], null);
assert.ok(
  (await presence({ ...details, cover: "https://example.org/cover.jpg" }))
    .confirmed,
);
assert.equal(activities[3].largeImageKey, undefined);
await presence({});
mock.restoreAll();
console.log("OK");
