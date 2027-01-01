import test from "node:test";
import assert from "node:assert/strict";
import { backup } from "../recording.js";

const track = {
  source: "SoundCloud",
  title: "Test",
  artist: "A",
  duration: 180,
  url: "private-url",
};
const other = { ...track, url: "other" };
const youtube = {
  ...track,
  source: "YouTube Music",
  url: "yt",
  id: "0123456789a",
};

test("automatic replacement rejects previews, wrong versions and repeats", () => {
  const tried = new Set([track.url, youtube.id]);
  assert.equal(
    backup(
      track,
      [
        track,
        youtube,
        { ...other, duration: 0 },
        { ...other, duration: 30 },
        { ...other, title: "Test remix" },
        { ...other, artist: "B" },
        { ...other, preview: true },
      ],
      tried,
    ),
    null,
  );
  assert.equal(backup(track, [track, other], tried), other);
});

test("SoundCloud pool, recovery, fallback, pause and stale callbacks", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  globalThis.localStorage = { vonaFallback: "off" };
  const { play, preload, toggle, events, now, historyRows } =
    await import("../player.js");
  globalThis.window = {};
  globalThis.location = { origin: "http://localhost" };
  let results = [],
    searches = [];
  globalThis.fetch = async (url, opts) => {
    if (url !== "/search") throw Error("offline test");
    const { source } = JSON.parse(opts.body);
    searches.push(source);
    return Response.json(results.filter((item) => item.source === source));
  };
  const mount = { replaceChildren() {}, append() {} };
  globalThis.document = {
    getElementById: () => mount,
    createElement: () => ({ remove() {} }),
    head: { append: (s) => s.onload() },
  };
  const widgets = [];
  function Widget() {
    const h = {};
    const w = {
      h,
      plays: 0,
      loads: 0,
      bind: (key, fn) => {
        h[key] = fn;
      },
      unbind() {},
      getDuration: (fn) => fn(180000),
      setVolume() {},
      load(url, opts) {
        this.loads++;
        this.loaded = opts.callback;
      },
      isPaused(fn) {
        fn(true);
      },
      play() {
        this.plays++;
      },
      pause() {
        h.PAUSE();
      },
      seekTo(ms) {
        this.seek = ms;
      },
      ready() {
        (this.loaded || h.READY)();
      },
    };
    widgets.push(w);
    return w;
  }
  Widget.Events = new Proxy({}, { get: (_, key) => key });
  globalThis.SC = { Widget };
  let ended = 0;
  events.addEventListener("ended", () => ended++);
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  const advance = async (ms) => {
    t.mock.timers.tick(ms);
    await settle();
  };
  await play(track);
  const a = widgets[0];
  a.ready();
  a.h.PLAY();
  a.h.PLAY_PROGRESS({ currentPosition: 20000 });
  a.h.FINISH();
  a.h.ERROR();
  assert.equal(ended, 0);
  assert.equal(historyRows().length, 1);
  assert.equal(historyRows()[0].position, 20);
  assert.doesNotMatch(localStorage.vonaFailures, /private-url/);
  await advance(751);
  const b = widgets[1];
  b.ready();
  assert.equal(b.seek, 20000);
  b.h.PLAY();
  toggle();
  await advance(60000);
  assert.equal(now().issue, null);
  toggle();
  b.h.PLAY();
  b.h.PLAY_PROGRESS({ currentPosition: 25000 });
  await advance(18001);
  assert.match(now().issue.error, /остановилось/);
  assert.equal(historyRows()[0].stage, "Воспроизведение");
  await play(track);
  widgets.at(-1).ready();
  await advance(2401);
  assert.equal(widgets.at(-1).plays, 2);
  await advance(15600);
  assert.equal(now().issue, null);
  assert.match(now().error, /Повтор/);
  await advance(751);
  await advance(18001);
  assert.match(now().issue.error, /18/);
  assert.equal(historyRows()[0].stage, "Загрузка виджета");
  await play(track);
  const current = widgets.at(-1);
  current.ready();
  current.h.PLAY();
  preload(other);
  await advance(3001);
  const warm = widgets.at(-1);
  assert.notEqual(warm, current);
  warm.ready();
  assert.equal(warm.plays, 0);
  await play(other);
  assert.equal(warm.plays, 1);
  warm.h.PLAY();
  current.h.FINISH();
  current.h.ERROR();
  assert.equal(now().playing, true);
  warm.h.PLAY_PROGRESS({ currentPosition: 179500 });
  warm.h.FINISH();
  assert.equal(ended, 1);
  await play(track);
  assert.equal(warm.loads, 1);
  warm.ready();
  warm.h.PLAY();
  localStorage.vonaFallback = "on";
  results = [track, youtube];
  let yt;
  window.YT = {
    Player: class {
      constructor(el, opts) {
        yt = this;
        this.callbacks = opts.events;
      }
      playVideo() {}
      setVolume() {}
      seekTo(t) {
        this.time = t;
      }
      destroy() {}
    },
  };
  warm.h.PLAY_PROGRESS({ currentPosition: 29500 });
  warm.h.FINISH();
  await settle();
  assert.deepEqual(searches, ["SoundCloud", "YouTube Music"]);
  assert.equal(now().recording.id, youtube.id);
  yt.callbacks.onReady();
  assert.equal(yt.time, 29.5);
  assert.equal(now().issue, null);
  assert.match(historyRows()[0].error, /30/);
  await play(track);
  const stale = widgets.at(-1);
  await play(other);
  stale.ready();
  stale.h.ERROR();
  yt.callbacks.onError({ data: 101 });
  assert.equal(now().current, other);
  assert.equal(now().issue, null);
  const before = widgets.length;
  widgets.at(-1).h.ERROR();
  await play(track);
  await advance(800);
  assert.equal(widgets.length, before + 1);
  assert.equal(now().current, track);
  Object.defineProperty(navigator, "onLine", {
    configurable: true,
    value: false,
  });
  await play(other);
  assert.equal(now().issue.offline, true);
  assert.match(now().issue.error, /сети/);
  delete navigator.onLine;
});
