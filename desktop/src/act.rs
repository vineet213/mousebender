//! Everything the overlay may ask the computer to do. Anything that isn't in [`Command`] or [`Key`]
//! is refused. Moving and clicking can still reach whatever is on screen, so the overlay itself is
//! trusted code: it loads nothing from the internet, and its window can't be opened by other sites.
use serde::Deserialize;
use std::time::{Duration, Instant};

#[derive(Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Key {
    Play,
    Mute,
    NextTrack,
    PrevTrack,
    NextSlide,
    PrevSlide,
    ShowDesktop,
    TaskView,
    Screenshot,
    NextTab,
    PrevTab,
    NewTab,
    ReopenTab,
    Back,
    Forward,
}

#[derive(Deserialize, Debug)]
#[serde(tag = "k", rename_all = "lowercase", deny_unknown_fields)]
pub enum Command {
    Move { dx: f64, dy: f64 },
    Click,
    Right,
    Down,
    Up,
    /// Sent with every camera frame during a drag, to show the overlay is still alive.
    Beat,
    Scroll { d: f64 },
    Volume { up: bool },
    Key { name: Key },
    Swipe { left: bool },
    Open { url: String },
}

/// What the machine underneath can do. Windows has the real one; tests use a fake.
pub trait Machine {
    /// None when Windows won't say, e.g. on the lock screen.
    fn cursor(&self) -> Option<(i32, i32)>;
    fn set_cursor(&mut self, x: i32, y: i32);
    fn screen_height(&self) -> i32;
    /// False if Windows didn't accept it.
    fn button(&mut self, right: bool, down: bool) -> bool;
    /// False on the lock screen, at a Windows security prompt, or after switching user.
    fn present(&self) -> bool;
    fn wheel(&mut self, amount: i32);
    fn chord(&mut self, keys: &[u16]);
    /// Program file name and window title of the app in front, in lower case.
    fn front(&self) -> (String, String);
}

/// Drop a held button if nothing has been heard for this long.
pub const SILENCE: Duration = Duration::from_millis(900);
/// After you touch the real mouse, the hand waits this long.
pub const YIELD: Duration = Duration::from_millis(1200);
/// A misread must never open a pile of tabs.
pub const TAB_GAP: Duration = Duration::from_millis(1200);

pub struct Actor<M: Machine> {
    pub m: M,
    /// Where the pointer was last seen. If it is somewhere else, a person moved it.
    seen: Option<(i32, i32)>,
    tab: Option<Instant>,
    rest: (f64, f64),
    wheel: f64,
    held: bool,
    heard: Instant,
    yielded: Option<Instant>,
}

mod vk {
    pub const SHIFT: u16 = 0x10;
    pub const CTRL: u16 = 0x11;
    pub const ALT: u16 = 0x12;
    pub const WIN: u16 = 0x5B;
    pub const TAB: u16 = 0x09;
    pub const PAGE_UP: u16 = 0x21;
    pub const PAGE_DOWN: u16 = 0x22;
    pub const LEFT: u16 = 0x25;
    pub const RIGHT: u16 = 0x27;
    pub const MUTE: u16 = 0xAD;
    pub const VOLUME_DOWN: u16 = 0xAE;
    pub const VOLUME_UP: u16 = 0xAF;
    pub const NEXT_TRACK: u16 = 0xB0;
    pub const PREV_TRACK: u16 = 0xB1;
    pub const PLAY: u16 = 0xB3;
    pub const D: u16 = b'D' as u16;
    pub const S: u16 = b'S' as u16;
    pub const T: u16 = b'T' as u16;
}

fn chord(k: Key) -> &'static [u16] {
    use vk::*;
    match k {
        Key::Play => &[PLAY],
        Key::Mute => &[MUTE],
        Key::NextTrack => &[NEXT_TRACK],
        Key::PrevTrack => &[PREV_TRACK],
        Key::NextSlide => &[PAGE_DOWN],
        Key::PrevSlide => &[PAGE_UP],
        Key::ShowDesktop => &[WIN, D],
        Key::TaskView => &[WIN, TAB],
        Key::Screenshot => &[WIN, SHIFT, S],
        Key::NextTab => &[CTRL, TAB],
        Key::PrevTab => &[CTRL, SHIFT, TAB],
        Key::NewTab => &[CTRL, T],
        Key::ReopenTab => &[CTRL, SHIFT, T],
        Key::Back => &[ALT, LEFT],
        Key::Forward => &[ALT, RIGHT],
    }
}

const SLIDES: [&str; 5] = ["powerpnt.exe", "acrobat.exe", "acrord32.exe", "sumatrapdf.exe", "soffice.bin"];
const BROWSERS: [&str; 6] = ["chrome.exe", "msedge.exe", "brave.exe", "firefox.exe", "opera.exe", "vivaldi.exe"];

/// Tab shortcuts mean something else in other programs, so they only go to browsers.
fn is_tab(k: Key) -> bool {
    matches!(k, Key::NextTab | Key::PrevTab | Key::NewTab | Key::ReopenTab)
}

/// Swiping turns slides in slide tools, changes tabs in browsers and skips tracks anywhere else.
pub fn swipe(program: &str, title: &str, left: bool) -> Key {
    let browser = BROWSERS.contains(&program);
    if SLIDES.contains(&program) || (browser && title.contains("google slides")) {
        return if left { Key::NextSlide } else { Key::PrevSlide };
    }
    if browser {
        return if left { Key::NextTab } else { Key::PrevTab };
    }
    if left {
        Key::NextTrack
    } else {
        Key::PrevTrack
    }
}

/// Only ordinary web links. Windows would happily run a file or an app link otherwise.
pub fn web_link(text: &str) -> Option<String> {
    if text.len() > 2048 {
        return None;
    }
    let u = url::Url::parse(text).ok()?;
    let plain = matches!(u.scheme(), "https" | "http") && u.has_host() && u.username().is_empty() && u.password().is_none();
    plain.then(|| u.to_string())
}

impl<M: Machine> Actor<M> {
    pub fn new(m: M) -> Self {
        Self { m, seen: None, tab: None, rest: (0.0, 0.0), wheel: 0.0, held: false, heard: Instant::now(), yielded: None }
    }

    /// Forget the past, when hand control turns on.
    pub fn begin(&mut self) {
        self.release();
        self.seen = self.m.cursor();
        self.yielded = None;
        self.rest = (0.0, 0.0);
        self.wheel = 0.0;
    }

    /// Notices the real mouse, which always wins, however long ago the hand last moved.
    fn yields(&mut self, now: Instant) -> bool {
        if let Some(at) = self.m.cursor() {
            if let Some((x, y)) = self.seen {
                if (at.0 - x).abs() + (at.1 - y).abs() > 3 {
                    self.yielded = Some(now);
                    self.release();
                }
            }
            self.seen = Some(at);
        }
        self.yielded.is_some_and(|t| now - t < YIELD)
    }

    pub fn release(&mut self) {
        // Keep trying: Windows can refuse while the screen is locked.
        if self.held && self.m.button(false, false) {
            self.held = false;
        }
    }

    /// Called on a timer, so a crashed or frozen overlay can't leave the button stuck.
    pub fn watch(&mut self, now: Instant) {
        let person = self.yields(now);
        if self.held && (person || now - self.heard > SILENCE) {
            self.release();
        }
    }

    /// Runs a command. Returns a link when one should be opened.
    pub fn run(&mut self, c: Command, now: Instant) -> Option<String> {
        self.heard = now;
        let wait = self.yields(now);
        match c {
            Command::Up => self.release(),
            Command::Move { .. } | Command::Click | Command::Right | Command::Down | Command::Beat if wait => {}
            Command::Move { dx, dy } => {
                if !dx.is_finite() || !dy.is_finite() {
                    return None;
                }
                let h = self.m.screen_height() as f64;
                let Some((x, y)) = self.m.cursor() else { return None };
                // Keep the fractions, or slow movement would round away to nothing.
                let fx = dx.clamp(-1.0, 1.0) * h + self.rest.0;
                let fy = dy.clamp(-1.0, 1.0) * h + self.rest.1;
                self.rest = (fx.fract(), fy.fract());
                self.m.set_cursor(x + fx.trunc() as i32, y + fy.trunc() as i32);
                // Windows may stop it at the edge of the screen, so remember where it really is.
                self.seen = self.m.cursor();
            }
            Command::Click if !self.held => {
                self.m.button(false, true);
                self.m.button(false, false);
            }
            Command::Right if !self.held => {
                self.m.button(true, true);
                self.m.button(true, false);
            }
            Command::Down if !self.held => {
                self.held = self.m.button(false, true);
            }
            Command::Click | Command::Right | Command::Down | Command::Beat => {}
            Command::Scroll { d } if d.is_finite() => {
                self.wheel += d.clamp(-0.5, 0.5) * 2200.0;
                let whole = self.wheel.trunc();
                self.wheel -= whole;
                if whole != 0.0 {
                    self.m.wheel(whole as i32);
                }
            }
            Command::Scroll { .. } => {}
            Command::Volume { up } => self.m.chord(&[if up { vk::VOLUME_UP } else { vk::VOLUME_DOWN }]),
            Command::Key { name: Key::NewTab | Key::ReopenTab } | Command::Open { .. } if self.tab.is_some_and(|t| now - t < TAB_GAP) => {}
            Command::Key { name } => {
                if !is_tab(name) || BROWSERS.contains(&self.m.front().0.as_str()) {
                    if matches!(name, Key::NewTab | Key::ReopenTab) {
                        self.tab = Some(now);
                    }
                    self.m.chord(chord(name));
                }
            }
            Command::Swipe { left } => {
                let (program, title) = self.m.front();
                self.m.chord(chord(swipe(&program, &title, left)));
            }
            Command::Open { url } => {
                self.tab = Some(now);
                return web_link(&url);
            }
        }
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[derive(Default)]
    struct Fake {
        at: (i32, i32),
        stuck: bool,
        log: Vec<String>,
        front: (String, String),
    }
    impl Machine for Fake {
        fn cursor(&self) -> Option<(i32, i32)> {
            Some(self.at)
        }
        fn present(&self) -> bool {
            true
        }
        fn set_cursor(&mut self, x: i32, y: i32) {
            self.at = (x.clamp(0, 1919), y.clamp(0, 1079));
        }
        fn screen_height(&self) -> i32 {
            1080
        }
        fn button(&mut self, right: bool, down: bool) -> bool {
            if self.stuck {
                return false;
            }
            self.log.push(format!("{}{}", if right { "R" } else { "L" }, if down { "+" } else { "-" }));
            true
        }
        fn wheel(&mut self, a: i32) {
            self.log.push(format!("w{a}"));
        }
        fn chord(&mut self, k: &[u16]) {
            self.log.push(format!("{k:x?}"));
        }
        fn front(&self) -> (String, String) {
            self.front.clone()
        }
    }
    fn actor() -> (Actor<Fake>, Instant) {
        (Actor::new(Fake { at: (500, 500), ..Default::default() }), Instant::now())
    }
    fn parse(s: &str) -> Result<Command, serde_json::Error> {
        serde_json::from_str(s)
    }

    #[test]
    fn slow_movement_adds_up() {
        let (mut a, t) = actor();
        for _ in 0..100 {
            a.run(Command::Move { dx: 0.0005, dy: 0.0 }, t);
        }
        assert!((a.m.at.0 - 554).abs() <= 1, "{:?}", a.m.at);
    }
    #[test]
    fn the_real_mouse_wins() {
        let (mut a, t) = actor();
        a.run(Command::Move { dx: 0.1, dy: 0.0 }, t);
        a.run(Command::Down, t);
        a.m.at = (900, 100); // the person moves their own mouse
        a.run(Command::Move { dx: 0.1, dy: 0.0 }, t + Duration::from_millis(30));
        a.run(Command::Click, t + Duration::from_millis(60));
        assert_eq!(a.m.at, (900, 100));
        assert_eq!(a.m.log, ["L+", "L-"], "the drag is let go and the click ignored");
        a.run(Command::Move { dx: 0.1, dy: 0.0 }, t + Duration::from_secs(2));
        assert_eq!(a.m.at, (1008, 100));
    }
    #[test]
    fn the_real_mouse_wins_long_after_the_hand_stopped() {
        let (mut a, t) = actor();
        let ms = |n| t + Duration::from_millis(n);
        a.run(Command::Move { dx: 0.1, dy: 0.0 }, t);
        a.run(Command::Down, t);
        for i in 1..40 {
            a.run(Command::Beat, ms(i * 100)); // held still for four seconds
        }
        a.m.at = (900, 100);
        a.watch(ms(4000));
        assert_eq!(a.m.log, ["L+", "L-"]);
        a.run(Command::Click, ms(4100));
        assert_eq!(a.m.log.len(), 2, "no click where the person is pointing");
        // While the person keeps moving, the hand keeps waiting.
        for i in 0..60 {
            a.m.at.0 -= 9;
            a.run(Command::Move { dx: 0.1, dy: 0.0 }, ms(4200 + i * 100));
            a.run(Command::Click, ms(4250 + i * 100));
        }
        assert_eq!((a.m.at.0, a.m.log.len()), (360, 2));
    }
    #[test]
    fn a_refused_button_up_is_tried_again() {
        let (mut a, t) = actor();
        a.run(Command::Down, t);
        a.m.stuck = true;
        a.watch(t + Duration::from_secs(1));
        a.m.stuck = false;
        a.watch(t + Duration::from_secs(2));
        a.watch(t + Duration::from_secs(3));
        assert_eq!(a.m.log, ["L+", "L-"]);
    }
    #[test]
    fn tabs_cannot_pile_up() {
        let (mut a, t) = actor();
        let open = || Command::Open { url: "https://github.com".into() };
        assert!(a.run(open(), t).is_some());
        assert!(a.run(open(), t + Duration::from_millis(500)).is_none());
        assert!(a.run(open(), t + Duration::from_millis(1300)).is_some());
    }
    #[test]
    fn the_screen_edge_is_not_mistaken_for_a_real_mouse() {
        let (mut a, t) = actor();
        for _ in 0..5 {
            a.run(Command::Move { dx: 1.0, dy: 0.0 }, t);
        }
        a.run(Command::Click, t);
        assert_eq!((a.m.at.0, a.m.log.len()), (1919, 2));
    }
    #[test]
    fn a_silent_overlay_cannot_leave_the_button_down() {
        let (mut a, t) = actor();
        a.run(Command::Down, t);
        a.watch(t + Duration::from_millis(500));
        assert_eq!(a.m.log, ["L+"]);
        a.run(Command::Beat, t + Duration::from_millis(800));
        a.watch(t + Duration::from_millis(1500));
        assert_eq!(a.m.log, ["L+"]);
        a.watch(t + Duration::from_millis(1800));
        a.watch(t + Duration::from_millis(1900));
        assert_eq!(a.m.log, ["L+", "L-"]);
    }
    #[test]
    fn swipes_fit_the_app_in_front() {
        assert_eq!(swipe("powerpnt.exe", "", true), Key::NextSlide);
        assert_eq!(swipe("msedge.exe", "plan - google slides - edge", false), Key::PrevSlide);
        assert_eq!(swipe("chrome.exe", "news", true), Key::NextTab);
        assert_eq!(swipe("notepad.exe", "", true), Key::NextTrack);
    }
    #[test]
    fn tab_shortcuts_only_reach_browsers() {
        let (mut a, t) = actor();
        a.m.front.0 = "code.exe".into();
        a.run(Command::Key { name: Key::NewTab }, t);
        assert!(a.m.log.is_empty());
        a.m.front.0 = "firefox.exe".into();
        a.run(Command::Key { name: Key::NewTab }, t);
        assert_eq!(a.m.log.len(), 1);
    }
    #[test]
    fn only_web_links_open() {
        assert!(web_link("https://github.com/").is_some());
        for bad in ["file:///C:/Windows/System32/cmd.exe", "C:\\x.exe", "javascript:1", "ms-settings:", "https://a@b.com", "", "calc", "https://"] {
            assert!(web_link(bad).is_none(), "{bad}");
        }
    }
    #[test]
    fn unknown_commands_are_refused() {
        assert!(parse(r#"{"k":"move","dx":0.1,"dy":0}"#).is_ok());
        assert!(parse(r#"{"k":"key","name":"nexttab"}"#).is_ok());
        for bad in [r#"{"k":"run","cmd":"x"}"#, r#"{"k":"key","name":"delete"}"#, r#"{"k":"key","name":13}"#, r#"{"k":"open"}"#] {
            assert!(parse(bad).is_err(), "{bad}");
        }
        let (mut a, t) = actor();
        a.run(Command::Move { dx: f64::NAN, dy: f64::INFINITY }, t);
        a.run(Command::Scroll { d: f64::NAN }, t);
        assert_eq!((a.m.at, a.m.log.len()), ((500, 500), 0));
    }
}
