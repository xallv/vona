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
// Discord can accept the pipe and never send READY. Bound the whole frame,
// including fragmented responses and unsolicited ping packets.
fn receive(f: &mut File, mut buf: &mut [u8], deadline: Instant) -> io::Result<()> {
    while !buf.is_empty() {
        if Instant::now() >= deadline {
            return Err(io::Error::new(
                io::ErrorKind::TimedOut,
                "Discord не ответил. Перезапусти Discord",
            ));
        }
        let mut available = 0;
        unsafe {
            PeekNamedPipe(
                HANDLE(f.as_raw_handle()),
                None,
                0,
                None,
                Some(&mut available),
                None,
            )
        }
        .map_err(|_| io::Error::other("Discord закрыл соединение"))?;
        if available == 0 {
            std::thread::sleep(Duration::from_millis(20));
            continue;
        }
        let n = buf.len().min(available as usize);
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
fn call(f: &mut File, op: u32, payload: Value) -> io::Result<Value> {
    let deadline = Instant::now() + Duration::from_secs(4);
    frame(f, op, payload.to_string().as_bytes())?;
    loop {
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
                continue;
            }
            1 => {
                let v: Value = serde_json::from_slice(&bytes)?;
                if v["evt"] == "ERROR" {
                    return Err(io::Error::new(
                        io::ErrorKind::InvalidInput,
                        format!("Discord отклонил запрос (код {})", v["data"]["code"]),
                    ));
                }
                if (op == 0 && v["evt"] == "READY") || (op == 1 && v["nonce"] == payload["nonce"]) {
                    return Ok(v);
                }
            }
            2 => {
                let info: Value = serde_json::from_slice(&bytes)?;
                return Err(io::Error::other(format!(
                    "Discord закрыл соединение (код {})",
                    info["code"]
                )));
            }
            _ => return Err(io::Error::other("Неизвестный ответ Discord")),
        }
    }
}
fn publish(f: &mut File, activity: &Value) -> io::Result<()> {
    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos()
        .to_string();
    let response = call(
        f,
        1,
        json!({"cmd":"SET_ACTIVITY","args":{"pid":std::process::id(),"activity":activity},"nonce":nonce}),
    )?;
    if response["cmd"] != "SET_ACTIVITY"
        || (!activity.is_null() && !response["data"]["name"].is_string())
    {
        return Err(io::Error::other("Discord не подтвердил активность"));
    }
    Ok(())
}
fn connect() -> io::Result<File> {
    let mut error = io::Error::other("Открой приложение Discord на компьютере");
    let until = Instant::now() + Duration::from_secs(6);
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
        unsafe {
            SetNamedPipeHandleState(HANDLE(f.as_raw_handle()), Some(&PIPE_NOWAIT), None, None)
        }
        .map_err(|_| io::Error::other("Не удалось настроить канал Discord"))?;
        match call(&mut f, 0, json!({"v":1,"client_id":"1587101718947172524"})) {
            Ok(_) => return Ok(f),
            Err(e) => error = e,
        }
    }
    Err(error)
}
fn send(pipe: &mut Option<File>, d: &Value) -> io::Result<()> {
    let Some(title) = d["title"].as_str() else {
        if let Some(mut f) = pipe.take() {
            publish(&mut f, &Value::Null)?;
        }
        return Ok(());
    };
    if pipe.is_none() {
        *pipe = Some(connect()?);
    }
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    let start = now
        .as_secs()
        .saturating_sub(d["position"].as_f64().unwrap_or_default() as u64);
    let mut activity = json!({"type":2,"status_display_type":1,"details":title.chars().take(125).collect::<String>(),"state":d["artist"].as_str().unwrap_or("Vona").chars().take(125).collect::<String>(),"timestamps":{"start":start}});
    let duration = d["duration"].as_f64().unwrap_or_default() as u64;
    if duration > d["position"].as_f64().unwrap_or_default() as u64 {
        activity["timestamps"]["end"] = json!(start.saturating_add(duration))
    }
    if let Some(cover) = d["cover"].as_str().filter(|s| s.starts_with("https://")) {
        activity["assets"] = json!({"large_image":cover})
    }
    let f = pipe.as_mut().unwrap();
    match publish(f, &activity) {
        Err(e) if e.kind() == io::ErrorKind::InvalidInput && activity.get("assets").is_some() => {
            activity.as_object_mut().unwrap().remove("assets");
            publish(f, &activity)
        }
        result => result,
    }
}
pub fn update(d: &Value) -> Value {
    // Rapid track changes must not queue a fresh timeout for every obsolete song.
    static LATEST: AtomicU64 = AtomicU64::new(0);
    let request = LATEST.fetch_add(1, Ordering::Relaxed) + 1;
    let Ok(mut pipe) = PIPE.lock() else {
        return json!({"error":"Discord занят"});
    };
    if request != LATEST.load(Ordering::Relaxed) {
        return json!({"status":"Запрос заменён"});
    }
    let reconnect = pipe.is_some() && d["title"].is_string();
    let mut result = send(&mut pipe, d);
    if reconnect
        && result
            .as_ref()
            .is_err_and(|e| e.kind() != io::ErrorKind::InvalidInput)
    {
        *pipe = None;
        result = send(&mut pipe, d);
    }
    if let Err(e) = result {
        *pipe = None;
        return json!({"error":format!("{e}. Повтор через 12 секунд.")});
    }
    json!({"status":if pipe.is_some(){"Discord подтвердил активность"}else{"Статус скрыт"}})
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::windows::io::OwnedHandle;

    #[test]
    #[ignore = "requires running desktop Discord"]
    fn desktop_handshake() {
        let mut f = connect().unwrap();
        // Only clear the test process's own activity. Never publish a test track.
        publish(&mut f, &Value::Null).unwrap();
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
