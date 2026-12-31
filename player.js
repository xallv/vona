import { findRecording, preferred } from "./recording.js";
import { lookupLyrics } from "./lyrics.js";
import { useSyncExternalStore } from "react";
const $ = (id) => document.getElementById(id);
export const events = new EventTarget();
export function historyRows() {
  try {
    const rows = JSON.parse(localStorage.vonaFailures);
    if (Array.isArray(rows)) return rows;
  } catch {}
  return [];
}
let deadline;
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
  if (adapter?.play) {
    if (playing) {
      clearTimeout(deadline);
      adapter.pause();
    } else {
      adapter.watch();
      adapter.play();
    }
  }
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
  clearTimeout(deadline);
  window.ipc?.postMessage("media");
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
  let expected = track.duration || 0;
  let lastPosition = 0;
  function watch() {
    if (!valid()) return;
    clearTimeout(deadline);
    deadline = setTimeout(() => message(
      navigator.onLine === false ? "Нет подключения к сети" :
      lastPosition ? "Воспроизведение остановилось на 18 с" : "Трек не запустился за 18 с"
    ), 18000);
  }
  function progress(time, duration) {
    if (!valid()) return;
    if (time !== lastPosition && playing) watch();
    lastPosition = time;
    tick(time, duration);
  }
  const end = () => {
    if (valid()) {
      clearTimeout(deadline);
      const length = Math.max(expected, snap.duration);
      if (length && snap.time + Math.min(5, length * 0.1) < length) {
        message(snap.duration > 0 && snap.duration + 5 < expected && snap.time >= snap.duration - 3
          ? "Источник отдал только короткую версию"
          : "Источник завершил трек раньше конца");
        return;
      }
      state(false);
      events.dispatchEvent(new Event("ended"));
    }
  };
  const source =
    track.alternate?.source ||
    (track.source === "SoundCloud" ? track.source : preferred());
  function message(error, rows) {
    if (valid()) {
      ++serial;
      clearTimeout(deadline);
      adapter?.stop?.();
      adapter = null;
      $("widget").replaceChildren();
      playing = false;
      const entry = {
        date: Date.now(), title: track.title, artist: track.artist, source, error,
        position: Math.floor(snap.time), duration: Math.round(Math.max(expected, snap.duration)),
      };
      try {
        localStorage.vonaFailures = JSON.stringify([entry, ...historyRows()].slice(0, 40));
      } catch {}
      events.dispatchEvent(new Event("history"));
      publish({
        playing: false, seekable: false, vol: false,
        error,
        loading: false,
        issue: { source, rows, error, track },
      });
    }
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
    adapter = { ...a, watch };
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
    expected = recording.duration || expected;
    publish({ recording, duration: expected });
    watch();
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
            if (valid()) {
              clearTimeout(deadline);
              publish({ error: "Нажми ▶ в плеере YouTube для запуска." });
            }
          },
          onError: ({ data }) => {
            clearInterval(timer);
            message([101, 150].includes(data) ? "YouTube запретил встроенное воспроизведение" : "Ошибка YouTube (" + data + ")");
          },
          onStateChange: ({ data }) => {
            if (!valid()) return;
            clearInterval(timer);
            if (data === 2 && (playing || lastPosition)) clearTimeout(deadline);
            if ((data === 1 || data === 3) && !playing) watch();
            state(data === 1);
            if (data === 0 && yt.getCurrentTime() > 0) tick(yt.getCurrentTime(), yt.getDuration());
            if (data === 0) end();
            if (data === 1) publish({ error: "", issue: null });
            if (data === 1)
              timer = setInterval(() => {
                if (valid()) progress(yt.getCurrentTime(), yt.getDuration());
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
      w.bind(e.PLAY, () => {
        if (!valid()) return;
        if (!playing) watch();
        state(true);
      });
      w.bind(e.PAUSE, () => {
        if (!valid()) return;
        if (playing || lastPosition) clearTimeout(deadline);
        state(false);
      });
      w.bind(e.ERROR, failed);
      w.bind(e.FINISH, end);
      w.bind(e.PLAY_PROGRESS, (p) => progress(p.currentPosition / 1000));
      w.bind(e.READY, () => {
        w.getDuration((d) => valid() && tick(snap.time, d / 1000));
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
  } catch (err) {
    if (valid() && track.source === "Яндекс Музыка" && !snap.recording)
      message("Поиск " + source + " недоступен");
    else message(err?.message === "timeout" ? "Сервис не ответил за 13 с" : "Ошибка загрузки плеера");
  }
}
