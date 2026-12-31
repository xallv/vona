import { preferred } from "./recording.js";
import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  Clipboard,
  Link2,
  Settings2,
  X,
  Music2,
  LoaderCircle,
  Trash2,
  ExternalLink,
} from "lucide-react";
import { siSoundcloud, siYoutubemusic } from "simple-icons";
import { savedYandex } from "./yandex.js";
import { importer, post } from "./storage.js";
const services = {
  SoundCloud: siSoundcloud,
  "Яндекс Музыка": null,
};
export function Source({ name }) {
  if (name === "Яндекс Музыка")
    return <img src="/yandex.svg" alt={name} className="brand" />;
  const s = name === "YouTube Music" ? siYoutubemusic : services[name];
  return s ? (
    <svg
      aria-label={name}
      className="brand"
      viewBox="0 0 24 24"
      fill={"#" + s.hex}
    >
      <path d={s.path} />
    </svg>
  ) : (
    <Music2 className="brand" />
  );
}
export function Art({ track }) {
  const [broken, set] = useState(false);
  useEffect(() => set(false), [track?.cover]);
  return track?.cover && !broken ? (
    <img loading="lazy" src={track.cover} alt="" onError={() => set(true)} />
  ) : (
    <span className="missing">
      <Music2 />
    </span>
  );
}
export function B({
  label,
  children,
  onClick,
  active,
  className = "",
  ...rest
}) {
  return (
    <button
      type="button"
      className={"icon " + className + (active ? " selected" : "")}
      aria-label={label}
      title={label}
      onClick={onClick}
      {...rest}
    >
      {children}
    </button>
  );
}
function Bars() {
  const ref = useRef();
  useEffect(() => {
    const stage = ref.current;
    const handle = window.bars.mount(
      {
        stage,
        svg: stage.querySelector("svg"),
        read: document.createElement("span"),
      },
      28,
    );
    return () => handle.destroy();
  }, []);
  return (
    <div ref={ref} className="bars" aria-hidden="true">
      <svg viewBox="0 0 400 320" />
    </div>
  );
}
export function Dialog({ children, close }) {
  const ref = useRef();
  useEffect(() => {
    const el = ref.current;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="inside">
        <B className="close" label="Закрыть" onClick={close}>
          <X />
        </B>
        {children}
      </div>
    </dialog>
  );
}
export function Import({ finish, first = false, initial = "" }) {
  const [raw, set] = useState(initial),
    [err, error] = useState(""),
    [progress, update] = useState(null),
    job = useRef(),
    fileInput = useRef();
  async function fromFile(e) {
    const file = e.target.files[0];
    if (!file) return;
    e.target.value = "";
    error("");
    try {
      await finish(await savedYandex(file));
    } catch (ex) {
      error(
        ex instanceof SyntaxError
          ? "Не удалось прочитать JSON. Проверь формат файла."
          : ex.message,
      );
    }
  }
  useEffect(() => () => job.current?.abort(), []);
  const submit = async (e) => {
    e.preventDefault();
    if (!raw.trim() || progress) return;
    job.current = new AbortController();
    update({ name: "Подключаемся", n: 0 });
    error("");
    try {
      const result = await importer(raw, job.current.signal, update);
      if (!result.items.length)
        error(
          result.notes.join(" ") ||
            "Нет доступных треков. Проверь ссылку и доступ к коллекции.",
        );
      else await finish(result);
    } catch (e) {
      error(e.message);
    } finally {
      update(null);
    }
  };
  return (
    <div className={"import " + (first ? "first" : "")}>
      {first && <Bars />}
      <h1>{first ? "Импортируй музыку" : "Добавить музыку"}</h1>
      <p>
        Вставь ссылку на профиль SoundCloud для импорта лайков
        <br />
        или добавь треки и плейлисты по ссылкам
      </p>
      <form onSubmit={submit}>
        <div className="field">
          <Link2 />
          <textarea
            rows={raw.includes("\n") ? 3 : 1}
            value={raw}
            disabled={!!progress}
            onChange={(e) => set(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submit(e);
              }
            }}
            aria-label="Ссылки"
            placeholder="Ссылка на профиль, плейлист или трек"
          />
          {raw ? (
            <B label="Очистить" onClick={() => set("")}>
              <X />
            </B>
          ) : (
            <B
              label="Вставить из буфера"
              onClick={async () => {
                try {
                  set(await navigator.clipboard.readText());
                } catch {
                  error("Вставь ссылку с помощью Ctrl + V");
                }
              }}
            >
              <Clipboard />
            </B>
          )}
        </div>
        {progress ? (
          <div className="progress">
            <div>
              <LoaderCircle className="spin" />
              {progress.name} {progress.n}
              {progress.total ? " / " + progress.total : ""}
            </div>
            <button type="button" onClick={() => job.current.abort()}>
              Остановить
            </button>
          </div>
        ) : (
          <button className="primary submit" disabled={!raw.trim()}>
            Импортировать <ArrowRight />
          </button>
        )}
      </form>
      {err && <p role="alert">{err}</p>}
      <input
        hidden
        type="file"
        ref={fileInput}
        accept=".htm,.html,.json"
        onChange={fromFile}
      />
      <button
        className="fileImport"
        disabled={!!progress}
        onClick={() => fileInput.current.click()}
      >
        Яндекс Музыка из файла HTML или JSON
      </button>
      <div className="services">
        {Object.keys(services).map((name) => (
          <span key={name}>
            <Source name={name} />
            {name}
          </span>
        ))}
      </div>
    </div>
  );
}
export function Settings({ rpc, change, status, retry }) {
  const [label, setLabel] = useState(localStorage.discordLabel === "vona" ? "vona" : "music");
  return (
    <>
      <h2>Discord Rich Presence</h2>
      <p>
        Во время воспроизведения Discord показывает название, исполнителя,
        обложку и время трека. На паузе статус скрывается.
      </p>
      <div className="audioChoice rpcLabel" role="group" aria-label="Подпись в Discord">
        {["music", "vona"].map((key) => (
          <button key={key} type="button" aria-pressed={label === key}
            onClick={() => {
              if (key === label) return;
              localStorage.discordLabel = key;
              setLabel(key);
              if (rpc) retry();
            }}>
            {key === "music" ? "Слушает музыку" : "Слушает Vona"}
          </button>
        ))}
      </div>
      <div className="actions">
        <span role="status">{status}</span>
        <button className="primary" onClick={() => change(!rpc)}>
          {rpc ? "Отключить" : "Включить"}
        </button>
      </div>
      {rpc && status.includes("Повтор") && (
        <button className="link" onClick={retry}>Повторить сейчас</button>
      )}
    </>
  );
}
export function Edit({ t, save, remove, append }) {
  const [title, T] = useState(t.title),
    [artist, A] = useState(t.artist),
    [results, R] = useState(null),
    [msg, M] = useState("");
  const update = (alternate) => save({ ...t, title, artist, alternate });
  const requestId = useRef(0);
  async function search(source) {
    const id = ++requestId.current;
    R(null);
    M("Поиск…");
    try {
      const r = await (
        await post("search", { source, query: artist + " " + title })
      ).json();
      if (id !== requestId.current) return;
      if (!Array.isArray(r)) throw Error();
      R(r);
      M(r.length ? "Выбери запись · " + source : "Совпадений нет");
    } catch {
      if (id === requestId.current) M("Поиск недоступен");
    }
  }
  return (
    <>
      <h2>Данные трека</h2>
      <a className="external" href={t.url} target="_blank" rel="noreferrer">
        <Source name={t.source} />
        {t.source}
        <ExternalLink />
      </a>
      <label>
        Название
        <input value={title} onChange={(e) => T(e.target.value)} />
      </label>
      <label>
        Исполнитель
        <input value={artist} onChange={(e) => A(e.target.value)} />
      </label>
      <div className="actions">
        {(t.source === "Яндекс Музыка"
          ? ["SoundCloud", "YouTube Music"]
          : ["SoundCloud"]
        ).map((source) => (
          <button key={source} onClick={() => search(source)}>
            <Source name={source} />
            {source}
          </button>
        ))}
        <button onClick={append}>В очередь</button>
      </div>
      {t.source === "Яндекс Музыка" && (
        <small>Источник звука · {t.alternate?.source || preferred()}</small>
      )}
      {t.alternate && (
        <button onClick={() => update(null)}>
          {t.source === "Яндекс Музыка"
            ? "Подбирать автоматически"
            : "Вернуть оригинал"}
        </button>
      )}
      {msg && <p>{msg}</p>}
      <div className="results">
        {results?.map((r) => (
          <button key={r.url} onClick={() => update(r)}>
            <Art track={r} />
            <span>
              {r.title}
              <small>
                {r.artist}{" "}
                {r.duration
                  ? " · " +
                    Math.floor(r.duration / 60) +
                    ":" +
                    String(r.duration % 60).padStart(2, "0")
                  : ""}
              </small>
            </span>
          </button>
        ))}
      </div>
      <div className="actions">
        <B label="Удалить из медиатеки" onClick={remove}>
          <Trash2 />
        </B>
        <button
          className="primary"
          disabled={!title.trim() || !artist.trim()}
          onClick={() => update(t.alternate)}
        >
          Сохранить
        </button>
      </div>
    </>
  );
}
