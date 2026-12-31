use serde_json::{Value, json};
use std::{
    fs::{File, OpenOptions},
    io::{self, Read, Write},
    os::windows::io::AsRawHandle,
    sync::{
        Mutex,
        atomic::{AtomicU64, Ordering},
    },
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use windows::Win32::{
    Foundation::HANDLE,
    System::Pipes::{PIPE_NOWAIT, PeekNamedPipe, SetNamedPipeHandleState},
};
static PIPE: Mutex<Option<File>> = Mutex::new(None);
static LATEST: AtomicU64 = AtomicU64::new(0);
fn available(f: &File) -> io::Result<usize> {
    let mut count = 0;
    unsafe {
        PeekNamedPipe(
            HANDLE(f.as_raw_handle()),
            None,
            0,
            None,
            Some(&mut count),
            None,
        )
    }
    .map_err(|_| io::Error::other("Discord закрыл соединение"))?;
    Ok(count as usize)
}

// Discord can accept the pipe and never send READY. Bound the whole frame,
// including fragmented responses and unsolicited ping packets.
fn receive(f: &mut File, mut buf: &mut [u8], deadline: Instant) -> io::Result<()> {
    while !buf.is_empty() {
        if Instant::now() >= deadline {
            return Err(io::Error::new(
                io::ErrorKind::TimedOut,
                "Discord не ответил вовремя",
            ));
        }
        let count = available(f)?;
        if count == 0 {
            std::thread::sleep(Duration::from_millis(20));
            continue;
        }
        let n = buf.len().min(count);
        f.read_exact(&mut buf[..n])?;
        buf = &mut buf[n..];
    }
    Ok(())
}
fn frame(f: &mut File, op: u32, body: &[u8]) -> io::Result<()> {
    let mut packet = Vec::with_capacity(8 + body.len());
    packet.extend(op.to_le_bytes());
    packet.extend((body.len() as u32).to_le_bytes());
    packet.extend(body);
    f.write_all(&packet)
}
fn read_packet(f: &mut File, deadline: Instant) -> io::Result<Option<Value>> {
    let mut header = [0; 8];
    receive(f, &mut header, deadline)?;
    let size = u32::from_le_bytes(header[4..].try_into().unwrap());
    if size > 1024 * 1024 {
        return Err(io::Error::other("size"));
    }
    let mut bytes = vec![0; size as usize];
    receive(f, &mut bytes, deadline)?;
    match u32::from_le_bytes(header[..4].try_into().unwrap()) {
        3 => {
            frame(f, 4, &bytes)?;
            Ok(None)
        }
        1 => {
            let v: Value = serde_json::from_slice(&bytes)?;
            if v["evt"] == "ERROR" {
                return Err(io::Error::new(
                    io::ErrorKind::InvalidInput,
                    format!("Discord отклонил запрос (код {})", v["data"]["code"]),
                ));
            }
            Ok(Some(v))
        }
        2 => {
            let info: Value = serde_json::from_slice(&bytes)?;
            return Err(io::Error::other(format!(
                "Discord закрыл соединение (код {})",
                info["code"]
            )));
        }
        4 => Ok(None),
        _ => Err(io::Error::other("Неизвестный ответ Discord")),
    }
}

fn call(f: &mut File, op: u32, payload: Value, deadline: Instant) -> io::Result<Value> {
    frame(f, op, payload.to_string().as_bytes())?;
    loop {
        if let Some(v) = read_packet(f, deadline)? {
            if (op == 0 && v["evt"] == "READY") || (op == 1 && v["nonce"] == payload["nonce"]) {
                return Ok(v);
            }
        }
    }
}

// Service PING and detect a closed pipe even when no track changes are pending.
fn service(f: &mut File) -> io::Result<()> {
    let deadline = Instant::now() + Duration::from_secs(1);
    for _ in 0..8 {
        if available(f)? == 0 {
            break;
        }
        read_packet(f, deadline)?;
    }
    Ok(())
}
pub fn monitor(on_disconnect: impl Fn() + Send + 'static) {
    std::thread::spawn(move || {
        loop {
            std::thread::sleep(Duration::from_secs(1));
            let Ok(mut pipe) = PIPE.try_lock() else {
                continue;
            };
            if pipe.as_mut().is_some_and(|f| service(f).is_err()) {
                *pipe = None;
                drop(pipe);
                on_disconnect();
            }
        }
    });
}
fn publish(f: &mut File, activity: &Value) -> io::Result<Value> {
    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos()
        .to_string();
    let response = call(
        f,
        1,
        json!({"cmd":"SET_ACTIVITY","args":{"pid":std::process::id(),"activity":activity},"nonce":nonce}),
        Instant::now() + Duration::from_secs(4),
    )?;
    if response["cmd"] != "SET_ACTIVITY"
        || (!activity.is_null() && !response["data"]["name"].is_string())
    {
        return Err(io::Error::other("Discord не подтвердил активность"));
    }
    Ok(response["data"]["name"].clone())
}
fn connect() -> io::Result<File> {
    let mut error = io::Error::other("Открой приложение Discord на компьютере");
    // READY may take much longer than an update on an established session.
    let until = Instant::now() + Duration::from_secs(16);
    for i in 0..10 {
        if Instant::now() >= until {
            break;
        }
        let mut f = match OpenOptions::new()
            .read(true)
            .write(true)
            .open(format!(r"\\.\pipe\discord-ipc-{i}"))
        {
            Ok(file) => file,
            Err(e) if e.kind() == io::ErrorKind::NotFound => continue,
            Err(_) => {
                error = io::Error::other("Канал Discord занят или недоступен");
                continue;
            }
        };
        let deadline = until.min(Instant::now() + Duration::from_secs(12));
        match call(
            &mut f,
            0,
            json!({"v":1,"client_id":"1587101718947172524"}),
            deadline,
        ) {
            Ok(_) => {
                unsafe {
                    SetNamedPipeHandleState(
                        HANDLE(f.as_raw_handle()),
                        Some(&PIPE_NOWAIT),
                        None,
                        None,
                    )
                }
                .map_err(|_| io::Error::other("Не удалось настроить канал Discord"))?;
                return Ok(f);
            }
            Err(e) => error = e,
        }
    }
    Err(error)
}
fn activity(d: &Value, title: &str) -> Value {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    let start = now
        .as_secs()
        .saturating_sub(d["position"].as_f64().unwrap_or_default() as u64);
    // Use State (artist) under the nickname, independently of the profile heading.
    let mut activity = json!({
        "type":2, "status_display_type":1,
        "name": if d["label"] == "vona" { "Vona" } else { "музыку" },
        "details":title.chars().take(125).collect::<String>(),
        "state":d["artist"].as_str().unwrap_or("Vona").chars().take(125).collect::<String>(),
        "timestamps":{"start":start}
    });
    let duration = d["duration"].as_f64().unwrap_or_default() as u64;
    if duration > d["position"].as_f64().unwrap_or_default() as u64 {
        activity["timestamps"]["end"] = json!(start.saturating_add(duration))
    }
    if let Some(cover) = d["cover"].as_str().filter(|s| s.starts_with("https://")) {
        activity["assets"] = json!({"large_image":cover})
    }
    activity
}
fn send(pipe: &mut Option<File>, d: &Value, request: u64, received: Instant) -> io::Result<Value> {
    let Some(title) = d["title"].as_str() else {
        if let Some(f) = pipe.as_mut() {
            publish(f, &Value::Null)?;
        }
        // A pause clears the activity but keeps the handshake for resume.
        if d["id"].is_null() {
            *pipe = None;
        }
        return Ok(Value::Null);
    };
    if pipe.is_none() {
        *pipe = Some(connect()?);
    }
    if request != LATEST.load(Ordering::Relaxed) {
        return Ok(Value::Null);
    }
    let mut current = d.clone();
    current["position"] =
        json!(d["position"].as_f64().unwrap_or_default() + received.elapsed().as_secs_f64());
    let mut activity = activity(&current, title);
    let f = pipe.as_mut().unwrap();
    match publish(f, &activity) {
        Err(e)
            if e.kind() == io::ErrorKind::InvalidInput
                && activity.get("assets").is_some()
                && request == LATEST.load(Ordering::Relaxed) =>
        {
            activity.as_object_mut().unwrap().remove("assets");
            publish(f, &activity)
        }
        result => result,
    }
}
pub fn update(d: &Value) -> Value {
    // Rapid track changes must not queue a fresh timeout for every obsolete song.
    let received = Instant::now();
    let request = LATEST.fetch_add(1, Ordering::Relaxed) + 1;
    let Ok(mut pipe) = PIPE.lock() else {
        return json!({"error":"Discord занят"});
    };
    if request != LATEST.load(Ordering::Relaxed) {
        return json!({"status":"Запрос заменён"});
    }
    let reconnect = pipe.is_some() && d["title"].is_string();
    let mut result = send(&mut pipe, d, request, received);
    if reconnect
        && request == LATEST.load(Ordering::Relaxed)
        && result
            .as_ref()
            .is_err_and(|e| e.kind() != io::ErrorKind::InvalidInput)
    {
        *pipe = None;
        result = send(&mut pipe, d, request, received);
    }
    match result {
        Ok(Value::String(name)) => json!({"status":format!("Discord подтвердил «Слушает {name}»")}),
        Ok(_) => json!({"status":"Статус скрыт"}),
        Err(e) => {
            *pipe = None;
            json!({"error":e.to_string()})
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::windows::io::OwnedHandle;

    #[test]
    #[ignore = "requires running desktop Discord"]
    fn desktop_handshake() {
        let mut pipe = Some(connect().unwrap());
        // Only clear the test process's own activity. Never publish a test track.
        for _ in 0..3 {
            send(&mut pipe, &json!({"id":"test"}), 0, Instant::now()).unwrap();
            std::thread::sleep(Duration::from_secs(1));
            service(pipe.as_mut().expect("pause must keep the connection")).unwrap();
        }
        send(&mut pipe, &json!({}), 0, Instant::now()).unwrap();
        assert!(pipe.is_none());
    }

    #[test]
    fn superseded_song_is_not_written() {
        let (reader, writer) = io::pipe().unwrap();
        let input = File::from(OwnedHandle::from(reader));
        let mut pipe = Some(File::from(OwnedHandle::from(writer)));
        let result = send(
            &mut pipe,
            &json!({"title":"Skipped"}),
            u64::MAX,
            Instant::now(),
        );
        assert_eq!(result.unwrap(), Value::Null);
        assert_eq!(available(&input).unwrap(), 0);
    }

    #[test]
    fn idle_disconnect_is_detected() {
        let (reader, mut writer) = io::pipe().unwrap();
        let mut input = File::from(OwnedHandle::from(reader));
        service(&mut input).unwrap();
        writer.write_all(&[4, 0, 0, 0, 0, 0, 0, 0]).unwrap();
        service(&mut input).unwrap();
        assert_eq!(available(&input).unwrap(), 0);
        drop(writer);
        assert!(service(&mut input).is_err());
    }

    #[test]
    fn compact_status_uses_artist_for_both_profile_headings() {
        for (label, heading) in [("music", "музыку"), ("vona", "Vona")] {
            let music = activity(&json!({"artist":"Исполнитель","label":label}), "Title");
            assert_eq!(music["name"], heading);
            assert_eq!(music["type"], 2);
            assert_eq!(music["status_display_type"], 1);
            assert_eq!(music["details"], "Title");
            assert_eq!(music["state"], "Исполнитель");
        }
    }

    #[test]
    fn partial_response_times_out() {
        let (reader, mut writer) = io::pipe().unwrap();
        let mut input = File::from(OwnedHandle::from(reader));
        writer.write_all(&[1, 0]).unwrap();
        let mut data = [0; 8];
        let result = receive(
            &mut input,
            &mut data,
            Instant::now() + Duration::from_millis(60),
        );
        assert_eq!(result.unwrap_err().kind(), io::ErrorKind::TimedOut);
        assert_eq!(data[0], 1);
        drop(writer);
        assert!(
            receive(
                &mut input,
                &mut data,
                Instant::now() + Duration::from_secs(1)
            )
            .is_err()
        );
    }
}
