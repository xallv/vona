use regex::Regex;
use serde_json::{Value as V, json};
use std::{collections::HashSet, io::Read, sync::LazyLock, time::Duration};
use url::Url;
type R<T> = Result<T, String>;
type Emit<'a> = dyn Fn(V) -> R<()> + 'a;
static HTTP: LazyLock<ureq::Agent> = LazyLock::new(|| {
    ureq::AgentBuilder::new().redirects(0).timeout(Duration::from_secs(17)).user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/133.0.0.0 Safari/537.36").build()
});
fn network(e: ureq::Error) -> String {
    match e {
        ureq::Error::Status(451, _) => "Сервис недоступен в этом регионе".into(),
        ureq::Error::Status(n, _) => format!("Сервис ответил HTTP {n}"),
        ureq::Error::Transport(t) => format!("Ошибка сети: {:?}", t.kind()),
    }
}
fn text(v: &V) -> &str {
    v.as_str().unwrap_or("")
}
fn list(v: &V) -> &[V] {
    v.as_array().map(Vec::as_slice).unwrap_or_default()
}
fn id(v: &V) -> String {
    v.as_u64()
        .map(|n| n.to_string())
        .unwrap_or_else(|| text(v).to_owned())
}
fn body(resp: ureq::Response) -> R<String> {
    let mut data = String::new();
    resp.into_reader()
        .take(32 * 1024 * 1024)
        .read_to_string(&mut data)
        .map_err(|_| "Не удалось прочитать ответ")?;
    Ok(data)
}
fn parse(s: &str) -> R<V> {
    serde_json::from_str(s).map_err(|_| "Некорректный ответ сервиса".into())
}
fn get(req: ureq::Request) -> R<V> {
    parse(&body(req.call().map_err(network)?)?)
}
fn prefix(s: &str) -> Option<V> {
    serde_json::Deserializer::from_str(s)
        .into_iter::<V>()
        .next()?
        .ok()
}
fn hydration(page: &str) -> R<V> {
    let raw = body(HTTP.get(page).call().map_err(network)?)?;
    let s = raw
        .split_once("window.__sc_hydration")
        .and_then(|(_, s)| s.split_once('='))
        .ok_or("SoundCloud не вернул страницу")?
        .1;
    let data = prefix(s).ok_or("Ошибка чтения SoundCloud")?;
    let mut out = json!({});
    for entry in list(&data) {
        out[text(&entry["hydratable"])] = entry["data"].clone()
    }
    Ok(out)
}
pub(super) fn song(t: &V) -> V {
    let title = text(&t["title"]);
    let artist = t["publisher_metadata"]["artist"]
        .as_str()
        .unwrap_or_else(|| text(&t["user"]["username"]));
    let (artist, title) = title.split_once(" - ").unwrap_or((artist, title));
    let art = t["artwork_url"]
        .as_str()
        .unwrap_or_else(|| text(&t["user"]["avatar_url"]));
    let mut track = json!({"title":title,"artist":artist,"url":t["permalink_url"],"source":"SoundCloud","album":t["publisher_metadata"]["album_title"],"duration":(t["duration"].as_u64().unwrap_or(0)+500)/1000,"cover":art.replace("-large.","-t500x500.")});
    if t["policy"] == "SNIP" {
        track["preview"] = json!(true);
    }
    track
}
fn sc_api(path: &str, client: &str) -> R<V> {
    let mut url = Url::parse(path).map_err(|_| "Неверный адрес")?;
    if !path.starts_with("https://api-v2.soundcloud.com/")
        || url.host_str() != Some("api-v2.soundcloud.com")
    {
        return Err("Неверная ссылка на продолжение".into());
    }
    let pairs: Vec<_> = url
        .query_pairs()
        .into_owned()
        .filter(|(k, _)| k != "client_id")
        .collect();
    url.query_pairs_mut()
        .clear()
        .extend_pairs(pairs)
        .append_pair("client_id", client);
    get(HTTP.get(url.as_str()))
}
pub fn import(input: &V, emit: &Emit) -> R<()> {
    let mut url = Url::parse(text(&input["url"])).map_err(|_| "Проверь ссылку")?;
    for pass in 0..2 {
        if !matches!(url.scheme(), "http" | "https")
            || url.port().is_some()
            || !url.username().is_empty()
            || url.password().is_some()
        {
            break;
        }
        let host = url
            .host_str()
            .unwrap_or("")
            .trim_start_matches("www.")
            .trim_start_matches("m.");
        let path = url.path().trim_end_matches('/');
        if host == "on.soundcloud.com" && pass == 0 {
            let response = HTTP
                .get(&format!("https://on.soundcloud.com{path}"))
                .call()
                .map_err(network)?;
            url = Url::parse(response.header("location").unwrap_or(""))
                .map_err(|_| "Ссылка не открылась")?;
            continue;
        }
        if host == "soundcloud.com"
            && Regex::new(r"^/[\w-]+(?:/(?:sets/)?[\w-]+)?$")
                .unwrap()
                .is_match(path)
        {
            return soundcloud(path, emit);
        }
        if matches!(
            host,
            "music.yandex.ru"
                | "music.yandex.kz"
                | "music.yandex.com"
                | "music.yandex.by"
                | "music.yandex.uz"
                | "music.yandex.am"
                | "music.yandex.kg"
                | "music.yandex.az"
                | "music.yandex.ge"
                | "music.yandex.md"
                | "music.yandex.tj"
                | "music.yandex.com.tr"
        ) {
            return yandex(path, emit);
        }
        break;
    }
    Err("Нужна публичная ссылка на SoundCloud или Яндекс Музыку".into())
}
fn soundcloud(path: &str, emit: &Emit) -> R<()> {
    let url = format!("https://soundcloud.com{path}");
    let data = hydration(&url)?;
    let client = text(&data["apiClient"]["id"]);
    if path.contains("/sets/") {
        let set = if data["playlist"].is_object() {
            &data["playlist"]
        } else {
            &data["system-playlist"]
        };
        let tracks = list(&set["tracks"]);
        if tracks.is_empty() {
            return Err("Плейлист пуст или закрыт".into());
        }
        emit(
            json!({"expected":tracks.len(),"collection":{"name":set["title"],"url":url,"cover":set["artwork_url"]}}),
        )?;
        for part in tracks.chunks(40) {
            let ids = part
                .iter()
                .filter(|x| x["permalink_url"].is_null())
                .map(|x| id(&x["id"]))
                .collect::<Vec<_>>()
                .join(",");
            let extra = if ids.is_empty() {
                V::Null
            } else {
                sc_api(
                    &format!("https://api-v2.soundcloud.com/tracks?ids={ids}"),
                    client,
                )?
            };
            let songs: Vec<_> = part
                .iter()
                .map(|x| {
                    list(&extra)
                        .iter()
                        .find(|t| t["id"] == x["id"])
                        .unwrap_or(x)
                })
                .filter(|x| x["permalink_url"].is_string())
                .map(song)
                .collect();
            emit(json!({"tracks":songs}))?
        }
        return Ok(());
    }
    if path.matches('/').count() > 1 && !path.ends_with("/likes") {
        let t = &data["sound"];
        if !t["permalink_url"].is_string() {
            return Err("Трек недоступен".into());
        }
        return emit(json!({"tracks":[song(t)]}));
    }
    let user = &data["user"];
    let uid = id(&user["id"]);
    if uid.is_empty() || client.is_empty() {
        return Err("Нужна ссылка на открытый профиль".into());
    }
    emit(
        json!({"expected":user["likes_count"],"collection":{"url":format!("{}/likes",text(&user["permalink_url"])),"name":format!("{} — Лайки",text(&user["username"])),"cover":user["avatar_url"]}}),
    )?;
    let mut next = format!("https://api-v2.soundcloud.com/users/{uid}/likes?limit=50");
    let mut seen = HashSet::new();
    while !next.is_empty() {
        if !seen.insert(next.clone()) {
            return Err("Повтор страницы лайков".into());
        }
        let page = sc_api(&next, client)?;
        let rows = page["collection"]
            .as_array()
            .ok_or("Не удалось загрузить лайки")?;
        let songs: Vec<_> = rows
            .iter()
            .filter(|x| x["track"]["permalink_url"].is_string())
            .map(|x| {
                let mut t = song(&x["track"]);
                t["added"] = x["created_at"].clone();
                t
            })
            .collect();
        emit(json!({"tracks":songs}))?;
        next = text(&page["next_href"]).to_owned();
        if !next.is_empty() {
            std::thread::sleep(Duration::from_millis(150))
        }
    }
    Ok(())
}
pub fn lookup(route: &str, d: &V) -> R<V> {
    if route == "/lyrics" {
        let rows = get(HTTP
            .get("https://lrclib.net/api/search")
            .timeout(Duration::from_millis(5500))
            .query("artist_name", text(&d["artist"]))
            .query("track_name", text(&d["title"])))?;
        return Ok(list(&rows)
            .iter()
            .filter(|v| v["syncedLyrics"].is_string() || v["plainLyrics"].is_string())
            .min_by_key(|v| {
                let n = v["duration"].as_u64().unwrap_or(0);
                let delta = d["duration"]
                    .as_u64()
                    .filter(|x| *x > 0)
                    .unwrap_or(n)
                    .abs_diff(n);
                delta.saturating_add(if v["syncedLyrics"].is_string() { 0 } else { 4 })
            })
            .cloned()
            .unwrap_or(json!({})));
    }
    let q = text(&d["query"]);
    if d["source"] == "YouTube Music" {
        return youtube(q);
    }
    let data = hydration("https://soundcloud.com/tycho")?;
    let key = text(&data["apiClient"]["id"]);
    let rows = get(HTTP
        .get("https://api-v2.soundcloud.com/search/tracks")
        .query("q", q)
        .query("limit", "12")
        .query("client_id", key))?;
    Ok(V::Array(
        list(&rows["collection"])
            .iter()
            .filter(|t| {
                t["embeddable_by"] == "all"
                    && t["streamable"] != false
                    && !matches!(text(&t["policy"]), "BLOCK" | "SNIP")
            })
            .map(song)
            .collect(),
    ))
}

fn youtube(query: &str) -> R<V> {
    let date = time::OffsetDateTime::now_utc();
    let version = format!(
        "1.{:04}{:02}{:02}.01.00",
        date.year(),
        date.month() as u8,
        date.day()
    );
    let payload = json!({"context":{"client":{"clientName":"WEB_REMIX","clientVersion":version,"hl":"en"}},"query":query,"params":"EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D"});
    let data = get_yt(payload)?;
    let mut out = vec![];
    visit(&data["contents"], &mut out);
    Ok(V::Array(out))
}
fn get_yt(payload: V) -> R<V> {
    let resp = HTTP
        .post("https://music.youtube.com/youtubei/v1/search?prettyPrint=false")
        .send_json(payload)
        .map_err(network)?;
    parse(&body(resp)?)
}
pub(super) fn visit(v: &V, out: &mut Vec<V>) {
    if let Some(item) = v.get("musicResponsiveListItemRenderer") {
        let code = text(&item["playlistItemData"]["videoId"]);
        if code.len() != 11
            || !code
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_'))
            || out.iter().any(|t| t["id"] == code)
        {
            return;
        }
        let column = |n: usize| {
            list(&item["flexColumns"][n]["musicResponsiveListItemFlexColumnRenderer"]["text"]["runs"]).iter().map(|r|text(&r["text"])).collect::<String>()
        };
        let title = column(0);
        let meta = column(1);
        if title.is_empty() || meta.is_empty() {
            return;
        }
        let artist = meta.split('•').next().unwrap_or("").trim();
        let duration = meta
            .rsplit('•')
            .next()
            .unwrap_or("")
            .trim()
            .split(':')
            .fold(0u32, |n, s| {
                n.saturating_mul(60).saturating_add(s.parse().unwrap_or(0))
            });
        out.push(json!({"source":"YouTube Music","id":code,"title":title,"artist":artist,"duration":duration,"cover":format!("https://i.ytimg.com/vi/{code}/mqdefault.jpg"),"url":format!("https://music.youtube.com/watch?v={code}")}));
    } else {
        if let Some(map) = v.as_object() {
            for child in map.values() {
                visit(child, out)
            }
        }
        for child in list(v) {
            visit(child, out)
        }
    }
}
pub(super) fn embedded(html: &str) -> Option<V> {
    let re = Regex::new(r#"self\.__next_f\.push\(\[\s*1\s*,\s*("(?:[^"\\]|\\.)*")"#).ok()?;
    let parts: String = re
        .captures_iter(html)
        .filter_map(|m| serde_json::from_str::<String>(&m[1]).ok())
        .collect();
    for src in [parts.as_str(), html] {
        for key in [
            "preloadedPlaylistByUuid",
            "preloadedPlaylist",
            "preloadedAlbum",
            "preloadedTrack",
        ] {
            if let Some((_, tail)) = src.split_once(&format!("\"{key}\":")) {
                if let Some(v) = prefix(tail).filter(|v| v.is_object()) {
                    return Some(v);
                }
            }
        }
    }
    None
}
pub(super) fn ym_track(raw: &V, album: &str) -> Option<V> {
    let t = raw.get("track").filter(|v| v.is_object()).unwrap_or(raw);
    let track = id(&t["id"]);
    let a = &t["albums"][0];
    let album_id = [
        id(&a["id"]),
        id(&t["albumId"]),
        id(&raw["albumId"]),
        album.to_owned(),
    ]
    .into_iter()
    .find(|s| !s.is_empty())?;
    if track.is_empty()
        || ![&track, &album_id]
            .iter()
            .all(|s| s.bytes().all(|c| c.is_ascii_digit()))
    {
        return None;
    }
    let artists = list(&t["artists"])
        .iter()
        .filter_map(|v| v["name"].as_str())
        .collect::<Vec<_>>()
        .join(", ");
    let art = t["coverUri"]
        .as_str()
        .unwrap_or_else(|| text(&a["coverUri"]))
        .trim_start_matches("https://");
    let cover = if art.starts_with("avatars.yandex.net/") || art.starts_with("avatars.yandex.ru/") {
        format!("https://{}", art.replace("%%", "400x400"))
    } else {
        String::new()
    };
    Some(
        json!({"source":"Яндекс Музыка","id":format!("{track}/{album_id}"),"url":format!("https://music.yandex.ru/album/{album_id}/track/{track}"),"title":t["title"].as_str().unwrap_or(&format!("Трек {track}")),"artist":if artists.is_empty(){"Яндекс Музыка"}else{&artists},"album":a["title"],"duration":(t["durationMs"].as_u64().unwrap_or(0)+500)/1000,"cover":cover}),
    )
}
fn catalog(path: &str) -> R<V> {
    let mut data = get(HTTP.get(&format!("https://api.music.yandex.net/{path}")))?;
    Ok(data["result"].take())
}
fn yandex(path: &str, emit: &Emit) -> R<()> {
    let fields = path.trim_start_matches('/').split('/').collect::<Vec<_>>();
    let digits = |s: &str| !s.is_empty() && s.bytes().all(|c| c.is_ascii_digit());
    let (endpoint, album, single) = match fields.as_slice() {
        ["album", a, "track", n] if digits(a) && digits(n) => (format!("tracks/{n}"), *a, true),
        ["track", n] if digits(n) => (format!("tracks/{n}"), "", true),
        ["album", a] if digits(a) => (format!("albums/{a}/with-tracks"), *a, false),
        ["playlists", uuid]
            if Regex::new(r"(?i)^(?:[a-z]{2}\.)?[0-9a-f-]{36}$")
                .unwrap()
                .is_match(uuid) =>
        {
            (format!("playlist/{uuid}"), "", false)
        }
        ["users", u, "playlists", n]
            if digits(n) && Regex::new(r"^[\w.@-]{1,128}$").unwrap().is_match(u) =>
        {
            (
                format!("users/{u}/playlists/{n}?rich-tracks=true"),
                "",
                false,
            )
        }
        _ => return Err("Проверь ссылку Яндекс Музыки".into()),
    };
    let url = format!("https://music.yandex.ru{path}");
    let data = match catalog(&endpoint) {
        Ok(x) if x.is_object() || x.is_array() => x,
        _ => {
            let html = body(HTTP.get(&url).call().map_err(network)?)?;
            embedded(&html).ok_or(
                if html.contains("недоступна в вашем регионе") {
                    "Яндекс Музыка недоступна в этом регионе. Выбери HTML или JSON."
                } else {
                    "Сервис не вернул записи. Попробуй импорт из файла."
                },
            )?
        }
    };
    let tracks: Vec<&V> = if data.is_array() {
        list(&data).iter().collect()
    } else if single {
        vec![&data]
    } else if data["volumes"].is_array() {
        list(&data["volumes"]).iter().flat_map(list).collect()
    } else {
        list(&data["tracks"]).iter().collect()
    };
    if tracks.is_empty() {
        return Err("Плейлист пуст или закрыт".into());
    }
    if !single {
        emit(
            json!({"expected":data["trackCount"].as_u64().unwrap_or(tracks.len() as u64),"collection":{"url":url,"name":data["title"].as_str().unwrap_or("Яндекс Музыка")}}),
        )?
    }
    let mut count = 0;
    for chunk in tracks.chunks(50) {
        let missing = chunk
            .iter()
            .filter(|v| v["title"].is_null() && v["track"]["title"].is_null())
            .map(|v| id(&v["id"]))
            .filter(|n| digits(n))
            .collect::<Vec<_>>();
        let extra = if !missing.is_empty() {
            catalog(&format!("tracks?track-ids={}", missing.join(","))).unwrap_or_default()
        } else {
            V::Null
        };
        let rows: Vec<_> = chunk
            .iter()
            .filter_map(|t| {
                let row = list(&extra)
                    .iter()
                    .find(|x| id(&x["id"]) == id(&t["id"]))
                    .unwrap_or(t);
                ym_track(row, album)
            })
            .collect();
        count += rows.len();
        emit(json!({"tracks":rows}))?
    }
    if count == 0 {
        return Err("Не удалось распознать записи".into());
    }
    Ok(())
}
