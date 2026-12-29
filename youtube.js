// Only the song shelf is requested. Playback uses the standard YouTube embed.
export function songsFromSearch(data) {
  const songs = new Map();
  function visit(node) {
    if (!node || typeof node !== "object") return;
    const item = node.musicResponsiveListItemRenderer;
    if (!item) {
      for (const child of Object.values(node)) visit(child);
      return;
    }
    const id = item.playlistItemData?.videoId;
    if (!/^[\w-]{11}$/.test(id || "")) return;
    const [title, meta] = (item.flexColumns || []).map(
      (c) =>
        c.musicResponsiveListItemFlexColumnRenderer?.text?.runs
          ?.map((r) => r.text)
          .join("") || "",
    );
    if (!title || !meta) return;
    const fields = meta.split(/\s*•\s*/);
    const clock = fields.at(-1);
    const duration = /^\d+(?::\d\d){1,2}$/.test(clock)
      ? clock.split(":").reduce((n, s) => 60 * n + Number(s), 0)
      : 0;
    songs.set(id, {
      id,
      source: "YouTube Music",
      url: "https://music.youtube.com/watch?v=" + id,
      artist: fields[0],
      title,
      duration,
      cover: "https://i.ytimg.com/vi/" + id + "/mqdefault.jpg",
    });
  }
  visit(data.contents);
  return [...songs.values()];
}
export async function searchMusic(query) {
  const date = new Date().toISOString().slice(0, 10).replaceAll("-", "");
  const response = await fetch(
    "https://music.youtube.com/youtubei/v1/search?prettyPrint=false",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(10500),
      body: JSON.stringify({
        context: {
          client: {
            clientName: "WEB_REMIX",
            clientVersion: "1." + date + ".01.00",
            hl: "en",
          },
        },
        query,
        params: "EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D",
      }),
    },
  );
  if (!response.ok) throw Error("YouTube Music HTTP " + response.status);
  return songsFromSearch(await response.json());
}
