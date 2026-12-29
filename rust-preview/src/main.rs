#![cfg_attr(not(feature = "smoke"), windows_subsystem = "windows")]
mod discord;
mod music;
mod server;
#[cfg(test)]
mod tests;
use std::path::PathBuf;
use tao::{
    dpi::LogicalSize,
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoopBuilder},
    platform::windows::IconExtWindows,
    window::{Icon, ResizeDirection::*, WindowBuilder},
};
use wry::{NewWindowResponse, WebContext, WebViewBuilder, WebViewBuilderExtWindows};
#[cfg(not(feature = "smoke"))]
const HOST: &str = "127.0.0.1:38768";
#[cfg(not(feature = "smoke"))]
const ORIGIN: &str = "http://127.0.0.1:38768";
#[cfg(feature = "smoke")]
const HOST: &str = "127.0.0.1:38769";
#[cfg(feature = "smoke")]
const ORIGIN: &str = "http://127.0.0.1:38769";
fn main() -> Result<(), Box<dyn std::error::Error>> {
    let server = tiny_http::Server::http(HOST).map_err(|e| e.to_string())?;
    let events = EventLoopBuilder::<String>::with_user_event().build();
    let proxy = events.create_proxy();
    let window = WindowBuilder::new()
        .with_title("Vona · Rust Preview")
        .with_window_icon(Icon::from_resource(1, None).ok())
        .with_inner_size(LogicalSize::new(1220., 820.))
        .with_min_inner_size(LogicalSize::new(650., 485.))
        .with_decorations(false)
        .build(&events)?;
    let profile = PathBuf::from(std::env::var_os("LOCALAPPDATA").ok_or("LOCALAPPDATA")?)
        .join("VonaRustPreview");
    #[cfg(feature = "smoke")]
    let profile = profile.join(format!("smoke-{}", std::process::id()));
    let mut ctx = WebContext::new(Some(profile));
    server::start(server);
    let builder = WebViewBuilder::new_with_web_context(&mut ctx);
    #[cfg(feature = "smoke")]
    let builder = builder
        .with_additional_browser_args("--mute-audio --autoplay-policy=no-user-gesture-required")
        .with_initialization_script(include_str!("smoke.js"));
    let web = builder
        .with_url(ORIGIN)
        .with_background_color((9, 10, 11, 255))
        .with_default_context_menus(false)
        .with_browser_accelerator_keys(false)
        .with_initialization_script(
            &r#"
 if(location.origin==='__ORIGIN__'){
   document.addEventListener('pointerdown',e=>{
    if(e.button===0 && e.target.classList.contains('resizeEdge')){
     e.preventDefault();e.stopPropagation();window.ipc.postMessage(e.target.classList[1])
    }
   },true)
 }"#
            .replace("__ORIGIN__", ORIGIN),
        )
        .with_navigation_handler(|s| s == format!("{ORIGIN}/"))
        .with_new_window_req_handler(|s, _| {
            if let Ok(url) = url::Url::parse(&s) {
                if url.scheme() == "https"
                    && matches!(
                        url.host_str(),
                        Some(
                            "soundcloud.com"
                                | "music.yandex.ru"
                                | "music.youtube.com"
                                | "www.youtube.com"
                        )
                    )
                {
                    let _ = std::process::Command::new("explorer.exe")
                        .arg(url.as_str())
                        .spawn();
                }
            }
            NewWindowResponse::Deny
        })
        .with_ipc_handler(move |req| {
            if req.uri().authority().map(|a| a.as_str()) == Some(HOST) {
                let _ = proxy.send_event(req.body().clone());
            }
        })
        .build(&window)?;
    events.run(move |event, _, control| {
        let _keep = &web;
        *control = ControlFlow::Wait;
        match event {
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => *control = ControlFlow::Exit,
            Event::UserEvent(s) => match s.as_str() {
                #[cfg(feature = "smoke")]
                msg if msg.starts_with("smoke:") => {
                    println!("{msg}");
                    if !msg.starts_with("smoke: OK") {
                        std::process::exit(1)
                    }
                    *control = ControlFlow::Exit;
                }
                "close" => *control = ControlFlow::Exit,
                "min" => window.set_minimized(true),
                "max" => window.set_maximized(!window.is_maximized()),
                d => {
                    let dir = match d {
                        "n" => North,
                        "s" => South,
                        "e" => East,
                        "w" => West,
                        "nw" => NorthWest,
                        "ne" => NorthEast,
                        "sw" => SouthWest,
                        "se" => SouthEast,
                        _ => return,
                    };
                    let _ = window.drag_resize_window(dir);
                }
            },
            _ => {}
        }
    })
}
