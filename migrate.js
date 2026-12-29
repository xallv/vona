import { join } from "node:path";
import { existsSync, mkdtempSync, cpSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
// Read only Vona's previous origin in an isolated profile. No requests leave this browser.
export async function legacy() {
  const root = join(process.env.LOCALAPPDATA, "Vona", "Profile", "Default");
  const idb = "http_127.0.0.1_38764.indexeddb.";
  if (!existsSync(join(root, "IndexedDB", idb + "leveldb")))
    return { songs: [], lists: [] };
  const { chromium } = await import("playwright-core");
  const tmp = mkdtempSync(join(tmpdir(), "vona-transfer-"));
  let context;
  try {
    for (const name of [
      join("IndexedDB", idb + "leveldb"),
      join("IndexedDB", idb + "blob"),
      join("Local Storage", "leveldb"),
    ]) {
      const src = join(root, name);
      if (existsSync(src))
        cpSync(src, join(tmp, "Default", name), {
          recursive: true,
          filter: (f) => !f.endsWith("LOCK") && !f.endsWith("LOG"),
        });
    }
    context = await chromium.launchPersistentContext(tmp, {
      channel: "msedge",
      headless: true,
      serviceWorkers: "block",
    });
    await context.route("**/*", (r) =>
      r.fulfill({ contentType: "text/html", body: "<!doctype html>" }),
    );
    const p = await context.newPage();
    await p.goto("http://127.0.0.1:38764/");
    return await p.evaluate(async () => {
      const db = await new Promise((ok, fail) => {
        const req = indexedDB.open("vona");
        req.onsuccess = () => ok(req.result);
        req.onerror = () => fail(req.error);
      });
      const read = (k) =>
        new Promise((ok, fail) => {
          const r = db.transaction("library").objectStore("library").get(k);
          r.onsuccess = () => ok(r.result || []);
          r.onerror = () => fail(r.error);
        });
      return {
        songs: await read("songs"),
        lists: await read("lists"),
        selection: localStorage.selection,
        volume: localStorage.volume,
      };
    });
  } finally {
    await context?.close();
    rmSync(tmp, { recursive: true, force: true, maxRetries: 3 });
  }
}
