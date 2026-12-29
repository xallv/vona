import { useState, useRef, useEffect } from "react";
import { Pencil, Search, SkipForward, ImagePlus } from "lucide-react";
import { versions } from "./recording.js";
import { Art, Source } from "./panels.jsx";

export function ChooseVersion({ issue, choose, skip }) {
  const { track } = issue;
  const [source, setSource] = useState(issue.source);
  const [query, setQuery] = useState(track.artist + " " + track.title);
  const [rows, setRows] = useState(issue.rows);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const serial = useRef(0);
  async function search(service) {
    const id = ++serial.current;
    setSource(service);
    setRows(null);
    setError("");
    try {
      const hits = await versions(track, service, query.trim());
      if (id === serial.current) setRows(hits);
    } catch {
      if (id === serial.current) {
        setRows([]);
        setError("Поиск недоступен. Попробуй другой источник.");
      }
    }
  }
  useEffect(() => {
    if (!issue.rows) search(issue.source);
  }, [issue]);
  async function pick(row) {
    setSaving(true);
    try {
      await choose(row);
    } catch {
      setSaving(false);
      setError("Не удалось сохранить выбор");
    }
  }
  return (
    <div className="chooseVersion">
      <h2>Выбери запись</h2>
      <small>
        {issue.error} · {track.title} — {track.artist}
      </small>
      <div className="audioChoice">
        {["SoundCloud", "YouTube Music"].map((name) => (
          <button
            key={name}
            aria-pressed={name === source}
            onClick={() => search(name)}
          >
            <Source name={name} />
            {name}
          </button>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          search(source);
        }}
      >
        <input
          aria-label="Поиск записи"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button aria-label="Найти запись">
          <Search />
        </button>
      </form>
      <div className="results" key={source}>
        {rows?.map((row) => (
          <button key={row.url} disabled={saving} onClick={() => pick(row)}>
            <Art track={row} />
            <span>
              {row.title}
              <small>{row.artist}</small>
            </span>
            <time>
              {row.duration
                ? Math.floor(row.duration / 60) +
                  ":" +
                  String(row.duration % 60).padStart(2, "0")
                : ""}
            </time>
          </button>
        ))}
        {!rows ? (
          <p>Поиск…</p>
        ) : !rows.length && !error ? (
          <p>Нет результатов. Измени запрос или источник.</p>
        ) : null}
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="actions">
        <small>Vona запомнит выбранную запись</small>
        <button disabled={saving} onClick={skip}>
          Пропустить <SkipForward />
        </button>
      </div>
    </div>
  );
}

async function coverImage(file) {
  if (
    file.size > 25 * 1024 * 1024 ||
    !/^image\/(png|jpeg|webp)$/.test(file.type)
  )
    throw Error();
  const bitmap = await createImageBitmap(file);
  try {
    const c = document.createElement("canvas");
    const side = Math.min(bitmap.width, bitmap.height);
    c.width = c.height = Math.min(800, side);
    c.getContext("2d").drawImage(
      bitmap,
      (bitmap.width - side) / 2,
      (bitmap.height - side) / 2,
      side,
      side,
      0,
      0,
      c.width,
      c.height,
    );
    return c.toDataURL("image/webp", 0.91);
  } finally {
    bitmap.close();
  }
}
export function PlaylistEdit({ list, save, children, close }) {
  const [name, setName] = useState(list.customName || list.name);
  const [cover, setCover] = useState(list.customCover);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef();
  async function upload(e) {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      setCover(await coverImage(file));
    } catch {
      setError("Выбери JPEG, PNG или WebP до 25 МБ");
    } finally {
      setBusy(false);
    }
  }
  async function submit(e) {
    e.preventDefault();
    if (busy || !name.trim()) return;
    setBusy(true);
    try {
      await save({
        ...list,
        customName: name.trim() === list.name ? undefined : name.trim(),
        customCover: cover,
      });
    } catch {
      setError("Не удалось сохранить плейлист");
      setBusy(false);
    }
  }
  return (
    <form className="playlistEdit" onSubmit={submit}>
      <h2>Изменить плейлист</h2>
      <div className="coverRow">
        <button
          className="coverPick"
          type="button"
          aria-label="Выбрать обложку"
          disabled={busy}
          onClick={() => input.current.click()}
        >
          {cover ? <img src={cover} alt="" /> : children}
          <Pencil />
        </button>
        <input
          hidden
          ref={input}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={upload}
        />
        <div>
          <button
            type="button"
            disabled={busy}
            onClick={() => input.current.click()}
          >
            <ImagePlus />
            Сменить обложку
          </button>
          {cover && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setCover(undefined)}
            >
              Вернуть коллаж
            </button>
          )}
        </div>
      </div>
      <label>
        Название плейлиста
        <input
          autoFocus
          maxLength={150}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      <div className="actions">
        <button type="button" onClick={close}>
          Отмена
        </button>
        <button className="primary" disabled={!name.trim() || busy}>
          Сохранить
        </button>
      </div>
    </form>
  );
}
