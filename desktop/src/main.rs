//! Mousebender for Windows: a control panel, a see-through overlay that watches your hand, and a
//! small, fixed list of things the overlay may do. See act.rs for that list.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod act;
#[cfg(windows)]
mod windows;

use act::{Actor, Command, Machine};
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicU32, Ordering::SeqCst};
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, TrayIconBuilder, TrayIconEvent};
use tauri::webview::{PermissionKind, PermissionResponse};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, RunEvent, State, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use tauri_plugin_opener::OpenerExt;

/// Not Ctrl+Alt+M: on many European keyboards that is AltGr+M, which types a letter.
const HOTKEY: &str = "ctrl+alt+shift+m";

/// Stands in on other systems so the app can be built and tested there. Does nothing.
#[cfg(not(windows))]
struct Nothing;
#[cfg(not(windows))]
impl Machine for Nothing {
    fn cursor(&self) -> Option<(i32, i32)> {
        Some((0, 0))
    }
    fn present(&self) -> bool {
        true
    }
    fn set_cursor(&mut self, _: i32, _: i32) {}
    fn screen_height(&self) -> i32 {
        1080
    }
    fn button(&mut self, _: bool, _: bool) -> bool {
        true
    }
    fn wheel(&mut self, _: i32) {}
    fn chord(&mut self, _: &[u16]) {}
    fn front(&self) -> (String, String) {
        Default::default()
    }
}
#[cfg(not(windows))]
fn machine() -> impl Machine + Send {
    Nothing
}
#[cfg(windows)]
fn machine() -> impl Machine + Send {
    windows::Windows
}

#[derive(Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Power {
    Off,
    Starting,
    On,
    Error,
}
#[derive(Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Mode {
    Mouse,
    Magic,
}
#[derive(Clone, Copy, Serialize)]
struct Turn {
    on: bool,
    run: u32,
}
#[derive(Clone, Serialize, Deserialize)]
struct Status {
    state: Power,
    mode: Mode,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    message: Option<String>,
}

type Boxed = Actor<Box<dyn Machine + Send>>;
impl Machine for Box<dyn Machine + Send> {
    fn cursor(&self) -> Option<(i32, i32)> {
        (**self).cursor()
    }
    fn present(&self) -> bool {
        (**self).present()
    }
    fn set_cursor(&mut self, x: i32, y: i32) {
        (**self).set_cursor(x, y)
    }
    fn screen_height(&self) -> i32 {
        (**self).screen_height()
    }
    fn button(&mut self, r: bool, d: bool) -> bool {
        (**self).button(r, d)
    }
    fn wheel(&mut self, a: i32) {
        (**self).wheel(a)
    }
    fn chord(&mut self, k: &[u16]) {
        (**self).chord(k)
    }
    fn front(&self) -> (String, String) {
        (**self).front()
    }
}

struct App {
    actor: Mutex<Boxed>,
    status: Mutex<Status>,
    /// Goes up every time hand control turns on or off. The overlay echoes it, so a late reply
    /// about an earlier session can't change the current one.
    run: AtomicU32,
    /// The last run the overlay says it has stopped the camera for.
    stopped: AtomicU32,
}
fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

fn publish(app: &AppHandle, s: Status) {
    *lock(&app.state::<App>().status) = s.clone();
    let _ = app.emit("status", s);
}
/// The overlay stays open but shrinks to a dot when off. Showing and hiding it would take the
/// keyboard focus away from whatever you are using.
fn fit_overlay(app: &AppHandle, full: bool) {
    let Some(w) = app.get_webview_window("overlay") else { return };
    let _ = w.set_ignore_cursor_events(true);
    let Ok(Some(m)) = w.primary_monitor() else { return };
    let (p, s) = (m.position(), m.size());
    let _ = w.set_position(PhysicalPosition::new(p.x, p.y));
    // One pixel short of full height, or Windows treats it as a full-screen game.
    let _ = w.set_size(if full { PhysicalSize::new(s.width, s.height.saturating_sub(1)) } else { PhysicalSize::new(1, 1) });
}

fn set_power(app: &AppHandle, on: bool, message: Option<String>) {
    let state = app.state::<App>();
    let run = state.run.fetch_add(1, SeqCst) + 1;
    let mode = lock(&state.status).mode;
    if on {
        lock(&state.actor).begin();
        publish(app, Status { state: Power::Starting, mode, message: None });
    } else {
        lock(&state.actor).release();
        publish(app, Status { state: if message.is_some() { Power::Error } else { Power::Off }, mode, message });
    }
    fit_overlay(app, on);
    let _ = app.emit_to("overlay", "power", Turn { on, run });
    if !on {
        // "Off" has to mean the camera is off. If the overlay doesn't confirm, replace it.
        let app = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(1800));
            let state = app.state::<App>();
            if state.run.load(SeqCst) != run || state.stopped.load(SeqCst) >= run {
                return;
            }
            let again = app.clone();
            let _ = app.run_on_main_thread(move || {
                if let Some(w) = again.get_webview_window("overlay") {
                    let _ = w.destroy();
                }
                std::thread::spawn(move || {
                    std::thread::sleep(Duration::from_millis(400)); // the old window has to be gone first
                    let conf = again.config().app.windows.iter().find(|w| w.label == "overlay").cloned();
                    if let Some(w) = conf.and_then(|c| WebviewWindowBuilder::from_config(&again, &c).ok()) {
                        let _ = w.build();
                        fit_overlay(&again, false);
                    }
                });
            });
        });
    }
}
fn is_on(app: &AppHandle) -> bool {
    matches!(lock(&app.state::<App>().status).state, Power::On | Power::Starting)
}
fn show_panel(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("panel") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

/// The overlay asks for something to happen. Refused unless hand control is on. Answers with where
/// the pointer is now.
#[tauri::command]
fn act(app: AppHandle, window: tauri::Window, state: State<App>, command: Command) -> Result<Option<(i32, i32)>, String> {
    if window.label() != "overlay" {
        return Err("not allowed".into());
    }
    if lock(&state.status).state != Power::On {
        return Err("off".into());
    }
    let mut actor = lock(&state.actor);
    let link = actor.run(command, Instant::now());
    let at = actor.m.cursor();
    drop(actor);
    if let Some(url) = link {
        // Starting a browser can take a moment, and the pointer shouldn't freeze meanwhile.
        std::thread::spawn(move || app.opener().open_url(url, None::<&str>));
    }
    Ok(at)
}
#[tauri::command]
fn power(app: AppHandle, on: bool) {
    set_power(&app, on, None);
}
#[tauri::command]
fn status(state: State<App>) -> Status {
    lock(&state.status).clone()
}
/// The overlay says how it is getting on.
#[tauri::command]
fn report(app: AppHandle, status: Status, run: u32) {
    let state = app.state::<App>();
    if matches!(status.state, Power::Off | Power::Error) {
        state.stopped.fetch_max(run, SeqCst);
    }
    // Old news, or news about something already turned off, changes nothing.
    if run != state.run.load(SeqCst) || !is_on(&app) {
        return;
    }
    match status.state {
        Power::Error | Power::Off => {
            let needs_you = status.state == Power::Error;
            set_power(&app, false, status.message);
            if needs_you {
                show_panel(&app);
            }
        }
        _ => publish(&app, status),
    }
}

fn main() {
    let boxed: Box<dyn Machine + Send> = Box::new(machine());
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show_panel(app)))
        .plugin(tauri_plugin_opener::Builder::new().open_js_links_on_click(false).build())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _, e| {
                    if e.state() == ShortcutState::Pressed {
                        set_power(app, !is_on(app), None);
                    }
                })
                .build(),
        )
        .manage(App {
            actor: Mutex::new(Actor::new(boxed)),
            status: Mutex::new(Status { state: Power::Off, mode: Mode::Mouse, message: None }),
            run: AtomicU32::new(0),
            stopped: AtomicU32::new(0),
        })
        // Turning hand control on is the permission. Nothing but the camera, nowhere but the overlay.
        .on_permission_request(|w, kind| {
            if w.label() == "overlay" && kind == PermissionKind::Camera && is_on(w.app_handle()) {
                PermissionResponse::Allow
            } else {
                PermissionResponse::Deny
            }
        })
        .invoke_handler(tauri::generate_handler![act, power, status, report])
        .setup(|app| {
            // Another program may own the shortcut. The app still works without it.
            let _ = app.global_shortcut().register(HOTKEY);
            let toggle = MenuItem::with_id(app, "toggle", "Turn on or off (Ctrl+Alt+Shift+M)", true, None::<&str>)?;
            let open = MenuItem::with_id(app, "open", "Open Mousebender", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let mut tray = TrayIconBuilder::new()
                .tooltip("Mousebender")
                .menu(&Menu::with_items(app, &[&toggle, &open, &quit])?)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, e| match e.id.as_ref() {
                    "toggle" => set_power(app, !is_on(app), None),
                    "open" => show_panel(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, e| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, .. } = e {
                        show_panel(tray.app_handle());
                    }
                });
            if let Some(i) = app.default_window_icon() {
                tray = tray.icon(i.clone());
            }
            tray.build(app)?;
            fit_overlay(app.handle(), false);
            let handle = app.handle().clone();
            let mut away = 0u32;
            std::thread::spawn(move || loop {
                std::thread::sleep(Duration::from_millis(200));
                let here = {
                    let state = handle.state::<App>();
                    let mut actor = lock(&state.actor);
                    actor.watch(Instant::now());
                    actor.m.present()
                };
                // Locked, asleep or switched user: camera off, and it stays off until asked again.
                away = if here { 0 } else { away + 1 };
                if away == 3 && is_on(&handle) {
                    set_power(&handle, false, None);
                }
            });
            Ok(())
        })
        .on_window_event(|w, e| {
            // Closing the panel keeps the tray icon. Quit is in the tray menu.
            if let WindowEvent::CloseRequested { api, .. } = e {
                api.prevent_close();
                if w.label() == "panel" {
                    let _ = w.hide();
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("Mousebender could not start");
    app.run(|app, e| {
        if let RunEvent::Exit = e {
            lock(&app.state::<App>().actor).release();
        }
    });
}
