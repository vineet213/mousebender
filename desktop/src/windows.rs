//! The real mouse and keyboard, through Windows' own SendInput.
use crate::act::Machine;
use std::mem::{size_of, zeroed};
use windows_sys::Win32::Foundation::{CloseHandle, POINT};
use windows_sys::Win32::System::StationsAndDesktops::{CloseDesktop, OpenInputDesktop, DESKTOP_READOBJECTS};
use windows_sys::Win32::System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION};
use windows_sys::Win32::UI::Input::KeyboardAndMouse::*;
use windows_sys::Win32::UI::WindowsAndMessaging::*;

pub struct Windows;

/// True if Windows took every event.
fn send(inputs: &[INPUT]) -> bool {
    // SAFETY: the pointer and length describe a live slice, and the size is that of INPUT.
    unsafe { SendInput(inputs.len() as u32, inputs.as_ptr(), size_of::<INPUT>() as i32) == inputs.len() as u32 }
}
fn mouse(flags: MOUSE_EVENT_FLAGS, data: i32) -> INPUT {
    let mi = MOUSEINPUT { dx: 0, dy: 0, mouseData: data as u32, dwFlags: flags, time: 0, dwExtraInfo: 0 };
    INPUT { r#type: INPUT_MOUSE, Anonymous: INPUT_0 { mi } }
}
fn key(vk: u16, up: bool) -> INPUT {
    // The Windows key, arrows, paging and media keys are "extended" keys.
    let ext = matches!(vk, 0x21..=0x28 | 0x5B | 0xAD..=0xB3);
    let flags = if ext { KEYEVENTF_EXTENDEDKEY } else { 0 } | if up { KEYEVENTF_KEYUP } else { 0 };
    let ki = KEYBDINPUT { wVk: vk, wScan: 0, dwFlags: flags, time: 0, dwExtraInfo: 0 };
    INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki } }
}

impl Machine for Windows {
    fn cursor(&self) -> Option<(i32, i32)> {
        let mut p = POINT { x: 0, y: 0 };
        // SAFETY: `p` is a valid place to write the result.
        (unsafe { GetCursorPos(&mut p) } != 0).then_some((p.x, p.y))
    }
    fn set_cursor(&mut self, x: i32, y: i32) {
        // SetCursorPos puts it on the exact pixel, on any monitor. The empty move that follows
        // makes apps notice, so buttons light up and drags follow.
        // SAFETY: no pointers involved.
        unsafe { SetCursorPos(x, y) };
        send(&[mouse(MOUSEEVENTF_MOVE, 0)]);
    }
    fn screen_height(&self) -> i32 {
        // SAFETY: no pointers involved.
        unsafe { GetSystemMetrics(SM_CYSCREEN) }.max(480)
    }
    fn present(&self) -> bool {
        // Windows gives ordinary programs no access to the lock screen or a security prompt.
        // SAFETY: the handle is closed once, and only if it was opened.
        unsafe {
            let d = OpenInputDesktop(0, 0, DESKTOP_READOBJECTS);
            if d.is_null() {
                return false;
            }
            CloseDesktop(d);
            true
        }
    }
    fn button(&mut self, right: bool, down: bool) -> bool {
        // People who swap their mouse buttons still expect a pinch to be the main one.
        // SAFETY: no pointers involved.
        let swapped = unsafe { GetSystemMetrics(SM_SWAPBUTTON) } != 0;
        let flag = match (right != swapped, down) {
            (false, true) => MOUSEEVENTF_LEFTDOWN,
            (false, false) => MOUSEEVENTF_LEFTUP,
            (true, true) => MOUSEEVENTF_RIGHTDOWN,
            (true, false) => MOUSEEVENTF_RIGHTUP,
        };
        send(&[mouse(flag, 0)])
    }
    fn wheel(&mut self, amount: i32) {
        send(&[mouse(MOUSEEVENTF_WHEEL, amount)]);
    }
    fn chord(&mut self, keys: &[u16]) {
        // Sent as one batch, so nothing typed at the same moment can land in the middle.
        let all: Vec<INPUT> = keys.iter().map(|k| key(*k, false)).chain(keys.iter().rev().map(|k| key(*k, true))).collect();
        send(&all);
    }
    fn front(&self) -> (String, String) {
        // SAFETY: every buffer is passed with its true length, and the handle is closed once.
        unsafe {
            let w = GetForegroundWindow();
            if w.is_null() {
                return Default::default();
            }
            let mut title = [0u16; 512];
            let n = GetWindowTextW(w, title.as_mut_ptr(), title.len() as i32).max(0) as usize;
            let mut id = zeroed();
            GetWindowThreadProcessId(w, &mut id);
            let p = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, id);
            let mut path = String::new();
            if !p.is_null() {
                let mut buf = [0u16; 1024];
                let mut len = buf.len() as u32;
                if QueryFullProcessImageNameW(p, 0, buf.as_mut_ptr(), &mut len) != 0 {
                    path = String::from_utf16_lossy(&buf[..len as usize]);
                }
                CloseHandle(p);
            }
            let program = path.rsplit('\\').next().unwrap_or_default().to_lowercase();
            (program, String::from_utf16_lossy(&title[..n]).to_lowercase())
        }
    }
}
