import sharp from "sharp";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { build } from "esbuild";
mkdirSync("dist", { recursive: true });
const bench = readFileSync("hairline-equalizer.html", "utf8");
const kernel = bench.slice(
  bench.indexOf("/* hairline kernel"),
  bench.indexOf("</script>", bench.indexOf("/* hairline kernel")),
);
if (!kernel.includes("var HL =") || kernel.includes("</script>"))
  throw Error("Check hairline kernel");
writeFileSync(
  "dist/bars.js",
  "(function(){" +
    kernel +
    "\nfunction hairline(figure){window.bars=figure}\n" +
    readFileSync("equalizer.js", "utf8") +
    "\n})();",
);
const mark = readFileSync("mark.svg", "utf8").replace(
  "<g fill",
  '<rect width="256" height="256" rx="60" fill="#141616"/><g fill',
);
const sizes = [16, 20, 24, 28, 32, 36, 40, 44, 48, 56, 64, 80, 96, 128, 256];
let hdr = Buffer.alloc(6 + 16 * sizes.length),
  offset = hdr.length;
hdr.writeUInt16LE(1, 2);
hdr.writeUInt16LE(sizes.length, 4);
const parts = [hdr];
for (const [i, n] of sizes.entries()) {
  // Snap small bars to whole physical pixels so Windows never blends their sides.
  const w = Math.max(2, Math.round(n * 0.132));
  const pitch = Math.round(n * 0.1875);
  const shapes = [-2, -1, 0, 1, 2]
    .map((i) => {
      const d = Math.abs(i);
      const x = Math.floor((n - w) / 2) + i * pitch;
      const y = Math.round(n * [0.5, 0.3, 0.125][d]);
      const h = Math.round(n * [0.375, 0.43, 0.44][d]);
      return (
        '<rect x="' +
        x +
        '" y="' +
        y +
        '" width="' +
        w +
        '" height="' +
        h +
        '" rx="' +
        w / 2 +
        '" fill="#d4ffa1"/>'
      );
    })
    .join("");
  const small =
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
    n +
    '" height="' +
    n +
    '"><rect width="' +
    n +
    '" height="' +
    n +
    '" rx="' +
    n * 0.23 +
    '" fill="#141616"/>' +
    shapes +
    "</svg>";
  const png = await sharp(Buffer.from(n <= 64 ? small : mark))
    .resize(n)
    .png()
    .toBuffer();
  const p = 6 + i * 16;
  hdr[p] = hdr[p + 1] = n % 256;
  hdr.writeUInt16LE(1, p + 4);
  hdr.writeUInt16LE(32, p + 6);
  hdr.writeUInt32LE(png.length, p + 8);
  hdr.writeUInt32LE(offset, p + 12);
  offset += png.length;
  parts.push(png);
}
writeFileSync("dist/Vona.ico", Buffer.concat(parts));
await build({
  entryPoints: ["app.jsx"],
  bundle: true,
  minify: true,
  outfile: "dist/app.js",
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
});
