use serde_json::{Value, json};
use std::{
    fs::{File, OpenOptions},
    io::{self, Read, Write},
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};
static PIPE: Mutex<Option<File>> = Mutex::new(None);
fn frame(f: &mut File, op: u32, body: &[u8]) -> io::Result<()> {
    let mut packet = Vec::with_capacity(8 + body.len());
    packet.extend(op.to_le_bytes());
    packet.extend((body.len() as u32).to_le_bytes());
    packet.extend(body);
    f.write_all(&packet)
}
fn call(f: &mut File, op: u32, payload: Value) -> io::Result<Value> {
    frame(f, op, payload.to_string().as_bytes())?;
    loop {
        let mut header = [0; 8];
        f.read_exact(&mut header)?;
        let size = u32::from_le_bytes(header[4..].try_into().unwrap());
        if size > 1024 * 1024 {
            return Err(io::Error::other("size"));
        }
        let mut bytes = vec![0; size as usize];
        f.read_exact(&mut bytes)?;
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
            _ => return Err(io::Error::other("closed")),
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
fn send(pipe: &mut Option<File>, d: &Value) -> io::Result<()> {
    let Some(title) = d["title"].as_str() else {
        if let Some(mut f) = pipe.take() {
            publish(&mut f, &Value::Null)?;
        }
        return Ok(());
    };
    if pipe.is_none() {
        let mut f = (0..10)
            .find_map(|i| {
                OpenOptions::new()
                    .read(true)
                    .write(true)
                    .open(format!(r"\\.\pipe\discord-ipc-{i}"))
                    .ok()
            })
            .ok_or(io::Error::other("Открой приложение Discord на компьютере"))?;
        call(&mut f, 0, json!({"v":1,"client_id":"1587101718947172524"}))?;
        *pipe = Some(f)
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
    let Ok(mut pipe) = PIPE.lock() else {
        return json!({"error":"Discord занят"});
    };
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
