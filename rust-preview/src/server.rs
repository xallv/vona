use super::{HOST, ORIGIN, discord, music};
use serde_json::{Value, json};
use std::{
    io::{self, Cursor, Read},
    sync::{Arc, mpsc},
    thread,
};
use tiny_http::{Header, Method, Request, Response, Server, StatusCode};
fn header(k: &str, v: &str) -> Header {
    Header::from_bytes(k, v).unwrap()
}
fn asset(path: &str) -> Option<(&'static str, &'static [u8])> {
    macro_rules! file {
        ($mime:literal,$path:literal) => {
            Some(($mime, include_bytes!(concat!("../../", $path))))
        };
    }
    match path {
        "/" => {
            static PAGE: std::sync::LazyLock<String> = std::sync::LazyLock::new(|| {
                include_str!("../../index.html").replace(
                    "</head>",
                    r#"
                <link rel="stylesheet" href="/layout.css">
                <script defer src="/layout.js"></script>
                </head>"#,
                )
            });
            Some(("text/html; charset=utf-8", PAGE.as_bytes()))
        }
        "/layout.js" => file!(
            "application/javascript; charset=utf-8",
            "rust-preview/src/layout.js"
        ),
        "/layout.css" => file!("text/css; charset=utf-8", "rust-preview/src/layout.css"),
        "/style.css" => file!("text/css; charset=utf-8", "style.css"),
        "/app.js" => file!("application/javascript; charset=utf-8", "dist/app.js"),
        "/bars.js" => file!("application/javascript; charset=utf-8", "dist/bars.js"),
        "/core.js" => file!("application/javascript; charset=utf-8", "core.js"),
        "/favicon.ico" => file!("image/x-icon", "dist/Vona.ico"),
        "/mark.svg" => file!("image/svg+xml", "mark.svg"),
        "/yandex.svg" => file!("image/svg+xml", "yandex.svg"),
        "/ru.woff2" => file!(
            "font/woff2",
            "node_modules/@fontsource-variable/inter/files/inter-cyrillic-wght-normal.woff2"
        ),
        "/en.woff2" => file!(
            "font/woff2",
            "node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2"
        ),
        _ => None,
    }
}
pub fn start(server: Server) {
    let server = Arc::new(server);
    for _ in 0..5 {
        let srv = server.clone();
        thread::spawn(move || {
            for req in srv.incoming_requests() {
                let _ = handle(req);
            }
        });
    }
}
fn handle(mut req: Request) -> io::Result<()> {
    let get = |key: &'static str| {
        req.headers()
            .iter()
            .find(|h| h.field.equiv(key))
            .map(|h| h.value.as_str())
    };
    if get("Host") != Some(HOST) || get("Origin").is_some_and(|s| s != ORIGIN) {
        return req.respond(Response::empty(403));
    }
    if req.method() == &Method::Get {
        if let Some((mime, bytes)) = asset(req.url()) {
            return req.respond(Response::new(StatusCode(200),vec![header("Content-Type",mime),header("Content-Security-Policy","frame-ancestors 'none'; object-src 'none'; base-uri 'none'; script-src 'self' https://w.soundcloud.com https://www.youtube.com; frame-src https://w.soundcloud.com https://www.youtube.com; img-src blob: 'self' https: data:")],bytes,Some(bytes.len()),None));
        }
        return req.respond(Response::empty(404));
    }
    if req.method() != &Method::Post || get("Origin") != Some(ORIGIN) {
        return req.respond(Response::empty(403));
    }
    let mut buf = Vec::new();
    req.as_reader().take(8193).read_to_end(&mut buf)?;
    if buf.len() > 8192 {
        return req.respond(Response::empty(413));
    }
    let Ok(data) = serde_json::from_slice::<Value>(&buf) else {
        return req.respond(Response::empty(400));
    };
    if req.url() == "/import" {
        let (tx, rx) = mpsc::sync_channel(2);
        thread::spawn(move || {
            let emit = |v: Value| {
                tx.send(format!("{v}\n").into_bytes())
                    .map_err(|_| "Отменено".to_owned())
            };
            let result = music::import(&data, &emit);
            let _ = emit(match result {
                Ok(()) => json!({"done":true}),
                Err(e) => json!({"error":e}),
            });
        });
        return req.respond(Response::new(
            StatusCode(200),
            vec![header("Content-Type", "application/x-ndjson")],
            Stream(rx, Cursor::new(vec![])),
            None,
            None,
        ));
    }
    let result = match req.url() {
        "/alive" => json!({}),
        "/migrate" => json!({"songs":[],"lists":[]}),
        "/presence" if cfg!(feature = "smoke") => json!({"status":"Тестовый профиль"}),
        "/presence" => discord::update(&data),
        "/lyrics" | "/search" => {
            music::lookup(req.url(), &data).unwrap_or_else(|e| json!({"error":e}))
        }
        _ => return req.respond(Response::empty(404)),
    };
    req.respond(
        Response::from_string(result.to_string())
            .with_header(header("Content-Type", "application/json")),
    )
}
struct Stream(mpsc::Receiver<Vec<u8>>, Cursor<Vec<u8>>);
impl Read for Stream {
    fn read(&mut self, out: &mut [u8]) -> io::Result<usize> {
        if self.1.position() as usize == self.1.get_ref().len() {
            let Ok(data) = self.0.recv() else {
                return Ok(0);
            };
            self.1 = Cursor::new(data);
        }
        self.1.read(out)
    }
}
