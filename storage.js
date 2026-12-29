export const post = (path, data = {}, signal) =>
  fetch("/" + path, { method: "POST", body: JSON.stringify(data), signal });
const ping = () => post("alive").catch(() => {});
if (typeof window !== "undefined") {
  ping();
  setInterval(ping, 30000);
}
let db;
async function supported(data) {
  const songs = data.songs.filter((t) =>
    ["SoundCloud", "Яндекс Музыка"].includes(t.source),
  );
  if (songs.length === data.songs.length) return data;
  const urls = new Set(songs.map((t) => t.url));
  const lists = data.lists
    .map((l) => ({ ...l, ids: l.ids.filter((id) => urls.has(id)) }))
    .filter((l) => l.ids.length);
  // Archive the complete pre-migration snapshot outside the visible library.
  await new Promise((ok, fail) => {
    const tx = db.transaction("library", "readwrite");
    const table = tx.objectStore("library");
    table.put(data, "archive-before-two-sources");
    table.put(songs, "songs");
    table.put(lists, "lists");
    tx.oncomplete = ok;
    tx.onabort = () => fail(tx.error);
  });
  if (
    !lists.some((l) => l.url === localStorage.selection) &&
    localStorage.selection !== "fav"
  )
    localStorage.selection = "all";
  return { songs, lists };
}
export async function load() {
  db = await new Promise((ok, fail) => {
    const req = indexedDB.open("vona", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("library");
    req.onsuccess = () => ok(req.result);
    req.onerror = () => fail(req.error);
  });
  const read = (k) =>
    new Promise((ok, fail) => {
      const req = db.transaction("library").objectStore("library").get(k);
      req.onsuccess = () => ok(req.result || []);
      req.onerror = () => fail(req.error);
    });
  const [songs, lists] = await Promise.all([read("songs"), read("lists")]);
  if (window.chrome?.webview && !songs.length && !localStorage.migrated) {
    const previous = await (await post("migrate")).json();
    if (previous.error) throw Error(previous.error);
    if (previous.songs?.length) {
      await save(previous);
      if (previous.selection) localStorage.selection = previous.selection;
      if (previous.volume != null) localStorage.volume = previous.volume;
    }
    localStorage.migrated = "1";
    return supported(previous);
  }
  return supported({ songs, lists });
}
export function save({ songs, lists }) {
  return new Promise((ok, fail) => {
    const tx = db.transaction("library", "readwrite");
    tx.oncomplete = ok;
    tx.onabort = () => fail(tx.error);
    const store = tx.objectStore("library");
    store.put(songs, "songs");
    store.put(lists, "lists");
  });
}
export async function importer(raw, signal, progress) {
  const items = new Map(),
    groups = [],
    notes = [];
  const links = raw.replace(/\[[^\]\n]*\]\((https?:\/\/[^\s)]+)\)/g, "$1");
  for (const link of new Set(links.trim().split(/\s+/))) {
    const url = link.startsWith("http") ? link : "https://" + link;
    const ids = new Set();
    let collection,
      expected,
      done = false;
    try {
      const r = await post("import", { url }, signal);
      let buf = "";
      for await (const part of r.body.pipeThrough(new TextDecoderStream())) {
        buf += part;
        const split = buf.split("\n");
        buf = split.pop();
        for (const s of split) {
          const data = JSON.parse(s);
          if (data.error) throw Error(data.error);
          if (data.done) done = true;
          if (data.collection) {
            collection = data.collection;
            expected = data.expected;
          }
          for (const t of data.tracks || []) {
            items.set(t.url, t);
            ids.add(t.url);
          }
          progress({
            name: collection?.name || "Добавляем треки",
            n: ids.size,
            total: expected,
          });
        }
      }
      if (!done) throw Error("Соединение прервано");
      if (expected > ids.size)
        notes.push(
          "Сервис вернул " + ids.size + " из " + expected + " записей.",
        );
      if (collection?.limited)
        notes.push(
          "Добавлена открытая часть плейлиста. Список может быть неполным.",
        );
    } catch (e) {
      notes.push(signal.aborted ? "Импорт остановлен." : e.message);
    }
    if (collection && ids.size) groups.push({ ...collection, ids: [...ids] });
    if (signal.aborted) break;
  }
  return { items: [...items.values()], groups, notes };
}
export function merge(db, { items, groups }) {
  const seen = new Set(db.songs.map((t) => t.url)),
    date = new Date().toISOString();
  const fresh = new Map(
    items.filter((t) => t.source === "Яндекс Музыка").map((t) => [t.url, t]),
  );
  const songs = items
    .filter((t) => !seen.has(t.url))
    .map((t) => ({ ...t, added: t.added || date }))
    .concat(
      db.songs.map((t) =>
        fresh.has(t.url) && t.artist === "Яндекс Музыка"
          ? { ...t, ...fresh.get(t.url) }
          : t,
      ),
    );
  const lists = new Map(db.lists.map((t) => [t.url, t]));
  for (const g of groups)
    lists.set(g.url, {
      ...g,
      customName: lists.get(g.url)?.customName,
      customCover: lists.get(g.url)?.customCover,
      ids: [...new Set([...g.ids, ...(lists.get(g.url)?.ids || [])])],
    });
  return { songs, lists: [...lists.values()] };
}

export function preference(key, value) {
  return new Promise((ok, fail) => {
    const tx = db.transaction(
      "library",
      value === undefined ? "readonly" : "readwrite",
    );
    const table = tx.objectStore("library");
    const req = value === undefined ? table.get(key) : table.put(value, key);
    tx.oncomplete = () => ok(req.result);
    tx.onabort = () => fail(tx.error);
  });
}
