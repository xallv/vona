import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("../", import.meta.url)));
if (process.platform !== "win32" || process.arch !== "x64")
  throw Error("Windows x64 and x64 Node.js required");
// Let Windows PowerShell load its own modules when invoked from PowerShell 7.
delete process.env.PSModulePath;
const run = (exe, ...args) => execFileSync(exe, args, { stdio: "inherit" });
const hash = (path) =>
  createHash("sha256").update(readFileSync(path)).digest("hex");
const json = (file) => JSON.parse(readFileSync(file, "utf8"));
const { version } = json("package.json");
if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error("Expected major.minor.patch");
mkdirSync("release", { recursive: true });
mkdirSync(".temp", { recursive: true });
async function get(path, url, expected) {
  if (!existsSync(path)) {
    console.log("Downloading", url);
    const r = await fetch(url, { signal: AbortSignal.timeout(180000) });
    if (!r.ok) throw Error(url + " HTTP " + r.status);
    writeFileSync(path, new Uint8Array(await r.arrayBuffer()));
  }
  if (expected && hash(path) !== expected)
    throw Error("Unexpected SHA-256: " + path);
}
run(process.execPath, "test.js");
run(
  "powershell.exe",
  "-NoProfile",
  "-ExecutionPolicy",
  "Bypass",
  "-File",
  "build.ps1",
  "-Distribution",
);
const nodeVersion = "24.21.0";
const nodeHash =
  "ba4e6d110e8c1592a1ecd390f6b05f3da124b13871a5be62b341a07a853c6c32";
let runtime = process.execPath;
if (hash(runtime) !== nodeHash) {
  runtime = ".temp/node-" + nodeVersion + ".exe";
  await get(
    runtime,
    "https://nodejs.org/dist/v" + nodeVersion + "/win-x64/node.exe",
    nodeHash,
  );
}
await get(
  ".temp/node-license.txt",
  "https://raw.githubusercontent.com/nodejs/node/v" + nodeVersion + "/LICENSE",
  "5888dbb9a1d2b18f2c3e6c5f6af1b39de658372b402a0577b002777f14c62ace",
);
await get(
  ".temp/nsis.zip",
  "https://downloads.sourceforge.net/project/nsis/NSIS%203/3.11/nsis-3.11.zip",
  "c7d27f780ddb6cffb4730138cd1591e841f4b7edb155856901cdf5f214394fa1",
);
await get(
  ".temp/WebView2Setup.exe",
  "https://go.microsoft.com/fwlink/p/?LinkId=2124703",
);
run(
  "powershell.exe",
  "-NoProfile",
  "-Command",
  "$s=Get-AuthenticodeSignature .temp/WebView2Setup.exe; if($s.Status -ne 'Valid' -or $s.SignerCertificate.Subject -notlike 'CN=Microsoft Corporation,*'){throw 'Invalid WebView2 signature'}",
);
const work = mkdtempSync(join(process.cwd(), ".temp", "release-"));
run("tar.exe", "-xf", ".temp/nsis.zip", "-C", work);
const files = new Map();
function copy(source, name = source) {
  const dest = join(name);
  if (/["$\r\n]/.test(dest) || dest.startsWith("..") || dest.includes(":"))
    throw Error("Invalid destination " + dest);
  files.set(dest, resolve(source));
}
for (const file of [
  "Vona.exe",
  "Microsoft.Web.WebView2.Core.dll",
  "Microsoft.Web.WebView2.WinForms.dll",
  "WebView2Loader.dll",
])
  copy(".temp/binary/" + file, file);
for (const file of [
  "index.html",
  "style.css",
  "mark.svg",
  "yandex.svg",
  "server.js",
  "core.js",
  "migrate.js",
  "presence.js",
  "sources.js",
  "yandex.js",
  "youtube.js",
  "dist/Vona.ico",
  "dist/app.js",
  "dist/bars.js",
])
  copy(file);
writeFileSync(
  join(work, "package.json"),
  JSON.stringify({ name: "vona", version, type: "module", private: true }),
);
copy(join(work, "package.json"), "package.json");
copy(runtime, "runtime/node.exe");
copy(".temp/node-license.txt", "licenses/Node.txt");
copy(".temp/wv/LICENSE.txt", "licenses/WebView2.txt");
copy(".temp/wv/NOTICE.txt", "licenses/WebView2-NOTICE.txt");
copy(join(work, "nsis-3.11", "COPYING"), "licenses/NSIS.txt");
copy("packaging/Sapphire-LICENSE.md", "licenses/Sapphire.md");
for (const subset of ["cyrillic", "latin"])
  copy(
    "node_modules/@fontsource-variable/inter/files/inter-" +
      subset +
      "-wght-normal.woff2",
  );
const bundled = [
  "react",
  "react-dom",
  "scheduler",
  "lucide",
  "lucide-react",
  "simple-icons",
  "@fontsource-variable/inter",
];
for (const [path, pkg] of Object.entries(json("package-lock.json").packages)) {
  if (!path || (pkg.dev && path !== "node_modules/playwright-core")) continue;
  if (
    !path.startsWith("node_modules/") ||
    path.includes("..") ||
    json(path + "/package.json").version !== pkg.version
  )
    throw Error("Run npm ci: " + path);
  const name = path.slice(13);
  if (bundled.includes(name)) {
    for (const file of readdirSync(path).filter((f) =>
      /license|notice/i.test(f),
    ))
      copy(
        path + "/" + file,
        "licenses/" + name.replace("/", "-") + "-" + file,
      );
  } else {
    for (const entry of readdirSync(path, {
      recursive: true,
      withFileTypes: true,
    })) {
      if (
        !entry.isFile() ||
        entry.name.endsWith(".map") ||
        entry.name.endsWith(".d.ts")
      )
        continue;
      const file = join(entry.parentPath, entry.name);
      if (
        name === "playwright-core" &&
        /^(bin|lib\\(?:vite|tools))\\/.test(relative(path, file))
      )
        continue;
      copy(file);
    }
  }
}
const install = [],
  uninstall = [],
  dirs = new Set();
for (const [file, src] of files) {
  const dir = dirname(file);
  for (let parent = dir; parent !== "."; parent = dirname(parent))
    dirs.add(parent);
  install.push(
    'SetOutPath "$INSTDIR\\' + dir + '"',
    'File "/oname=' +
      file.split("\\").at(-1) +
      '" "' +
      src.replaceAll("$", "$$$$") +
      '"',
  );
  uninstall.push('Delete "$INSTDIR\\' + file + '"');
}
for (const dir of [...dirs].sort((a, b) => b.length - a.length))
  uninstall.push('RMDir "$INSTDIR\\' + dir + '"');
writeFileSync(join(work, "install.nsh"), "\ufeff" + install.join("\r\n"));
writeFileSync(join(work, "remove.nsh"), "\ufeff" + uninstall.join("\r\n"));
const out = "Vona-" + version + "-Setup-x64.exe";
run(
  join(work, "nsis-3.11", "makensis.exe"),
  "/V2",
  "/INPUTCHARSET",
  "UTF8",
  "/DVERSION=" + version,
  "/DWORK=" + work,
  "/DOUTPUT=" + join(process.cwd(), "release", out),
  "packaging/setup.nsi",
);
writeFileSync(
  "release/" + out + ".sha256",
  hash("release/" + out) + "  " + out + "\n",
);
console.log("Built release/" + out);
