import { findRecording, preferred } from "./recording.js";
import { lookupLyrics } from "./lyrics.js";
import { useSyncExternalStore } from "react";
const $ = (id) => document.getElementById(id);
export const events = new EventTarget();
let adapter,
  current,
  serial = 0,
  playing = false;
let snap = { time: 0, duration: 0, volume: Number(localStorage.volume ?? 70) };
function publish(patch) {
  snap = { ...snap, ...patch };
  events.dispatchEvent(new Event("tick"));
}
function subscribe(fn) {
  events.addEventListener("tick", fn);
  return () => events.removeEventListener("tick", fn);
}
export const usePlayer = () => useSyncExternalStore(subscribe, () => snap);
export const now = () => snap;

function state(on) {
  playing = on;
  publish(on ? { playing: true, error: "", issue: null } : { playing: false });
}
function tick(time, duration) {
  if (document.hidden && !duration && Math.abs(time - snap.time) < 2) return;
  publish({ time, duration: duration || snap.duration });
}
export function seek(t) {
  if (adapter?.seek) {
    adapter.seek(t);
    tick(t);
    events.dispatchEvent(new Event("seek"));
  }
}
export function volume(v) {
  localStorage.volume = v;
  adapter?.volume?.(v);
  publish({ volume: v });
}
export function toggle() {
  if (adapter?.play) playing ? adapter.pause() : adapter.play();
  else if (current) play(current);
}
const scripts = {};
function sdk(url, cb) {
  return (scripts[url] ??= new Promise((resolve, reject) => {
    const el = document.createElement("script");
    if (cb) window[cb] = resolve;
    else el.onload = resolve;
    el.onerror = reject;
    el.src = url;
    document.head.append(el);
    setTimeout(() => reject(Error("timeout")), 13000);
  }).catch((e) => {
    delete scripts[url];
    throw e;
  }));
}
function frame(src, klass) {
  const el = document.createElement("iframe");
  el.title = current.title;
  el.allow = "autoplay; encrypted-media; fullscreen; picture-in-picture";
  if (src) el.src = src;
  $("widget").className = klass;
  $("widget").replaceChildren(el);
  return el;
}
export async function play(track) {
  const id = ++serial,
    valid = () => id === serial;
  adapter?.stop?.();
  adapter = null;
  $("widget").className = "";
  $("widget").replaceChildren();
  current = track;
  void lookupLyrics(track);
  playing = false;
  publish({
    current,
    recording: null,
    issue: null,
    playing: false,
    time: 0,
    duration: track.duration || 0,
    seekable: false,
    vol: false,
    error: "",
    loading: true,
  });
  const end = () => {
    if (valid()) {
      state(false);
      events.dispatchEvent(new Event("ended"));
    }
  };
  const source =
    track.alternate?.source ||
    (track.source === "SoundCloud" ? track.source : preferred());
  function message(error, rows) {
    if (valid())
      publish({
        error,
        loading: false,
        issue: { source, rows, error, track },
      });
  }
  const failed = () => {
    if (valid()) {
      state(false);
      message(
        source === "YouTube Music"
          ? "YouTube не разрешил воспроизведение этой записи."
          : "Запись недоступна",
      );
    }
  };
  const ready = (a) => {
    if (!valid()) return;
    adapter = a;
    publish({ loading: false, seekable: !!a.seek, vol: !!a.volume });
    a.volume?.(snap.volume);
    a.play();
  };
  try {
    const { recording, rows } =
      track.alternate || track.source === "SoundCloud"
        ? { recording: track.alternate || track }
        : await findRecording(track, source);
    if (!valid()) return;
    if (!recording) {
      message("Точного совпадения нет", rows);
      return;
    }
    publish({ recording });
    if (recording.source === "YouTube Music") {
      if (!/^[\w-]{11}$/.test(recording.id)) return failed();
      const mount = document.createElement("div");
      $("widget").className = "yt";
      $("widget").replaceChildren(mount);
      if (!window.YT?.Player)
        await sdk(
          "https://www.youtube.com/iframe_api",
          "onYouTubeIframeAPIReady",
        );
      if (!valid()) return;
      let timer;
      const yt = new YT.Player(mount, {
        width: "100%",
        height: "100%",
        videoId: recording.id,
        playerVars: { origin: location.origin, playsinline: 1 },
        events: {
          onReady: () =>
            ready({
              ...adapter,
              play: () => yt.playVideo(),
              pause: () => yt.pauseVideo(),
              volume: (v) => yt.setVolume(v),
              seek: (t) => yt.seekTo(t, true),
            }),
          onAutoplayBlocked: () => {
            if (valid())
              publish({ error: "Нажми ▶ в плеере YouTube для запуска." });
          },
          onError: () => {
            clearInterval(timer);
            failed();
          },
          onStateChange: ({ data }) => {
            if (!valid()) return;
            clearInterval(timer);
            state(data === 1);
            if (data === 0) end();
            if (data === 1) publish({ error: "", issue: null });
            if (data === 1)
              timer = setInterval(() => {
                if (valid()) tick(yt.getCurrentTime(), yt.getDuration());
              }, 350);
          },
        },
      });
      adapter = {
        stop: () => {
          clearInterval(timer);
          yt.destroy();
        },
      };
    } else if (recording.source === "SoundCloud") {
      const el = frame(
        "https://w.soundcloud.com/player/?url=" +
          encodeURIComponent(recording.url) +
          "&auto_play=true&show_comments=false&show_user=true&color=%23698646",
        "sc",
      );
      await sdk("https://w.soundcloud.com/player/api.js");
      if (!valid()) return;
      const w = SC.Widget(el),
        e = SC.Widget.Events;
      w.bind(e.PLAY, () => valid() && state(true));
      w.bind(e.PAUSE, () => valid() && state(false));
      w.bind(e.ERROR, failed);
      w.bind(e.FINISH, end);
      w.bind(e.PLAY_PROGRESS, (p) => valid() && tick(p.currentPosition / 1000));
      w.bind(e.READY, () => {
        w.getDuration((d) => valid() && tick(0, d / 1000));
        ready({
          stop: () => {
            for (const key of [
              "READY",
              "PLAY",
              "PAUSE",
              "FINISH",
              "ERROR",
              "PLAY_PROGRESS",
            ])
              w.unbind(e[key]);
          },
          play: () => w.play(),
          pause: () => w.pause(),
          seek: (t) => w.seekTo(t * 1000),
          volume: (v) => w.setVolume(v),
        });
      });
    } else {
      failed();
      return;
    }
    setTimeout(() => {
      if (valid() && !adapter?.play) failed();
    }, 18000);
  } catch {
    if (valid() && track.source === "Яндекс Музыка" && !snap.recording)
      message("Поиск " + source + " недоступен");
    else failed();
  }
}
