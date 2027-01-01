import { ChooseVersion, PlaylistEdit } from "./choices.jsx";
import { Pencil } from "lucide-react";
import { useTheme, Appearance } from "./theme.jsx";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  Minus,
  Square,
  Library,
  Trash2,
  Search,
  Palette,
  Heart,
  Plus,
  Clock3,
  ArrowDownWideNarrow,
  Play,
  Shuffle,
  Ellipsis,
  RefreshCw,
  ListPlus,
  PanelRight,
  X,
  ExternalLink,
  AudioLines,
  Pause,
  Music2,
} from "lucide-react";
import { load, save, merge } from "./storage.js";
import { Art, B, Dialog, Edit, Settings, Import, Source } from "./panels.jsx";
import { Dock, Focus, clock, useDiscord } from "./deck.jsx";
import { play, now, events, toggle, preload } from "./player.js";
import { shuffle } from "./core.js";
const subscribe = (fn) => {
  events.addEventListener("tick", fn);
  return () => events.removeEventListener("tick", fn);
};
const count = (n) =>
  n +
  " " +
  ({ one: "трек", few: "трека", many: "треков" }[
    new Intl.PluralRules("ru").select(n)
  ] || "треков");
function Covers({ items, cover }) {
  if (cover)
    return (
      <div className="covers">
        <img src={cover} alt="" />
      </div>
    );
  return (
    <div className={"covers " + (items.length >= 4 ? "mosaic" : "")}>
      {items.length >= 4 ? (
        items.slice(0, 4).map((t, i) => <Art key={i} track={t} />)
      ) : (
        <Art track={items[0]} />
      )}
    </div>
  );
}
function Rows({ tracks, ctx, start }) {
  const ref = useRef(),
    [top, Y] = useState(0),
    [size, S] = useState(16);
  const playing = useSyncExternalStore(subscribe, () => now().playing);
  useEffect(() => {
    const el = ref.current,
      observer = new ResizeObserver(() =>
        S(Math.ceil(el.clientHeight / 61) + 5),
      );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    ref.current.scrollTop = 0;
    Y(0);
  }, [tracks]);
  const a = Math.max(0, Math.floor(top / 61) - 2);
  return (
    <>
      <div className="row labels">
        <span>#</span>
        <span>Название</span>
        <span>Источник</span>
        <span>Добавлено</span>
        <Clock3 />
      </div>
      <div
        ref={ref}
        className="scroll"
        onScroll={(e) => Y(e.currentTarget.scrollTop)}
      >
        {!tracks.length && <p className="empty">Треков нет</p>}
        <div style={{ height: tracks.length * 61, position: "relative" }}>
          {tracks.slice(a, a + size).map((t, j) => {
            const current = ctx.t?.url === t.url,
              i = a + j;
            return (
              <div
                key={i + t.url}
                style={{ top: i * 61 }}
                className={"row track " + (current ? "chosen" : "")}
                tabIndex={0}
                role="button"
                onKeyDown={(e) => {
                  if (e.key === "Enter" && e.target === e.currentTarget)
                    start(i);
                }}
                onClick={() => start(i)}
              >
                <span className="num">
                  {current && playing ? <AudioLines /> : i + 1}
                </span>
                <div className="by">
                  <Art track={t} />
                  <div>
                    <strong>{t.title}</strong>
                    <small>{t.artist}</small>
                  </div>
                </div>
                <span className="provider">
                  <Source name={t.source} />
                  {t.source}
                </span>
                <span className="date">
                  {t.added
                    ? new Date(t.added).toLocaleDateString("ru-RU")
                    : "—"}
                </span>
                <span>{t.duration ? clock(t.duration) : "—"}</span>
                <B
                  label="Настроить трек"
                  onClick={(e) => {
                    e.stopPropagation();
                    ctx.edit(t);
                  }}
                >
                  <Ellipsis />
                </B>
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}
function App({ initial }) {
  const [db, D] = useState(initial),
    [selection, select] = useState(localStorage.selection || "all"),
    [query, Q] = useState(""),
    [sort, O] = useState(false),
    [modal, M] = useState(null),
    [notice, N] = useState(""),
    [full, F] = useState(false),
    [panel, P] = useState(true),
    [queue, U] = useState([]),
    [index, I] = useState(0),
    [mixed, Z] = useState(false),
    [repeat, R] = useState(false),
    [rpc, G] = useState(localStorage.discordEnabled !== "off"),
    [status, H] = useState(rpc ? "" : "Отключено"),
    [binding, L] = useState("");
  const { songs, lists } = db,
    empty = !songs.length,
    group = lists.find((x) => x.url === selection),
    queued = selection === "queue";
  const byUrl = useMemo(() => new Map(songs.map((t) => [t.url, t])), [songs]);
  const t = byUrl.get(queue[index]?.url) || queue[index];
  const title =
    group?.customName ||
    group?.name ||
    (queued ? "Очередь" : selection === "fav" ? "Избранное" : "Все треки");
  const collection = useMemo(
    () =>
      group
        ? group.ids.map((id) => byUrl.get(id)).filter(Boolean)
        : queued
          ? queue.map((x) => byUrl.get(x.url) || x)
          : selection === "fav"
            ? songs.filter((x) => x.fav)
            : songs,
    [db, group, selection, queued, queued ? queue : null],
  );
  const tracks = useMemo(() => {
    let a = collection.filter((x) =>
      (x.title + " " + x.artist + " " + (x.album || ""))
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
    );
    return sort ? a.sort((a, b) => a.title.localeCompare(b.title, "ru")) : a;
  }, [collection, query, sort]);
  const minutes = useMemo(
    () =>
      Math.floor(
        collection.reduce((sum, t) => sum + (t.duration || 0), 0) / 60,
      ),
    [collection],
  );
  const error = useSyncExternalStore(subscribe, () => now().error);
  const issue = useSyncExternalStore(subscribe, () => now().issue);
  const [dismissed, dismiss] = useState(null);
  const skipped = useRef(0);
  const recovering = useRef(false);
  const running = useSyncExternalStore(subscribe, () => now().playing);
  const next = queue[index + 1] || (repeat ? queue[0] : null);
  useEffect(() => {
    if (running && next && next.url !== t?.url) return preload(byUrl.get(next.url) || next);
  }, [running, next, t?.url, byUrl]);
  const blocked = issue && issue !== dismissed && issue.track.url === t?.url &&
    (issue.offline || skipped.current >= 2 || recovering.current);
  const autoSkip = issue && !blocked && issue !== dismissed && localStorage.vonaSkip !== "off" &&
    issue.track.url === t?.url && skipped.current < queue.length - 1 &&
    (repeat || index < queue.length - 1);
  useEffect(() => {
    if (!autoSkip) return;
    toast("«" + issue.track.title + "» · " + issue.error + ". Пропускаю");
    const timeout = setTimeout(() => {
      if (now().issue !== issue || localStorage.vonaSkip === "off") return;
      skipped.current++;
      start(queue, (index + 1) % queue.length, mixed, true);
    }, 2500);
    return () => clearTimeout(timeout);
  }, [autoSkip, issue, queue, index, mixed]);
  useEffect(() => {
    if (!blocked || recovering.current || localStorage.vonaSkip === "off") return;
    function resume() {
      if (navigator.onLine === false || now().issue !== issue || localStorage.vonaSkip === "off") return;
      recovering.current = true;
      play(issue.track);
    }
    const timer = setTimeout(resume, 15000);
    window.addEventListener("online", resume);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("online", resume);
    };
  }, [blocked, issue]);
  const choosing =
    !blocked && !autoSkip && issue && issue !== dismissed && t?.url === issue.track.url && !modal;
  const timer = useRef();
  function toast(msg) {
    clearTimeout(timer.current);
    N(msg);
    timer.current = setTimeout(() => N(""), 7500);
  }
  function focus(value) {
    if (
      document.startViewTransition &&
      !matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      document.startViewTransition(() => flushSync(() => F(value)));
    } else F(value);
  }
  function go(key) {
    select(key);
    Q("");
    O(false);
    if (key !== "queue") localStorage.selection = key;
  }
  function start(a, i = 0, mix = false, skipping = false) {
    if (!a[i]) return;
    if (!skipping) {
      skipped.current = 0;
      recovering.current = false;
    }
    U(a);
    I(i);
    Z(mix);
    play(byUrl.get(a[i].url) || a[i]);
  }
  function step(n, auto = false) {
    if (!queue.length || (auto && !repeat && index === queue.length - 1))
      return;
    start(queue, (index + n + queue.length) % queue.length, mixed);
  }
  function append(a) {
    if (!queue.length) start(a);
    else U([...queue, ...a]);
    toast("Добавлено в очередь — " + a.length);
    M(null);
  }
  async function commit(next) {
    await save(next);
    D(next);
  }
  async function imported(result) {
    const next = merge(db, result);
    await commit(next);
    go(result.groups.length === 1 ? result.groups[0].url : "all");
    M(null);
    toast(
      [
        "Новых треков — " + (next.songs.length - songs.length),
        ...result.notes,
      ].join(". "),
    );
  }
  async function update(track) {
    const next = {
      ...db,
      songs: byUrl.has(track.url)
        ? songs.map((x) => (x.url === track.url ? track : x))
        : [track, ...songs],
    };
    try {
      await commit(next);
      M(null);
      if (track.url === t?.url && track.alternate?.url !== t.alternate?.url)
        play(track);
    } catch {
      toast("Не удалось сохранить изменения");
    }
  }
  async function choose(row) {
    const selected = { ...t, alternate: row };
    await commit({
      ...db,
      songs: byUrl.has(t.url)
        ? songs.map((x) => (x.url === t.url ? selected : x))
        : [selected, ...songs],
    });
    skipped.current = 0;
    play(selected);
  }
  async function deleteList() {
    if (!group) return;
    try {
      await commit({ ...db, lists: lists.filter((l) => l.url !== group.url) });
      go("all");
      M(null);
      toast("Плейлист удалён. Треки остались в медиатеке.");
    } catch {
      M(null);
      toast("Не удалось удалить плейлист");
    }
  }
  function remove(x) {
    if (!confirm("Удалить «" + x.title + "» из медиатеки?")) return;
    commit({
      songs: songs.filter((y) => y.url !== x.url),
      lists: lists
        .map((l) => ({ ...l, ids: l.ids.filter((id) => id !== x.url) }))
        .filter((l) => l.ids.length),
    })
      .then(() => {
        M(null);
        go("all");
      })
      .catch(() => toast("Ошибка сохранения"));
  }
  useDiscord(rpc ? "1587101718947172524" : "", H);
  useEffect(() => {
    const end = () => step(1, true),
      key = (e) => {
        const code = e.code || e.key;
        if (["MediaPlayPause", "MediaTrackNext", "MediaTrackPrevious"].includes(code)) {
          e.preventDefault();
          if (e.repeat) return;
          if (!t) start(tracks);
          else if (code === "MediaPlayPause") toggle();
          else step(code === "MediaTrackNext" ? 1 : -1);
          return;
        }
        if (modal || choosing || e.target.closest("input,textarea,select"))
          return;
        if (e.key === "Escape" && full) focus(false);
        if (e.code === "Space" && !e.repeat) {
          e.preventDefault();
          if (t) toggle();
          else start(tracks);
        }
      };
    events.addEventListener("ended", end);
    window.addEventListener("keydown", key);
    return () => {
      events.removeEventListener("ended", end);
      window.removeEventListener("keydown", key);
    };
  });
  const recording = useSyncExternalStore(subscribe, () => now().recording);
  const lastError = useRef("");
  const video = recording?.source === "YouTube Music";
  const theme = useTheme(t);
  useEffect(() => {
    if (error && !issue) toast(error);
    else {
      const stale = lastError.current;
      N((previous) => (previous === stale ? "" : previous));
    }
    lastError.current = error;
  }, [error, issue]);
  const ctx = {
    t,
    step,
    mixed,
    repeat,
    cycle: () => R(!repeat),
    remix: () => start(shuffle(queue), 0, true),
    edit: (x) => M({ track: x }),
    expand: () => focus(true),
    close: () => focus(false),
    like: () => update({ ...t, fav: !t.fav }),
    queued,
    queue: () => go(queued ? localStorage.selection || "all" : "queue"),
    panel,
    video,
    side: () => (video ? M({ track: t }) : P(!panel)),
  };
  const add = () => {
    L("");
    M("add");
  };
  const info = t && (panel || video);
  const mark = (
    <div className="logo">
      <i aria-hidden="true" />
      Vona
    </div>
  );
  return (
    <div
      className={
        "app " +
        (video ? "video " : "") +
        (t ? "listening " : "") +
        (window.chrome?.webview ? "native" : "")
      }
    >
      {theme.backdrop}
      {window.chrome?.webview && (
        <div className="windowControls">
          {["w", "e", "n", "nw", "ne", "s", "sw", "se"].map((direction, i) => (
            <div
              key={direction}
              className={"resizeEdge " + direction}
              onPointerDown={(e) => {
                if (e.button === 0) {
                  e.preventDefault();
                  window.chrome.webview.postMessage(i + 1);
                }
              }}
            />
          ))}
          <B
            label="Свернуть окно"
            onClick={() => window.chrome.webview.postMessage("min")}
          >
            <Minus />
          </B>
          <B
            label="Размер окна"
            onClick={() => window.chrome.webview.postMessage("max")}
          >
            <Square />
          </B>
          <B
            label="Закрыть Vona"
            onClick={() => window.chrome.webview.postMessage("close")}
          >
            <X />
          </B>
        </div>
      )}
      {empty ? (
        <main className="welcome">
          <header>
            {mark}
            <B label="Настройки" onClick={() => M("settings")}>
              <Palette />
            </B>
          </header>
          <Import first finish={imported} />
        </main>
      ) : (
        <>
          <header>
            {mark}
            <label className="search">
              <Search />
              <input
                placeholder="Поиск в плейлисте"
                value={query}
                onChange={(e) => Q(e.target.value)}
              />
              {query && (
                <B label="Сбросить" onClick={() => Q("")}>
                  <X />
                </B>
              )}
            </label>
            <div className="actions">
              <button onClick={add} className="add">
                <Plus />
                Добавить
              </button>
            </div>
          </header>
          <main className={"layout " + (info ? "triple" : "")}>
            <nav>
              <div className="navTitle">
                <Library />
                <strong>Медиатека</strong>
                <B label="Импорт" onClick={add}>
                  <Plus />
                </B>
              </div>
              <button
                title="Все треки"
                className={selection === "all" ? "on" : ""}
                onClick={() => go("all")}
              >
                <span className="tile">
                  <Music2 />
                </span>
                <div>
                  Все треки<small>{count(songs.length)}</small>
                </div>
              </button>
              <button
                title="Избранное"
                className={selection === "fav" ? "on" : ""}
                onClick={() => go("fav")}
              >
                <span className="tile fav">
                  <Heart fill="currentColor" />
                </span>
                <div>
                  Избранное
                  <small>{count(songs.filter((x) => x.fav).length)}</small>
                </div>
              </button>
              {lists.map((l) => (
                <button
                  key={l.url}
                  title={l.customName || l.name}
                  className={selection === l.url ? "on" : ""}
                  onClick={() => go(l.url)}
                >
                  <Covers
                    cover={l.customCover}
                    items={l.ids.slice(0, 4).map((x) => byUrl.get(x))}
                  />
                  <div>
                    {l.customName || l.name}
                    <small>{count(l.ids.length)}</small>
                  </div>
                </button>
              ))}
              <button
                title="Оформление и настройки"
                className="preferences"
                onClick={() => M("settings")}
              >
                <Palette />
                <div>Настройки</div>
              </button>
            </nav>
            <article>
              <section className="banner" key={selection}>
                <div
                  className="wash"
                  style={{
                    backgroundImage:
                      "url(" +
                      JSON.stringify(
                        group?.customCover ||
                          collection[0]?.cover ||
                          "/mark.svg",
                      ) +
                      ")",
                  }}
                />
                <Covers cover={group?.customCover} items={collection} />
                <div className="desc">
                  <h1 title={title}>{title}</h1>
                  <p>
                    {count(collection.length)}
                    {minutes > 0 &&
                      "  /  " +
                        (minutes >= 60
                          ? Math.floor(minutes / 60) + " ч "
                          : "") +
                        (minutes % 60) +
                        " мин"}
                  </p>
                  <div className="actions">
                    <button
                      className="primary"
                      disabled={!tracks.length}
                      onClick={() => start(tracks)}
                    >
                      <Play fill="currentColor" />
                      Слушать
                    </button>
                    <B
                      label="Перемешать"
                      disabled={!tracks.length}
                      onClick={() => start(shuffle(tracks), 0, true)}
                    >
                      <Shuffle />
                    </B>
                    <B
                      label="Добавить в очередь"
                      disabled={!tracks.length}
                      onClick={() => append(tracks)}
                    >
                      <ListPlus />
                    </B>
                    {group && (
                      <B
                        label="Изменить плейлист"
                        onClick={() => M("edit-list")}
                      >
                        <Pencil />
                      </B>
                    )}
                    {group && !group.local && (
                      <B
                        label="Обновить плейлист"
                        onClick={() => {
                          L(group.url);
                          M("add");
                        }}
                      >
                        <RefreshCw />
                      </B>
                    )}
                    <B
                      label="Сортировка по названию"
                      active={sort}
                      onClick={() => O(!sort)}
                    >
                      <ArrowDownWideNarrow />
                    </B>
                    {group && (
                      <B
                        label="Удалить плейлист"
                        className="danger"
                        onClick={() => M("delete-list")}
                      >
                        <Trash2 />
                      </B>
                    )}
                  </div>
                </div>
              </section>
              <Rows tracks={tracks} ctx={ctx} start={(i) => start(tracks, i)} />
            </article>
            {info && (
              <aside>
                <div className="navTitle">
                  Сейчас играет
                  {video ? (
                    <B label="Выбрать версию" onClick={() => ctx.edit(t)}>
                      <Ellipsis />
                    </B>
                  ) : (
                    <B label="Закрыть панель" onClick={() => P(false)}>
                      <X />
                    </B>
                  )}
                </div>
                {video ? (
                  <div className="preview" />
                ) : (
                  <button className="preview" onClick={ctx.expand}>
                    <Art track={t} />
                  </button>
                )}
                <h2>{t.title}</h2>
                <p>{t.artist}</p>
                <a
                  className="external"
                  href={recording?.url || t.url}
                  target="_blank"
                  rel="noreferrer"
                >
                  <Source name={recording?.source || t.source} />
                  {recording?.source || t.source}
                  <ExternalLink />
                </a>
                <button className="link" onClick={ctx.expand}>
                  Развернуть плеер
                </button>
              </aside>
            )}
          </main>
        </>
      )}
      {t && <Dock ctx={ctx} />}
      {full && t && <Focus ctx={ctx} />}
      {blocked && !modal && (
        <Dialog close={() => dismiss(issue)}>
          <h2>Очередь приостановлена</h2>
          <p>{issue.offline ? "Нет подключения к сети." : "Не удалось запустить несколько треков подряд."}
            {" "}{issue.track.title} — {issue.error}.
          </p>
          {!recovering.current && localStorage.vonaSkip !== "off" && (
            <p>{issue.offline ? "Повторю при появлении сети." : "Повторю этот трек через 15 секунд."} Закрытие окна отменит повтор.</p>
          )}
          <div className="actions">
            <button onClick={() => dismiss(issue)}>Остановить</button>
            <button className="primary" onClick={() => start(queue, index, mixed)}>Повторить сейчас</button>
          </div>
        </Dialog>
      )}
      {choosing && (
        <Dialog close={() => dismiss(issue)}>
          <ChooseVersion
            issue={issue}
            choose={choose}
            skip={() => {
              dismiss(issue);
              if (queue.length > 1) step(1, true);
            }}
          />
        </Dialog>
      )}
      {modal && (
        <Dialog close={() => M(null)}>
          {modal === "edit-list" && group ? (
            <PlaylistEdit
              list={group}
              close={() => M(null)}
              save={async (list) => {
                await commit({
                  ...db,
                  lists: lists.map((l) => (l.url === list.url ? list : l)),
                });
                M(null);
              }}
            >
              <Covers items={collection} />
            </PlaylistEdit>
          ) : modal === "delete-list" && group ? (
            <div className="confirmDelete">
              <h2>Удалить плейлист?</h2>
              <p>
                «{title}» исчезнет из списка плейлистов Vona. Треки останутся в
                медиатеке, избранном и очереди. Оригинал на сервисе сохранится.
              </p>
              <div className="actions">
                <button autoFocus onClick={() => M(null)}>
                  Отмена
                </button>
                <button className="danger" onClick={deleteList}>
                  Удалить
                </button>
              </div>
            </div>
          ) : modal === "settings" ? (
            <Appearance theme={theme} rpc={() => M("rpc")} />
          ) : modal === "rpc" ? (
            <Settings
              rpc={rpc}
              retry={() => events.dispatchEvent(new Event("retry-discord"))}
              status={status}
              change={(id) => {
                localStorage.discordEnabled = id ? "on" : "off";
                G(id);
                H(id ? "Статус появится при воспроизведении" : "Отключено");
              }}
            />
          ) : modal === "add" ? (
            <Import initial={binding} finish={imported} />
          ) : (
            <Edit
              t={modal.track}
              save={update}
              remove={() => remove(modal.track)}
              append={() => append([modal.track])}
            />
          )}
        </Dialog>
      )}
      {notice && (
        <div role="status" className="toast" onClick={() => N("")}>
          {notice}
        </div>
      )}
    </div>
  );
}
document.addEventListener("contextmenu", (e) => {
  if (!e.target.closest("input,textarea")) e.preventDefault();
});
const root = createRoot(document.getElementById("root"));
load()
  .then((initial) => root.render(<App initial={initial} />))
  .catch(() =>
    root.render(<p>Не удалось открыть медиатеку. Перезапусти Vona.</p>),
  );
