import { Client } from "@xhayper/discord-rpc";
let client,
  appId,
  timer,
  pending = Promise.resolve();
function detach() {
  const old = client;
  client = null;
  old?.destroy().catch(() => {});
}
async function update({ id, title, artist, cover, position, duration }) {
  clearTimeout(timer);
  if (!title || (client && appId !== id)) {
    if (client) {
      try {
        await client.user?.clearActivity();
      } catch {
        detach();
      }
      if (id !== appId) detach();
    }
    if (!title) return { status: "Статус скрыт" };
  }
  if (!/^\d{17,20}$/.test(id))
    return { error: "Некорректный ID приложения Discord" };
  let phase = "connect";
  try {
    if (!client?.user) {
      detach();
      appId = id;
      const next = (client = new Client({ clientId: id }));
      next.on("error", () => {});
      next.on("disconnected", () => {
        if (client === next) client = null;
      });
      await next.login();
    }
    if (!client?.user) throw Error();
    phase = "publish";
    const start = Date.now() - Math.floor(1000 * (position || 0));
    const activity = {
      type: 2,
      statusDisplayType: 1, // Use state (artist) in compact Discord statuses.
      details: String(title).slice(0, 125),
      state: String(artist || "Vona").slice(0, 125),
      startTimestamp: new Date(start),
    };
    if (duration > position)
      activity.endTimestamp = new Date(start + 1000 * duration);
    if (cover?.startsWith("https://")) activity.largeImageKey = cover;
    let response;
    try {
      response = await client.user.setActivity(activity);
    } catch (e) {
      if (!activity.largeImageKey || !client?.user) throw e;
      delete activity.largeImageKey;
      response = await client.user.setActivity(activity);
    }
    if (!response?.name) throw Error("Missing acknowledgement");
    timer = setTimeout(() => presence({}), 125000);
    return {
      confirmed: true,
      status:
        "Discord подтвердил активность " +
        response.name +
        (activity.largeImageKey ? "" : " без обложки"),
    };
  } catch (e) {
    detach();
    const code = Number.isInteger(e?.code) ? " (" + e.code + ")" : "";
    return {
      error:
        (phase === "connect"
          ? "Нет связи с приложением Discord"
          : "Discord не подтвердил статус") +
        code +
        ". Повтор через 12 секунд.",
    };
  }
}
export function presence(data) {
  pending = pending.then(
    () => update(data),
    () => update(data),
  );
  return pending;
}
