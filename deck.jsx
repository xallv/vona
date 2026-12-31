import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  Play,
  Pause,
  Shuffle,
  Repeat,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  ChevronDown,
  Heart,
  Maximize2,
  ListMusic,
  Mic2,
  Music2,
  LoaderCircle,
  PanelRight,
  Ellipsis,
} from "lucide-react";
import { usePlayer, seek, volume, toggle, now, events } from "./player.js";
import { post } from "./storage.js";
import { active } from "./core.js";
import { lyricsKey, lookupLyrics, peekLyrics } from "./lyrics.js";
import { useSyncExternalStore } from "react";
import { Art, B } from "./panels.jsx";
export const clock = (n) =>
  Number.isFinite(n)
    ? Math.floor(n / 60) + ":" + String(Math.floor(n % 60)).padStart(2, "0")
    : "–:––";
function Range({ label, value, max, set, disabled }) {
  const [draft, D] = useState(null);
  return (
    <input
      type="range"
      min="0"
      max={max || 1}
      step="any"
      disabled={disabled}
      aria-label={label}
      value={draft ?? value ?? 0}
      style={{ "--pc": (100 * ((draft ?? value) || 0)) / (max || 1) + "%" }}
      onInput={(e) => {
        if (label === "Громкость") set(+e.target.value);
        else D(+e.target.value);
      }}
      onPointerUp={(e) => {
        set(+e.currentTarget.value);
        D(null);
      }}
      onPointerCancel={() => D(null)}
      onKeyUp={(e) => {
        set(+e.currentTarget.value);
        D(null);
      }}
    />
  );
}
function Sound() {
  const s = usePlayer(),
    last = useRef(70);
  return (
    <div className="sound">
      <B
        label="Звук"
        disabled={!s.vol}
        onClick={() => {
          if (s.volume) last.current = s.volume;
          volume(s.volume ? 0 : last.current);
        }}
      >
        {s.volume ? <Volume2 /> : <VolumeX />}
      </B>
      <Range
        label="Громкость"
        value={s.volume}
        max={100}
        disabled={!s.vol}
        set={volume}
      />
    </div>
  );
}
function Transport({ ctx }) {
  const s = usePlayer();
  return (
    <div className="transport">
      <div className="controls">
        <B label="Перемешать очередь" onClick={ctx.remix} active={ctx.mixed}>
          <Shuffle />
        </B>
        <B label="Назад" onClick={() => ctx.step(-1)}>
          <SkipBack fill="currentColor" />
        </B>
        <B
          label={s.playing ? "Пауза" : "Играть"}
          className="toggle"
          onClick={toggle}
          disabled={s.loading}
        >
          {s.loading ? (
            <LoaderCircle className="spin" />
          ) : s.playing ? (
            <Pause fill="currentColor" />
          ) : (
            <Play fill="currentColor" />
          )}
        </B>
        <B label="Повтор очереди" active={ctx.repeat} onClick={ctx.cycle}>
          <Repeat />
        </B>
        <B label="Дальше" onClick={() => ctx.step(1)}>
          <SkipForward fill="currentColor" />
        </B>
      </div>
      <div className="scrub">
        <span>{clock(s.time)}</span>
        <Range
          label="Позиция"
          value={s.time}
          max={s.duration}
          set={seek}
          disabled={!s.seekable}
        />
        <span>{clock(s.duration)}</span>
      </div>
    </div>
  );
}
function subscribeLyrics(cb) {
  events.addEventListener("tick", cb);
  return () => events.removeEventListener("tick", cb);
}
function Lyrics({ lines, synced }) {
  const ref = useRef(),
    raf = useRef(),
    trailing = useRef([]),
    manual = useRef(),
    initial = useRef(true);
  const i = useSyncExternalStore(subscribeLyrics, () =>
    synced ? active(lines, now().time) : -1,
  );
  function stopMotion() {
    cancelAnimationFrame(raf.current);
    for (const { row } of trailing.current) row.style.removeProperty("translate");
    trailing.current = [];
  }
  function stop() {
    stopMotion();
    clearTimeout(manual.current);
    manual.current = null;
    ref.current?.classList.remove("browsing");
  }
  function center(index, immediate = false) {
    const el = ref.current,
      node = el?.children[index];
    if (!node) return;
    stopMotion();
    const from = el.scrollTop;
    const to = Math.min(
      el.scrollHeight - el.clientHeight,
      Math.max(
        0,
        node.offsetTop - (el.clientHeight - node.offsetHeight) * 0.38,
      ),
    );
    if (
      immediate ||
      Math.abs(to - from) < 1 ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      el.scrollTop = to;
      return;
    }
    const gap = lines[index + 1]?.time - lines[index].time;
    const distance = to - from;
    const flowing = distance > 0 && distance < el.clientHeight * 0.65;
    const ms = flowing ? Math.min(690, Math.max(180, (gap || 2) * 810)) : 410;
    // Let the new line come into focus before the next lines follow it up.
    // Keep actual scrolling in sync so a wheel gesture can take over mid-flight.
    if (flowing) {
      for (let j = index + 1; j < el.children.length; j++) {
        const row = el.children[j];
        if (row.offsetTop > to + el.clientHeight + 80) break;
        trailing.current.push({ row, lag: Math.min(0.13, (j - index) * 0.032) });
      }
    }
    const ease = (u) => {
      const x = Math.min(1, Math.max(0, u));
      return 1 - (1 - x) ** 4 * (1 + 4 * x);
    };
    const start = performance.now();
    function frame(t) {
      const u = Math.min(1, Math.max(0, (t - start) / ms));
      const progress = flowing ? ease((u - 0.21) / 0.79) : ease(u);
      el.scrollTop = from + distance * progress;
      for (const { row, lag } of trailing.current) {
        const follow = ease((u - 0.21 - lag) / (0.79 - lag));
        row.style.translate = "0 " + distance * (progress - follow) + "px";
      }
      if (u < 1) raf.current = requestAnimationFrame(frame);
      else stopMotion();
    }
    raf.current = requestAnimationFrame(frame);
  }
  useLayoutEffect(() => {
    if (!manual.current) center(i, initial.current);
    initial.current = false;
  }, [i]);
  useLayoutEffect(() => {
    if (!synced) return;
    const el = ref.current;
    const resize = new ResizeObserver(() => {
      if (!manual.current) center(active(lines, now().time), true);
    });
    resize.observe(el, { box: "border-box" });
    return () => {
      resize.disconnect();
      stop();
    };
  }, [synced, lines]);
  function browse() {
    if (!synced) return;
    stop();
    ref.current.classList.add("browsing");
    manual.current = setTimeout(() => {
      manual.current = null;
      ref.current.classList.remove("browsing");
      center(active(lines, now().time));
    }, 3200);
  }
  return (
    <div
      ref={ref}
      className={"words " + (synced ? "" : "plain")}
      onWheel={browse}
      onTouchMove={browse}
      onKeyDown={(e) => {
        if (["PageUp", "PageDown", "Home", "End", "ArrowUp", "ArrowDown", "Tab"].includes(e.key)) browse();
      }}
    >
      {lines.map((l, j) => (
        <button
          key={j}
          className={j === i ? "lit" : ""}
          data-depth={synced ? Math.min(5, Math.abs(j - i)) : undefined}
          aria-current={j === i ? "true" : undefined}
          disabled={!synced}
          onClick={() => {
            stop();
            seek(l.time);
            if (j === i) center(j);
          }}
        >
          {l.text}
        </button>
      ))}
    </div>
  );
}
function useArtwork(url) {
  const [layers, set] = useState([url]);
  useEffect(() => {
    if (layers.length < 2) return;
    const timer = setTimeout(() => set([layers.at(-1)]), 750);
    return () => clearTimeout(timer);
  }, [layers]);
  useEffect(() => {
    let alive = true;
    const ready = () => {
      if (alive)
        set((prev) => (prev.at(-1) === url ? prev : [prev.at(-1), url]));
    };
    if (url) {
      const image = new Image();
      image.src = url;
      image.decode().then(ready, () => {
        if (alive) set([null]);
      });
    } else ready();
    return () => {
      alive = false;
    };
  }, [url]);
  return layers;
}
function useDeckMotion(mode) {
  const ref = useRef(),
    last = useRef(null);
  useLayoutEffect(() => {
    const nodes = [...ref.current.children];
    const rects = nodes.map((el) => el.getBoundingClientRect());
    if (
      last.current &&
      !matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      nodes.forEach((el, i) => {
        const a = last.current[i],
          b = rects[i];
        if (!a.width || !b.width) return;
        el.animate(
          [
            {
              transform:
                "translate(" +
                (a.left - b.left) +
                "px," +
                (a.top - b.top) +
                "px) scale(" +
                a.width / b.width +
                ")",
            },
            { transform: "none" },
          ],
          { duration: 480, easing: "cubic-bezier(.22,1,.36,1)" },
        );
      });
    }
    last.current = rects;
    const reset = () => {
      last.current = null;
    };
    window.addEventListener("resize", reset);
    return () => window.removeEventListener("resize", reset);
  }, [mode]);
  return ref;
}
export function Focus({ ctx }) {
  const t = ctx.t,
    [data, set] = useState(() => peekLyrics(t)),
    [hide, H] = useState(false);
  const trackKey = lyricsKey(t);
  useEffect(() => {
    let alive = true;
    lookupLyrics(t).then((result) => {
      if (alive) set(result);
    });
    return () => {
      alive = false;
    };
  }, [trackKey]);
  const loading = data?.key !== trackKey;
  const has = data?.lines?.length > 0;
  const shown = has && !hide;
  const art = useArtwork(t.cover);
  const deck = useDeckMotion(shown);
  return (
    <section className={"focus " + (has && !hide ? "withLyrics" : "solo")}>
      {art.map((url) => (
        <div
          key={url || "blank"}
          className="ambient"
          style={{
            backgroundImage: url
              ? "url(" + JSON.stringify(url) + ")"
              : undefined,
          }}
        />
      ))}
      <div className="dragTop" />
      <B label="Свернуть" className="collapse" onClick={ctx.close}>
        <ChevronDown />
      </B>
      <button
        className="lyricToggle"
        disabled={loading}
        onClick={() => (has ? H(!hide) : ctx.edit(t))}
      >
        <Music2 />
        {loading
          ? "Поиск текста"
          : data.err
            ? "LRCLIB недоступен"
            : has
              ? hide
                ? "Показать текст"
                : "Скрыть текст"
              : "Текст не найден"}
      </button>
      <div className="focusDeck" ref={deck}>
        <div className="bigArt">
          {art.map((url) =>
            url ? (
              <img key={url} alt="" src={url} />
            ) : (
              <Art key="fallback" track={{}} />
            ),
          )}
        </div>
        <div className="deckInfo">
          <div className="headline">
            <div>
              <h2 title={t.title}>{t.title}</h2>
              <span>{t.artist}</span>
            </div>
            <Like ctx={ctx} />
          </div>
          <Transport ctx={ctx} />
          <Sound />
        </div>
      </div>
      {shown &&
        (loading ? (
          <div className="words pending" />
        ) : (
          <Lyrics key={trackKey} lines={data.lines} synced={data.synced} />
        ))}
    </section>
  );
}
function Like({ ctx }) {
  return (
    <B active={ctx.t.fav} label="Избранное" onClick={ctx.like}>
      <Heart fill={ctx.t.fav ? "currentColor" : "none"} />
    </B>
  );
}
export function Dock({ ctx }) {
  const t = ctx.t;
  return (
    <footer>
      <div className="current">
        <button
          className="identity"
          aria-label="Открыть плеер"
          onClick={ctx.expand}
        >
          <Art track={t} />
          <div>
            <strong>{t.title}</strong>
            <small>{t.artist}</small>
          </div>
        </button>
        <Like ctx={ctx} />
        <B className="more" label="Данные трека" onClick={() => ctx.edit(t)}>
          <Ellipsis />
        </B>
      </div>
      <Transport ctx={ctx} />
      <div className="tools">
        <B label="Очередь" active={ctx.queued} onClick={ctx.queue}>
          <ListMusic />
        </B>
        <B label="Текст" onClick={ctx.expand}>
          <Mic2 />
        </B>
        <B
          label={ctx.video ? "Версии трека" : "Источник"}
          active={ctx.video || ctx.panel}
          onClick={ctx.side}
        >
          <PanelRight />
        </B>
        <Sound />
        <B label="Развернуть" onClick={ctx.expand}>
          <Maximize2 />
        </B>
      </div>
    </footer>
  );
}
export function useDiscord(id, status) {
  useEffect(() => {
    if (!id) return;
    let last = "",
      seq = 0,
      alive = true,
      timeout,
      debounce;
    async function send() {
      clearTimeout(timeout);
      const n = ++seq,
        s = now(),
        t = s.current;
      const posting = !!(s.playing && t);
      if (!posting || !timeout) {
        status(
          posting
            ? "Подключение к Discord…"
            : "Включено. Статус появится при воспроизведении.",
        );
      }
      try {
        const r = await (
          await post(
            "presence",
            posting
              ? {
                  id,
                  title: t.title,
                  artist: t.artist,
                  position: s.time,
                  duration: s.duration,
                  cover: t.cover,
                }
              : { id },
            AbortSignal.timeout(22000),
          )
        ).json();
        if (!alive || seq !== n || !posting) return;
        status(r.error || r.status);
        timeout = setTimeout(send, r.error ? 12000 : 60000);
      } catch {
        if (alive && seq === n && posting) {
          status("Нет связи с приложением. Повтор через 12 секунд.");
          timeout = setTimeout(send, 12000);
        }
      }
    }
    function update(force = false) {
      const s = now(),
        key = s.playing ? s.current?.url : "";
      if (!force && key === last) return;
      last = key;
      seq++;
      clearTimeout(timeout);
      timeout = undefined;
      clearTimeout(debounce);
      debounce = setTimeout(send, force ? 350 : key ? 90 : 450);
    }
    const tick = () => update(),
      refresh = () => update(true);
    const disconnect = () => navigator.sendBeacon("/presence", "{}");
    events.addEventListener("tick", tick);
    events.addEventListener("seek", refresh);
    events.addEventListener("retry-discord", refresh);
    window.addEventListener("pagehide", disconnect);
    if (now().playing) update();
    else status("Включено. Статус появится при воспроизведении.");
    return () => {
      alive = false;
      clearTimeout(timeout);
      clearTimeout(debounce);
      events.removeEventListener("tick", tick);
      events.removeEventListener("seek", refresh);
      events.removeEventListener("retry-discord", refresh);
      window.removeEventListener("pagehide", disconnect);
      disconnect();
    };
  }, [id]);
}
