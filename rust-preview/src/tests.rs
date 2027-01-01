use super::music::*;
use serde_json::json;
#[test]
fn rejects_other_hosts() {
    for url in [
        "https://soundcloud.com.example.org/music",
        "file:///tmp/track",
        "https://u@music.yandex.ru/track/1",
        "https://soundcloud.com:8000/x",
    ] {
        assert!(import(&json!({"url":url}), &|_| panic!("unexpected import")).is_err());
    }
}
#[test]
fn soundcloud_metadata() {
    let t = song(
        &json!({"title":"Artist - Song - part 2","duration":178512,"artwork_url":"https://example.org/1-large.jpg"}),
    );
    assert_eq!(t["artist"], "Artist");
    assert_eq!(t["title"], "Song - part 2");
    assert_eq!(t["duration"], 179);
    assert_eq!(t["cover"], "https://example.org/1-t500x500.jpg");
    assert_eq!(song(&json!({"policy":"SNIP"}))["preview"], true);
    assert!(t.get("preview").is_none());
}
#[test]
fn yandex_page() {
    let track = json!({"id":15,"albums":[{"id":11}],"title":"Пример","artists":[{"name":"А"},{"name":"Б"}]});
    let data = json!({"preloadedPlaylistByUuid":{"tracks":[{"track":track}]}}).to_string();
    let html = [&data[..17], &data[17..]]
        .iter()
        .map(|s| format!("self.__next_f.push([1,{}])", json!(s)))
        .collect::<String>();
    let list = embedded(&html).unwrap();
    let t = ym_track(&list["tracks"][0], "").unwrap();
    assert_eq!(t["id"], "15/11");
    assert_eq!(t["artist"], "А, Б");
    assert!(ym_track(&json!({"id":"1/2"}), "22").is_none());
}
#[test]
fn youtube_rows() {
    let column = |s: &str| json!({"musicResponsiveListItemFlexColumnRenderer":{"text":{"runs":[{"text":s}]}}});
    let item = json!({"musicResponsiveListItemRenderer":{"playlistItemData":{"videoId":"abcdefghijk"},"flexColumns":[column("Track"),column("Artist • Album • 2:58")]}});
    let mut rows = vec![];
    visit(&json!([item, item]), &mut rows);
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0]["duration"], 178);
}
