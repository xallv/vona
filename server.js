import { searchMusic } from "./youtube.js";
import http from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { resolve, lyrics, search } from "./sources.js";
import { presence } from "./presence.js";
const native = process.argv.includes("--native");
const port = native ? 38766 : process.argv.includes("--test") ? 38765 : 38764;
const host = "127.0.0.1:" + port,
  origin = "http://" + host;
const files = {
  "/": "index.html",
  "/app.js": "dist/app.js",
  "/favicon.ico": "dist/Vona.ico",
  "/mark.svg": "mark.svg",
  "/yandex.svg": "yandex.svg",
  "/bars.js": "dist/bars.js",
  "/ru.woff2":
    "node_modules/@fontsource-variable/inter/files/inter-cyrillic-wght-normal.woff2",
  "/en.woff2":
    "node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2",
  "/core.js": "core.js",
  "/style.css": "style.css",
};
let last = Date.now();
const server = http.createServer(async (req, res) => {
  if (
    req.headers.host !== host ||
    (req.headers.origin && req.headers.origin !== origin)
  )
    return res.writeHead(403).end();
  const file = Object.hasOwn(files, req.url) && files[req.url];
  if (file) {
    res.setHeader(
      "Content-Security-Policy",
      "frame-ancestors 'none'; object-src 'none'; base-uri 'none'; script-src 'self' https://w.soundcloud.com https://www.youtube.com; frame-src https://w.soundcloud.com https://www.youtube.com; img-src blob: 'self' https: data:",
    );
    res.setHeader(
      "Content-Type",
      {
        html: "text/html",
        svg: "image/svg+xml",
        woff2: "font/woff2",
        ico: "image/x-icon",
        css: "text/css",
        js: "text/javascript",
        json: "application/json",
      }[file.split(".").pop()] + "; charset=utf-8",
    );
    return res.end(readFileSync(new URL(file, import.meta.url)));
  }
  if (req.method !== "POST" || req.headers.origin !== origin)
    return res.writeHead(404).end();
  if (req.url === "/alive") {
    last = Date.now();
    return res.end();
  }
  res.setHeader("Content-Type", "application/json");
  try {
    let body = "";
    req.setEncoding("utf8");
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 8000) throw Error("Слишком длинная ссылка");
    }
    const data = JSON.parse(body);
    if (native && req.url === "/migrate") {
      const { legacy } = await import("./migrate.js");
      return res.end(JSON.stringify(await legacy()));
    }
    if (req.url === "/presence" && process.argv.includes("--test"))
      return res.end(JSON.stringify({ status: "Тестовый режим" }));
    if (req.url === "/presence")
      return res.end(JSON.stringify(await presence(data)));
    if (req.url === "/search")
      return res.end(
        JSON.stringify(
          await (data.source === "YouTube Music" ? searchMusic : search)(
            data.query,
          ),
        ),
      );
    if (req.url === "/lyrics")
      return res.end(JSON.stringify(await lyrics(data)));
    if (req.url === "/import") {
      for await (const tracks of resolve(data.url, (expected, collection) =>
        res.write(JSON.stringify({ expected, collection }) + "\n"),
      )) {
        if (res.destroyed) return;
        res.write(JSON.stringify({ tracks }) + "\n");
      }
      return res.end('{"done":true}\n');
    }
    res.writeHead(404).end();
  } catch (e) {
    res.end(JSON.stringify({ error: e.message }) + "\n");
  }
});
function open() {
  const edge = [
    process.env["ProgramFiles(x86)"],
    process.env.ProgramFiles,
    process.env.LOCALAPPDATA,
  ]
    .filter(Boolean)
    .map((d) => join(d, "Microsoft/Edge/Application/msedge.exe"))
    .find(existsSync);
  if (!edge) throw Error("Требуется Microsoft Edge");
  spawn(
    edge,
    [
      "--app=" + origin,
      "--user-data-dir=" + join(process.env.LOCALAPPDATA, "Vona", "Profile"),
      "--no-first-run",
      "--no-default-browser-check",
      "--window-size=1220,820",
    ],
    { detached: true, stdio: "ignore" },
  ).unref();
}
server.on("error", async (e) => {
  if (native || process.argv.includes("--test")) throw e;
  if (
    e.code === "EADDRINUSE" &&
    (await fetch(origin)).headers.get("content-type")?.includes("html") &&
    (await (await fetch(origin)).text()).includes("<title>Vona</title>")
  )
    open();
  else throw e;
});
server.listen(port, "127.0.0.1", () => {
  if (native) {
    console.log("ready");
    process.stdin.resume();
    process.stdin.on("end", () => {
      setTimeout(() => process.exit(), 1800);
      presence({}).finally(() => process.exit());
    });
    return;
  }
  if (!process.argv.includes("--test")) {
    open();
    setInterval(() => {
      if (Date.now() - last > 180000) process.exit();
    }, 15000).unref();
  }
});
