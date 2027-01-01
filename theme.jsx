import { preferred } from "./recording.js";
import { CoverFlow } from "./CoverFlow.jsx";
import { events, historyRows } from "./player.js";
import { useEffect, useState, useRef } from "react";
import { ChevronRight, ImagePlus, Type, Check, Droplet, RotateCcw } from "lucide-react";
import { preference } from "./storage.js";

// Same five controls and initial values as RustyFiles' rf-settings HG_DEFAULT.
const controls = [
  ["frost", "Размытие", 52],
  ["tint", "Затемнение", 50],
  ["refraction", "Преломление", 67],
  ["saturation", "Насыщенность", 62],
  ["surface", "Плотность панелей", 50],
];
const defaults = Object.fromEntries(controls.map(([key, , value]) => [key, value]));
function readGlass() {
  const result = { ...defaults, mode: localStorage.vonaGlass === "on" ? "all" : "off" };
  try {
    const saved = JSON.parse(localStorage.vonaGlassSettings);
    if (["off", "dock", "all"].includes(saved.mode)) result.mode = saved.mode;
    for (const [key] of controls) {
      if (Number.isInteger(saved[key])) result[key] = Math.max(0, Math.min(100, saved[key]));
    }
  } catch {}
  return result;
}
function applyGlass(g) {
  const root = document.documentElement;
  root.classList.toggle("liquid", g.mode === "all");
  root.classList.toggle("dockGlass", g.mode === "dock");
  root.style.setProperty("--frost", g.frost * .21 + "px");
  root.style.setProperty("--glass-light", 1.24 - g.tint * .006);
  root.style.setProperty("--glass-color", g.saturation * 2.4 + "%");
  root.style.setProperty("--panel-density", g.surface * .9 + "%");
  root.dataset.bend = String(g.refraction * .45);
  window.dispatchEvent(new Event("glasschange"));
}
applyGlass(readGlass());

function GlassSettings() {
  const [glass, setGlass] = useState(readGlass);
  function change(patch) {
    const next = { ...glass, ...patch };
    setGlass(next);
    localStorage.vonaGlassSettings = JSON.stringify(next);
    localStorage.vonaGlass = next.mode === "off" ? "off" : "on";
    applyGlass(next);
  }
  return <section className="glassOptions">
    <h3><Droplet size={17} /> HyperGlass</h3>
    <div role="group" aria-label="Где использовать HyperGlass" className="audioChoice">
      {Object.entries({off:"Выкл", dock:"Только плеер", all:"Везде"}).map(([mode, label]) =>
        <button key={mode} data-mode={mode} aria-pressed={glass.mode === mode}
          onClick={() => change({mode})}>{label}</button>)}
    </div>
    {glass.mode !== "off" && <details onToggle={() => window.dispatchEvent(new Event("glasschange"))}>
      <summary>Настроить стекло</summary>
      <div className="glassSample" aria-hidden="true"><div>Vona</div></div>
      {controls.map(([key, label]) => <label key={key}>
        <span>{label}</span>
        <input type="range" min="0" max="100" value={glass[key]} aria-label={label}
          style={{"--pc": glass[key] + "%"}} onChange={e => change({[key]: e.target.valueAsNumber})} />
        <output>{glass[key]}%</output>
      </label>)}
      <button className="link" onClick={() => change(defaults)}><RotateCcw size={14} /> Сбросить параметры</button>
    </details>}
  </section>;
}

function PlaybackSettings() {
  const [skip, setSkip] = useState(localStorage.vonaSkip !== "off");
  const [fallback, setFallback] = useState(localStorage.vonaFallback !== "off");
  const [rows, setRows] = useState(historyRows);
  useEffect(() => {
    const refresh = () => setRows(historyRows());
    events.addEventListener("history", refresh);
    return () => events.removeEventListener("history", refresh);
  }, []);
  return <>
    <button className="glassSwitch" role="switch" aria-checked={skip} onClick={() => {
      localStorage.vonaSkip = skip ? "off" : "on";
      setSkip(!skip);
    }}>Пропускать недоступные треки<i /></button>
    <button className="glassSwitch" role="switch" aria-checked={fallback} onClick={() => {
      localStorage.vonaFallback = fallback ? "off" : "on";
      setFallback(!fallback);
    }}>Искать полную версию при сбое<i /></button>
    <small>Поиск по исполнителю, названию и длительности в SoundCloud и YouTube Music. Выбранная вручную запись сохраняется.</small>
    <details className="failures">
      <summary>Журнал воспроизведения · {rows.length}</summary>
      <small>Здесь хранятся последние 40 ошибок на этом устройстве.</small>
      {rows.map((r) => <p key={r.date}>
        {r.artist} — {r.title}
        <small>{new Date(r.date).toLocaleString("ru-RU")} · {r.source} · {r.position} из {r.duration || "?"} с</small>
        {r.stage && <small>{r.attempt} · {r.stage} · время попытки {r.seconds} с{r.buffered > 0 ? " · загружено " + r.buffered + "%" : ""}</small>}
        {r.error}
      </p>)}
      {!!rows.length && <button className="link" onClick={() => {
        localStorage.removeItem("vonaFailures");
        setRows([]);
      }}>Очистить журнал</button>}
    </details>
  </>;
}
async function fontFace(file) {
  const face = new FontFace("VonaCustom", await file.arrayBuffer());
  return face.load();
}
async function wallpaper(file) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw Error();
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(bitmap.width * scale));
  c.height = Math.max(1, Math.round(bitmap.height * scale));
  c.getContext("2d").drawImage(bitmap, 0, 0, c.width, c.height);
  bitmap.close();
  return new Promise((ok, fail) =>
    c.toBlob((blob) => (blob ? ok(blob) : fail()), "image/webp", 0.92),
  );
}
function tint(src) {
  const image = new Image();
  image.crossOrigin = "anonymous";
  image.src = src;
  return image.decode().then(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 10;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(image, 0, 0, 10, 10);
    const pixels = ctx.getImageData(0, 0, 10, 10).data;
    let rgb = [0, 0, 0],
      sum = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      const p = pixels.slice(i, i + 3);
      const w = 1 + Math.max(...p) - Math.min(...p);
      rgb = rgb.map((v, j) => v + p[j] * w);
      sum += w;
    }
    const hi = Math.max(...rgb) || 1;
    return (
      "rgb(" + rgb.map((x) => Math.round(135 + (120 * x) / hi)).join(",") + ")"
    );
  });
}
export function useTheme(track) {
  const [mode, setMode] = useState(localStorage.background || "dark");
  const [picture, setPicture] = useState(null),
    [font, setFont] = useState(null),
    [error, setError] = useState("");
  const installed = useRef(null);
  const cover = mode === "cover" ? track?.cover : null;
  function change(next) {
    localStorage.background = next;
    setMode(next);
    setError("");
  }
  function install(file, face) {
    if (installed.current) document.fonts.delete(installed.current);
    installed.current = face;
    if (face) document.fonts.add(face);
    document.documentElement.style.setProperty(
      "--font",
      face
        ? 'VonaCustom,Inter,"Segoe UI",sans-serif'
        : 'Inter,"Segoe UI",sans-serif',
    );
    setFont(file?.name);
  }
  useEffect(() => {
    preference("wallpaper")
      .then((blob) => {
        if (blob) setPicture(URL.createObjectURL(blob));
      })
      .catch(() => setError("Не удалось открыть фон"));
    preference("customFont")
      .then(async (file) => {
        if (file) install(file, await fontFace(file));
      })
      .catch(() => setError("Не удалось открыть шрифт"));
  }, []);
  useEffect(
    () => () => {
      if (picture) URL.revokeObjectURL(picture);
    },
    [picture],
  );
  useEffect(() => {
    let alive = true;
    const root = document.documentElement;
    root.style.removeProperty("--accent");
    if (cover)
      tint(cover)
        .then((color) => {
          if (alive) root.style.setProperty("--accent", color);
        })
        .catch(() => {});
    return () => {
      alive = false;
    };
  }, [cover]);
  async function upload(kind, file) {
    setError("");
    try {
      if (file?.size > 25 * 1024 * 1024) {
        setError("Выбери файл до 25 МБ");
        return;
      }
      if (kind === "font") {
        const face = file ? await fontFace(file) : null;
        await preference("customFont", file);
        install(file, face);
      } else {
        const blob = await wallpaper(file);
        await preference("wallpaper", blob);
        setPicture(URL.createObjectURL(blob));
        change("picture");
      }
    } catch {
      setError("Не удалось применить файл. Проверь его формат.");
    }
  }
  const url = cover || (mode === "picture" ? picture : null);
  const backdrop = cover ? (
    <CoverFlow url={cover} className="wallpaper cover" />
  ) : url ? (
    <div
      key={url}
      aria-hidden="true"
      className={"wallpaper " + mode}
      style={{ backgroundImage: "url(" + JSON.stringify(url) + ")" }}
    />
  ) : null;
  return { backdrop, mode, change, font, picture, upload, error };
}
export function Appearance({ theme, rpc }) {
  const [source, select] = useState(preferred);
  const pic = useRef(),
    type = useRef();
  const { mode, change, font, picture, upload, error } = theme;
  const pick = (kind) => (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (file) upload(kind, file);
  };
  return (
    <div className="appearance">
      <h2>Настройки</h2>
      <GlassSettings />
      <h3>Фон приложения</h3>
      <div className="swatches">
        {["dark", "cover", "picture"].map((id, i) => (
          <button
            key={id}
            aria-pressed={mode === id}
            onClick={() =>
              id === "picture" && !picture ? pic.current.click() : change(id)
            }
          >
            <span
              className={"swatch " + id}
              style={
                id === "picture" && picture
                  ? { backgroundImage: "url(" + picture + ")" }
                  : {}
              }
            >
              {id === "picture" && !picture ? <ImagePlus /> : null}
              {mode === id && <Check />}
            </span>
            {["Тёмный", "По обложке", "Свой фон"][i]}
          </button>
        ))}
      </div>
      {mode === "picture" && (
        <button className="replacePic" onClick={() => pic.current.click()}>
          Сменить изображение
        </button>
      )}
      {mode === "cover" && (
        <small>Цвета обложки плавно движутся на фоне и меняются вместе с треком.</small>
      )}
      <input
        ref={pic}
        hidden
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={pick("picture")}
      />
      <h3>Шрифт</h3>
      <div className="fontRow">
        <button onClick={() => type.current.click()}>
          <Type />
          <span>{font || "Inter"}</span>
          <b>Выбрать файл</b>
        </button>
        {font && (
          <button onClick={() => upload("font", null)}>Вернуть Inter</button>
        )}
      </div>
      <input
        ref={type}
        hidden
        type="file"
        accept=".ttf,.otf,.woff,.woff2"
        onChange={pick("font")}
      />
      <h3>Аудио для треков Яндекс Музыки</h3>
      <div className="audioChoice">
        {["SoundCloud", "YouTube Music"].map((name) => (
          <button
            key={name}
            aria-pressed={source === name}
            onClick={() => {
              localStorage.audioPreference = name;
              select(name);
            }}
          >
            {name}
          </button>
        ))}
      </div>
      <small>
        Применится при следующем запуске трека. Выбранные вручную версии
        сохранятся.
      </small>
      {error && <p role="alert">{error}</p>}
      <PlaybackSettings />
      <button className="discordRow" onClick={rpc}>
        Discord Rich Presence
        <ChevronRight />
      </button>
    </div>
  );
}
