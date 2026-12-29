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
import { join } from "node:path";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("../", import.meta.url)));
if (process.platform !== "win32" || process.arch !== "x64")
  throw Error("Windows x64 and x64 Node.js required");
// Let Windows PowerShell load its own modules when invoked from PowerShell 7.
delete process.env.PSModulePath;
const run = (exe, ...args) => execFileSync(exe, args, { stdio: "inherit" });
const hash = (path) =>
  createHash("sha256").update(readFileSync(path)).digest("hex");
const version = readFileSync("rust-preview/Cargo.toml", "utf8").match(
  /^version = "([^"]+)"/m,
)?.[1];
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
run(process.execPath, "assets.mjs");
run("powershell.exe", "-NoProfile", "-File", "rust-preview/build.ps1");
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

const prefix = "Vona-Rust-" + version;
const notices = [
  "react",
  "react-dom",
  "scheduler",
  "@fontsource-variable/inter",
  "lucide-react",
  "lucide",
  "simple-icons",
].flatMap((name) => {
  const root = join("node_modules", name);
  return readdirSync(root)
    .filter((f) => /^(license|notice)/i.test(f))
    .map((f) => name + "\n" + readFileSync(join(root, f), "utf8"));
});
writeFileSync(join(work, "Notices.txt"), notices.join("\n\n"));
const setup = prefix + "-Setup-x64.exe";
run(
  join(work, "nsis-3.11", "makensis.exe"),
  "/V2",
  "/INPUTCHARSET",
  "UTF8",
  "/DVERSION=" + version,
  "/DWORK=" + work,
  "/DOUTPUT=" + join(process.cwd(), "release", setup),
  "rust-preview/setup.nsi",
);

const files = [setup, "Vona-Rust-Preview.exe"];
writeFileSync(
  "release/" + prefix + "-SHA256SUMS.txt",
  files
    .map((name) => hash(join("release", name)) + "  " + name + "\n")
    .join(""),
);
console.log("Built release/" + setup);
