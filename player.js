import { findRecording, preferred, backup, versions } from "./recording.js";
import { openSoundCloud, warmSoundCloud } from "./soundcloud.js";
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
  } else if (current && !snap.loading) play(current);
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
const SC_API = "https://w.soundcloud.com/player/api.js";
const YT_API = "https://www.youtube.com/iframe_api";
const SC = "SoundCloud",
  YT = "YouTube Music";
const sourceFor = (track) =>
  track.alternate?.source || (track.source === SC ? SC : preferred());
const resolveTrack = (track) =>
  track.alternate || track.source === SC
    ? { recording: track.alternate || track }
    : findRecording(track, sourceFor(track));

let warming = 0;
export function preload(track) {
  const token = ++warming;
  if (!track || !playing || navigator.onLine === false) return;
  const timer = setTimeout(async () => {
    try {
      const { recording } = await resolveTrack(track);
      if (!recording || recording.preview || token !== warming || !playing)
        return;
      if (recording.source === SC) {
        await sdk(SC_API);
        if (token === warming && playing) warmSoundCloud(recording);
      } else if (!window.YT?.Player) {
        await sdk(YT_API, "onYouTubeIframeAPIReady");
      }
    } catch {
      /* A speculative load must never interrupt the current track. */
    }
  }, 3000);
  return () => {
    clearTimeout(timer);
    if (token === warming) warming++;
  };
}

function log(entry) {
  try {
    localStorage.vonaFailures = JSON.stringify(
      [entry, ...historyRows()].slice(0, 40),
    );
  } catch {}
  events.dispatchEvent(new Event("history"));
}

let searchController;
export async function play(track) {
  const id = ++serial;
  ++warming;
  searchController?.abort();
  searchController = new AbortController();
  const controller = searchController;
  const currentTrack = () => serial === id;
  window.ipc?.postMessage("media");
  let attempt = 0,
    resume = 0,
    retries = 0;
  let source = sourceFor(track),
    stage = "Поиск записи",
    buffered = 0,
    since = Date.now();
  let candidates, lastError, recording;
  const tried = new Set(),
    searched = new Set();
  function release(broken = false) {
    ++attempt;
    clearTimeout(deadline);
    adapter?.stop?.(broken);
    adapter = null;
    playing = false;
    $("widget").className = "";
    $("widget").replaceChildren();
  }
  release();
  current = track;
  void lookupLyrics(track);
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

  function diagnostic(error) {
    const offline = navigator.onLine === false;
    log({
      date: Date.now(),
      title: track.title,
      artist: track.artist,
      source,
      error: offline ? "Нет подключения к сети" : error,
      stage,
      buffered,
      seconds: Math.round((Date.now() - since) / 1000),
      position: Math.floor(snap.time),
      duration: Math.round(Math.max(recording?.duration || 0, snap.duration)),
      attempt: retries
        ? "Повтор"
        : searched.size
          ? "Замена"
          : "Основная запись",
    });
  }

  function terminal(error) {
    if (!currentTrack()) return;
    const offline = navigator.onLine === false;
    if (offline) error = "Нет подключения к сети";
    publish({
      playing: false,
      loading: false,
      error,
      seekable: false,
      vol: false,
      issue: { source, rows: candidates, error, track, offline },
    });
  }

  async function recover(error, transient = false) {
    if (!currentTrack()) return;
    if (!searched.size || !lastError) lastError = error;
    diagnostic(error);
    resume = Math.max(resume, snap.time);
    release(true);
    publish({ playing: false, loading: true, seekable: false, vol: false });
    if (navigator.onLine === false) return terminal(error);
    if (transient && !retries && !searched.size) {
      retries++;
      publish({ error: "Повторная загрузка · " + track.title });
      deadline = setTimeout(() => {
        if (currentTrack()) void (recording ? start(recording) : resolve());
      }, 750);
      return;
    }
    retries = 0;
    if (
      localStorage.vonaFallback !== "off" &&
      track.duration &&
      track.artist &&
      track.title
    ) {
      for (const service of [SC, YT]) {
        if (searched.has(service)) continue;
        searched.add(service);
        source = service;
        stage = "Поиск замены";
        since = Date.now();
        buffered = 0;
        candidates = undefined;
        publish({ error: "Ищу полную запись · " + service });
        try {
          const signal = AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(6500),
          ]);
          const rows = await versions(track, service, undefined, signal);
          if (!currentTrack()) return;
          candidates = rows;
          const replacement = backup(track, rows, tried);
          if (replacement) return start(replacement);
        } catch (e) {
          if (!currentTrack()) return;
          diagnostic(
            e.name === "TimeoutError"
              ? "Истекло время поиска"
              : /^Сервис (ответил HTTP \d{3}|недоступен в этом регионе)$/.test(
                    e.message,
                  )
                ? e.message
                : "Поиск недоступен",
          );
          if (navigator.onLine === false) break;
        }
      }
    }
    terminal(lastError || error);
  }

  async function resolve() {
    stage = "Поиск записи";
    since = Date.now();
    try {
      const result = await resolveTrack(track);
      if (!currentTrack()) return;
      candidates = result.rows;
      if (!result.recording) {
        searched.add(source);
        return recover("Точного совпадения нет");
      }
      return start(result.recording);
    } catch {
      if (currentTrack())
        return recover("Поиск " + source + " недоступен", true);
    }
  }

  async function start(item) {
    if (!currentTrack()) return;
    const token = ++attempt;
    const valid = () => currentTrack() && token === attempt;
    recording = item;
    since = Date.now();
    source = item.source;
    tried.add(item.url);
    if (item.id) tried.add(item.id);
    const expected = item.duration || track.duration || 0;
    let last = 0,
      started = false,
      paused = false,
      userPaused = false;
    buffered = 0;
    stage = "Загрузка API";
    publish({
      recording,
      duration: expected,
      time: resume,
      error: searched.size
        ? "Другая запись · " + source
        : retries
          ? "Повторная загрузка · " + track.title
          : "",
    });
    const fail = (error, transient = false) => {
      if (valid()) void recover(error, transient);
    };
    function watch() {
      if (!valid()) return;
      paused = false;
      clearTimeout(deadline);
      deadline = setTimeout(
        () =>
          fail(
            last
              ? "Воспроизведение остановилось на 18 с"
              : "Трек не запустился за 18 с",
            true,
          ),
        18000,
      );
    }
    function onPlay() {
      if (!valid()) return;
      if (!started || paused) watch();
      started = true;
      stage = last ? "Воспроизведение" : "Ожидание звука";
      state(true);
    }
    function onPause() {
      if (!valid() || !started) return;
      if (!userPaused && !last) {
        state(false);
        started = false;
        return;
      }
      clearTimeout(deadline);
      paused = true;
      state(false);
    }
    function progress(time, duration) {
      if (!valid() || !Number.isFinite(time) || paused) return;
      if (!started && time > 0) onPlay();
      if (time > last) {
        stage = "Воспроизведение";
        watch();
      }
      last = time;
      tick(time, duration);
    }
    function finish() {
      if (!valid()) return;
      const length = Math.max(expected, snap.duration);
      if (length && snap.time + Math.min(5, length * 0.1) < length) {
        const short =
          snap.duration > 0 &&
          snap.duration + 5 < expected &&
          snap.time >= snap.duration - 3;
        const preview =
          source === SC && length > 36 && snap.time >= 27 && snap.time <= 31;
        fail(
          preview
            ? "Вероятно, доступен только отрывок 30 с"
            : short
              ? "Источник отдал только короткую версию"
              : "Источник завершил трек раньше конца",
          !short && !preview,
        );
        return;
      }
      clearTimeout(deadline);
      state(false);
      events.dispatchEvent(new Event("ended"));
    }
    function ready(a) {
      if (!valid()) return;
      stage = "Запуск плеера";
      adapter = {
        ...a,
        watch,
        pause: () => {
          userPaused = true;
          a.pause();
        },
        play: () => {
          userPaused = false;
          a.play();
        },
      };
      publish({ loading: false, seekable: true, vol: true });
      adapter.volume(snap.volume);
      if (resume > 0 && resume < expected - 2) adapter.seek(resume);
      adapter.play();
    }
    watch();
    try {
      if (source === SC) {
        if (item.preview) {
          stage = "Проверка записи";
          return fail("SoundCloud предоставляет только отрывок");
        }
        await sdk(SC_API);
        if (!valid()) return;
        stage = "Загрузка виджета";
        const control = openSoundCloud(item, {
          ready: () => ready(control),
          duration: (d) => {
            if (!valid()) return;
            if (d >= 27 && d <= 31 && expected > 36)
              return fail("Источник отдал только 30 секунд");
            tick(snap.time, d);
          },
          preview: () => fail("SoundCloud вернул отрывок"),
          waiting: (paused) => {
            if (valid())
              stage = paused
                ? "Виджет остался на паузе"
                : "Нет данных о ходе воспроизведения";
          },
          buffer: (fraction) => {
            if (valid() && Number.isFinite(fraction))
              buffered = Math.round(fraction * 100);
          },
          play: onPlay,
          pause: onPause,
          finish,
          progress,
          failed: () => fail("Ошибка виджета SoundCloud", true),
        });
        adapter = { stop: control.stop };
      } else if (source === YT) {
        if (!/^[\w-]{11}$/.test(item.id))
          return fail("Неверный идентификатор YouTube");
        const mount = document.createElement("div");
        $("widget").className = "yt";
        $("widget").replaceChildren(mount);
        if (!window.YT?.Player) await sdk(YT_API, "onYouTubeIframeAPIReady");
        if (!valid()) return;
        stage = "Загрузка виджета";
        let timer;
        const stop = () => {
          clearInterval(timer);
          yt.destroy();
        };
        const yt = new window.YT.Player(mount, {
          width: "100%",
          height: "100%",
          videoId: item.id,
          playerVars: { origin: location.origin, playsinline: 1 },
          events: {
            onReady: () =>
              ready({
                stop,
                play: () => yt.playVideo(),
                pause: () => yt.pauseVideo(),
                volume: (v) => yt.setVolume(v),
                seek: (t) => yt.seekTo(t, true),
              }),
            onAutoplayBlocked: () => {
              if (!valid()) return;
              stage = "YouTube остановил автозапуск";
              if (localStorage.vonaSkip === "off") clearTimeout(deadline);
              publish({ error: "Нажми ▶ в плеере YouTube для запуска." });
            },
            onError: ({ data }) =>
              fail(
                [101, 150].includes(data)
                  ? "YouTube запретил встроенное воспроизведение"
                  : "Ошибка YouTube (" + data + ")",
                data === 5,
              ),
            onStateChange: ({ data }) => {
              if (!valid()) return;
              clearInterval(timer);
              if (data === 0) {
                if (yt.getCurrentTime() > 0)
                  tick(yt.getCurrentTime(), yt.getDuration());
                finish();
              } else if (data === 1) {
                onPlay();
                timer = setInterval(
                  () => progress(yt.getCurrentTime(), yt.getDuration()),
                  350,
                );
              } else if (data === 2) onPause();
              else if (data === 3) {
                stage = "Буферизация";
                if (paused) watch();
                state(false);
              }
            },
          },
        });
        adapter = { stop };
      } else fail("Источник недоступен");
    } catch (e) {
      fail(
        e.message === "timeout"
          ? "Сервис не ответил за 13 с"
          : "Ошибка загрузки плеера",
        true,
      );
    }
  }
  if (navigator.onLine === false) return recover("Нет подключения к сети");
  return resolve();
}
