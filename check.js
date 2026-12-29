import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import assert from "node:assert/strict";
mkdirSync(".temp", { recursive: true });
const server = spawn(process.execPath, ["server.js", "--test"], {
  stdio: "inherit",
});
const browser = await chromium.launch({
  channel: "msedge",
  args: ["--mute-audio"],
});
try {
  const p = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  p.setDefaultTimeout(16000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message.slice(0, 200)));
  const snap = async (name) => {
    await p.waitForTimeout(720);
    await p.screenshot({ path: ".temp/" + name + ".jpg", quality: 85 });
  };
  await p.goto("http://127.0.0.1:38765/");
  await p.waitForSelector("textarea");
  await snap("first");
  assert.ok(
    await p
      .locator('img[src="/yandex.svg"]')
      .evaluate((el) => el.naturalWidth > 0),
  );
  assert.ok(
    await p
      .locator(".logo i")
      .evaluate((el) => getComputedStyle(el).maskImage.includes("mark.svg")),
  );
  const before = await p.locator(".bars svg").innerHTML();
  await p.locator(".bars").hover();
  await p.waitForTimeout(500);
  assert.notEqual(before, await p.locator(".bars svg").innerHTML());
  await p.fill("textarea", "https://soundcloud.com/porter-robinson/likes");
  await p.click(".submit");
  await p.waitForSelector(".track");
  await p.reload();
  await p.waitForSelector(".track");
  console.log(
    "restored",
    await p.innerText("h1"),
    await p.locator(".track").count(),
  );
  await snap("collection");
  await p.click(".preferences");
  await snap("appearance");
  await p.locator(".appearance input").first().setInputFiles(".temp/first.jpg");
  await p.waitForSelector(".wallpaper.picture");
  await p
    .locator(".appearance input")
    .last()
    .setInputFiles(
      "node_modules/@fontsource-variable/inter/files/inter-cyrillic-wght-normal.woff2",
    );
  await p.waitForSelector(".fontRow button:nth-child(2)");
  await p.reload();
  await p.waitForSelector(".wallpaper.picture");
  await p.waitForFunction(() =>
    getComputedStyle(document.body).fontFamily.includes("VonaCustom"),
  );
  await p.click(".preferences");
  await p.getByText("Вернуть Inter").click();
  await p.getByText("По обложке", { exact: true }).click();
  await p.keyboard.press("Escape");
  await p.waitForSelector("dialog", { state: "hidden" });
  console.log("theme OK");
  assert.ok(await p.evaluate(() => document.fonts.check("16px Inter", "Тест")));
  assert.equal(await p.locator(".track").count(), 7);
  await p.click('[aria-label="Удалить плейлист"]');
  await p.getByText("Отмена", { exact: true }).click();
  assert.equal(await p.locator("nav>button:not(.preferences)").count(), 3);
  await p.click('[aria-label="Удалить плейлист"]');
  await p.getByText("Удалить", { exact: true }).click();
  await p.waitForSelector("dialog", { state: "hidden" });
  await p.reload();
  await p.waitForSelector(".track");
  assert.equal(await p.locator("nav>button:not(.preferences)").count(), 2);
  assert.equal(await p.locator(".track").count(), 7);
  console.log("Inter + cancel / delete / reload OK");
  await p.click(".add");
  await p.fill(
    "textarea",
    "https://soundcloud.com/porter-robinson/something-comforting",
  );
  await p.click(".submit");
  await p.waitForSelector("dialog", { state: "hidden" });
  let lyricsRequests = 0,
    rpcEvents = 0;
  p.on("request", (r) => {
    if (r.url().endsWith("/lyrics")) lyricsRequests++;
    if (r.url().endsWith("/presence") && r.postDataJSON()?.title) rpcEvents++;
  });
  await p.locator(".track").first().click();
  await p.waitForSelector("footer");
  await p.waitForTimeout(7800);
  await snap("playing");
  console.log(
    "color",
    await p.evaluate(() =>
      document.documentElement.style.getPropertyValue("--accent"),
    ),
  );
  assert.equal(lyricsRequests, 1);
  console.time("cached lyrics open");
  await p.click(".identity");
  await p.waitForSelector(".words button");
  console.timeEnd("cached lyrics open");
  assert.equal(lyricsRequests, 1);
  const offset = await p
    .locator(".words")
    .evaluate((el) => el.firstElementChild.offsetTop / el.clientHeight);
  assert.ok(offset < 0.16);
  await p.waitForFunction(
    () => document.querySelector(".scrub span").textContent !== "0:00",
    null,
    { timeout: 39000 },
  );
  await p.locator(".words button").nth(2).click();
  await p.waitForSelector(".words .lit");
  await p.mouse.move(0, 0);
  await snap("synced");
  assert.ok(rpcEvents >= 1);
  await p.click(".collapse");
  await p.waitForTimeout(600);
  await p.click(".identity");
  await p.waitForSelector(".words button");
  assert.equal(lyricsRequests, 1);
  console.log("progress", await p.innerText(".scrub"));
  await p.click(".lyricToggle");
  await snap("solo");
  const focus = await p.locator(".focus").elementHandle();
  await p.locator('.focus [aria-label="Дальше"]').click();
  await p.waitForTimeout(300);
  assert.ok(
    await focus.evaluate(
      (el) => el.isConnected && getComputedStyle(el).opacity === "1",
    ),
  );
  assert.ok(
    (await p.locator(".focus .headline h2").innerText()) !==
      "Something Comforting",
  );
  await p.click(".collapse");
  await p.waitForTimeout(600);
  await p.click('[aria-label="Перемешать"]');
  await p.click('[aria-label="Очередь"]');
  assert.equal(await p.locator(".track").count(), 8);
  await p.setViewportSize({ width: 390, height: 790 });
  await snap("small");
  await p.setViewportSize({ width: 1000, height: 720 });
  await p.click(".add");
  assert.equal(await p.locator(".services span").count(), 2);
  await p.locator("input[type=file]").setInputFiles({
    name: "sample.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        title: "Тестовый плейлист",
        tracks: [
          {
            id: 70,
            albumId: 4,
            title: "Something Comforting",
            durationMs: 282000,
            artists: [{ name: "Porter Robinson" }],
          },
        ],
      }),
    ),
  });
  await p.waitForSelector("dialog", { state: "hidden" });
  assert.equal(await p.innerText("h1"), "Тестовый плейлист");
  assert.equal(await p.locator(".track").count(), 1);
  await snap("yandex-file");
  await p.click('[aria-label="Изменить плейлист"]');
  await p.fill(".playlistEdit input:not([type=file])", "Новый список");
  await p
    .locator(".playlistEdit input[type=file]")
    .setInputFiles(".temp/first.jpg");
  await p.waitForSelector(".coverPick img[src^=data]");
  await snap("edit-list");
  await p.click(".playlistEdit .primary");
  await p.waitForSelector("dialog", { state: "hidden" });
  await p.reload();
  await p.waitForSelector("nav button[title=Новый\\ список] img[src^=data]");
  assert.equal(await p.innerText("h1"), "Новый список");
  const candidate = {
    artist: "Porter Robinson",
    title: "Something Comforting (Audio)",
    source: "SoundCloud",
    duration: 282,
    url: "https://soundcloud.com/porter-robinson/something-comforting",
  };
  let searches = 0;
  await p.route("**/search", (route) => {
    searches++;
    assert.equal(route.request().postDataJSON().source, "SoundCloud");
    return route.fulfill({ json: [candidate] });
  });
  await p.click(".track");
  await p.waitForSelector(".chooseVersion .results button");
  await snap("choose");
  await p.click(".chooseVersion .results button");
  await p.waitForSelector("#widget.sc iframe", { state: "attached" });
  await p.reload();
  await p.click(".track");
  await p.waitForSelector("#widget.sc iframe", { state: "attached" });
  assert.equal(searches, 1);
  await p.unroute("**/search");
  await p.reload();
  await p.click(".track .icon");
  await p.getByText("Подбирать автоматически", { exact: true }).click();
  await p.waitForSelector("dialog", { state: "hidden" });
  console.log("playlist cover, name and recording persisted");

  await p.click(".preferences");
  await p.waitForSelector(".audioChoice button:first-child[aria-pressed=true]");
  await p.click(".audioChoice button:last-child");
  await p.keyboard.press("Escape");
  await p.click(".track");
  await p.waitForSelector("#widget.yt iframe", { timeout: 26000 });
  await snap("yt");
  await p.waitForFunction(
    () =>
      document
        .querySelector("footer .scrub span")
        ?.textContent?.match(/0:0[1-9]/),
    null,
    { timeout: 26000 },
  );
  console.log("YouTube Music playback OK");
  await p.click(".identity");
  await snap("yt-full");
  await p.click(".collapse");
  await p.waitForTimeout(600);
  await p.click(".preferences");
  await p.click(".audioChoice button:first-child");
  await p.keyboard.press("Escape");
  await p.click(".track");
  await p.waitForSelector("#widget iframe.sc, #widget.sc iframe", {
    state: "attached",
    timeout: 20000,
  });
  assert.equal(await p.locator("#widget").isVisible(), false);
  await p.waitForFunction(() =>
    document
      .querySelector("aside .external")
      ?.textContent.includes("SoundCloud"),
  );
  await p.waitForFunction(
    () =>
      document
        .querySelector("footer .scrub span")
        ?.textContent?.match(/0:0[1-9]/),
    null,
    { timeout: 26000 },
  );
  console.log("Yandex playback OK");
  assert.deepEqual(errors, []);
  console.log("OK");
} finally {
  await browser.close();
  server.kill();
}
