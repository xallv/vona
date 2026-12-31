import test from "node:test";
import assert from "node:assert/strict";

test("SoundCloud playback, failure history and stale callbacks", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  globalThis.localStorage = {};
  const { play, toggle, events, now, historyRows } = await import("../player.js");
  globalThis.window = {};
  globalThis.fetch = async () => { throw Error("offline test"); };
  const mount = { replaceChildren() {} };
  globalThis.document = {
    getElementById: () => mount,
    createElement: () => ({}),
    head: { append: (s) => s.onload() },
  };
  let handlers;
  function Widget() {
    handlers = {};
    return {
      bind: (key, fn) => { handlers[key] = fn; },
      unbind() {},
      getDuration: (fn) => fn(180000),
      setVolume() {},
      play() {},
      pause: () => handlers.PAUSE(),
    };
  }
  Widget.Events = new Proxy({}, { get: (_, key) => key });
  globalThis.SC = { Widget };
  const track = { source: "SoundCloud", title: "Test", artist: "A", duration: 180, url: "private-url" };
  let ended = 0;
  events.addEventListener("ended", () => ended++);
  await play(track);
  handlers.READY();
  handlers.PLAY();
  handlers.PLAY_PROGRESS({ currentPosition: 20000 });
  handlers.FINISH();
  handlers.ERROR();
  assert.equal(ended, 0);
  assert.equal(historyRows().length, 1);
  assert.equal(historyRows()[0].position, 20);
  assert.doesNotMatch(localStorage.vonaFailures, /private-url/);
  await play(track);
  handlers.READY();
  t.mock.timers.tick(18001);
  assert.match(now().error, /18/);
  await play(track);
  handlers.READY();
  handlers.PLAY();
  toggle();
  t.mock.timers.tick(60000);
  assert.equal(now().issue, null);
  toggle();
  handlers.PLAY();
  handlers.PLAY_PROGRESS({ currentPosition: 5000 });
  t.mock.timers.tick(18001);
  assert.match(now().error, /остановилось/);
  await play(track);
  const previous = handlers;
  await play(track);
  previous.FINISH();
  previous.ERROR();
  handlers.READY();
  handlers.PLAY();
  handlers.PLAY_PROGRESS({ currentPosition: 179500 });
  handlers.FINISH();
  assert.equal(ended, 1);
  assert.equal(now().issue, null);
  assert.equal(historyRows().length, 3);
});
