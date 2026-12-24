//! News while he looks at something else: Windows' own notice with the creature's face, and the
//! taskbar button lit when something waits for him. A press on either opens that job. While the
//! window is in front it says nothing here, and what stood goes away when he comes back.
use super::{App, Handle, Outcome, scene, wide};
use crate::model::News;

#[repr(C)]
struct Data {
    size: u32,
    window: Handle,
    id: u32,
    flags: u32,
    callback: u32,
    icon: Handle,
    tip: [u16; 128],
    state: u32,
    state_mask: u32,
    words: [u16; 256],
    version: u32,
    title: [u16; 64],
    kind: u32,
    guid: [u32; 4],
    face: Handle,
}
#[repr(C)]
struct Flash {
    size: u32,
    window: Handle,
    flags: u32,
    count: u32,
    rate: u32,
}
#[link(name = "shell32")]
unsafe extern "system" {
    fn Shell_NotifyIconW(act: u32, data: *const Data) -> i32;
}
#[link(name = "user32")]
unsafe extern "system" {
    fn FlashWindowEx(flash: *const Flash) -> i32;
    fn GetForegroundWindow() -> Handle;
    fn SetForegroundWindow(w: Handle) -> i32;
    fn ShowWindow(w: Handle, show: i32) -> i32;
    fn IsIconic(w: Handle) -> i32;
    fn PostMessageW(w: Handle, kind: u32, a: usize, b: isize) -> i32;
    fn SendMessageW(w: Handle, kind: u32, a: usize, b: isize) -> isize;
    fn DestroyIcon(icon: Handle) -> i32;
}

/// What Windows sends about the notice, and what the window tells itself once it was pressed.
pub(super) const TOUCHED: u32 = 0x8006;
pub(super) const PRESSED: u32 = 0x8007;
const ADD: u32 = 0;
const CHANGE: u32 = 1;
const REMOVE: u32 = 2;

/// The notice that stands, if any.
#[derive(Default)]
pub(super) struct Notice {
    news: Option<News>,
    face: Face,
}
#[derive(Default)]
struct Face(Handle);
impl Drop for Face {
    fn drop(&mut self) {
        if self.0 != 0 {
            unsafe {
                DestroyIcon(self.0);
            }
        }
    }
}

/// A request that waits is not covered by news that something else is over.
fn replaces(standing: Option<&News>, news: &News) -> bool {
    news.asks || !standing.is_some_and(|standing| standing.asks)
}

fn silenced() -> bool {
    std::env::var("KEYWORK_NOTIFICATIONS").is_ok_and(|set| set.trim().eq_ignore_ascii_case("off"))
}

/// Copies words into a field of the system's, cut between characters to leave its closing zero.
fn put<const N: usize>(words: &str) -> [u16; N] {
    let mut field = [0; N];
    let mut at = 0;
    for c in words.chars() {
        if at + c.len_utf16() >= N {
            break;
        }
        at += c.encode_utf16(&mut field[at..]).len();
    }
    field
}

fn data(w: Handle) -> Data {
    Data {
        size: size_of::<Data>() as u32,
        window: w,
        id: 1,
        flags: 0,
        callback: TOUCHED,
        icon: 0,
        tip: [0; 128],
        state: 0,
        state_mask: 0,
        words: [0; 256],
        version: 0,
        title: [0; 64],
        kind: 0,
        guid: [0; 4],
        face: 0,
    }
}

fn show(w: Handle, news: &News, face: Handle, stands: bool) {
    const PARTS: u32 = 0x1 | 0x2 | 0x4 | 0x10;
    const OWN_FACE: u32 = 0x4;
    const NO_SOUND: u32 = 0x10;
    const LARGE: u32 = 0x20;
    const QUIET_TIME: u32 = 0x80;
    let mark = unsafe { SendMessageW(w, 0x7f, 0, 0) };
    let place = if news.project.is_empty() {
        String::new()
    } else {
        format!("\n{}", news.project)
    };
    let shown = Data {
        flags: PARTS,
        icon: mark,
        tip: put(&news.words),
        title: put(&news.words),
        words: put(&format!("{}{place}", news.title)),
        kind: QUIET_TIME
            | if news.asks { 0 } else { NO_SOUND }
            | if face != 0 { OWN_FACE | LARGE } else { 0 },
        face,
        ..data(w)
    };
    unsafe {
        // Explorer may have started anew since the last one.
        if !stands || Shell_NotifyIconW(CHANGE, &shown) == 0 {
            Shell_NotifyIconW(ADD, &shown);
        }
        if news.asks {
            const TASKBAR: u32 = 2;
            FlashWindowEx(&Flash {
                size: size_of::<Flash>() as u32,
                window: w,
                flags: TASKBAR,
                count: 3,
                rate: 0,
            });
        }
    }
}

pub(super) fn forward(w: Handle) {
    const RESTORE: i32 = 9;
    unsafe {
        if IsIconic(w) != 0 {
            ShowWindow(w, RESTORE);
        }
        SetForegroundWindow(w);
    }
}

/// Windows says what became of the notice or its mark beside the clock; a press on either brings
/// the window forward and then opens the job.
pub(super) fn touched(w: Handle, what: isize) {
    const WORDS_PRESSED: isize = 0x405;
    const MARK_PRESSED: isize = 0x202;
    if matches!(what & 0xffff, WORDS_PRESSED | MARK_PRESSED) {
        // Before coming forward, which takes the notice away.
        unsafe {
            PostMessageW(w, PRESSED, 0, 0);
        }
        forward(w);
    }
}

impl App {
    pub(super) fn tell(&mut self, news: News) {
        let w = self.window.0;
        if self.check || self.sample || silenced() || unsafe { GetForegroundWindow() } == w {
            return;
        }
        if !replaces(self.notice.news.as_ref(), &news) {
            return;
        }
        let face = Face(scene::face_icon(&news.creature));
        show(w, &news, face.0, self.notice.news.is_some());
        self.notice = Notice {
            news: Some(news),
            face,
        };
    }
    /// He is back: what the notice told stands in the window.
    pub(super) fn end_notice(&mut self) {
        if self.notice.news.is_some() && unsafe { GetForegroundWindow() } == self.window.0 {
            self.drop_notice();
        }
    }
    pub(super) fn drop_notice(&mut self) {
        if self.notice.news.take().is_some() {
            unsafe {
                Shell_NotifyIconW(REMOVE, &data(self.window.0));
            }
            self.notice.face = Face::default();
        }
    }
    pub(super) fn open_noticed(&mut self) -> Outcome {
        let Some(key) = self.notice.news.as_ref().map(|news| news.job.clone()) else {
            return Ok(());
        };
        self.drop_notice();
        self.open_job(&key)
    }
}

#[link(name = "kernel32")]
unsafe extern "system" {
    fn CreateMutexW(attributes: usize, owned: i32, name: *const u16) -> Handle;
    fn GetLastError() -> u32;
}
#[link(name = "user32")]
unsafe extern "system" {
    fn RegisterWindowMessageW(name: *const u16) -> u32;
    fn AllowSetForegroundWindow(process: u32) -> i32;
}

/// What a second window says to the first before it goes: come forward.
pub(super) struct Only(u32);

fn only_name(home: &str) -> String {
    let home: String = home
        .to_lowercase()
        .chars()
        .map(|c| if c == '\\' { '/' } else { c })
        .take(200)
        .collect();
    format!("Stead.Native.{home}")
}

impl Only {
    /// One window for each home. None when another already stands: it was asked to come forward.
    pub(super) fn claim() -> Option<Self> {
        const ALREADY_THERE: u32 = 183;
        const EVERY_WINDOW: Handle = 0xffff;
        let name = only_name(&std::env::var("USERPROFILE").unwrap_or_default());
        unsafe {
            let message = RegisterWindowMessageW(wide(&name).as_ptr());
            // Held until the program ends, which gives it back.
            let lock = CreateMutexW(0, 0, wide(&format!("Local\\{name}")).as_ptr());
            if lock != 0 && GetLastError() == ALREADY_THERE && message != 0 {
                AllowSetForegroundWindow(u32::MAX);
                PostMessageW(EVERY_WINDOW, message, 0, 0);
                return None;
            }
            Some(Self(message))
        }
    }
    pub(super) fn calls(&self, kind: u32) -> bool {
        self.0 != 0 && self.0 == kind
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn news(asks: bool) -> News {
        News {
            asks,
            ..News::default()
        }
    }

    #[test]
    fn the_systems_record_has_the_size_windows_expects() {
        assert_eq!(size_of::<Data>(), 976);
        assert_eq!(size_of::<Flash>(), 32);
    }

    #[test]
    fn a_waiting_request_is_not_covered_by_work_that_is_over() {
        assert!(replaces(None, &news(false)));
        assert!(replaces(Some(&news(false)), &news(false)));
        assert!(replaces(Some(&news(false)), &news(true)));
        assert!(replaces(Some(&news(true)), &news(true)));
        assert!(!replaces(Some(&news(true)), &news(false)));
    }

    #[test]
    fn long_words_are_cut_between_characters_and_end() {
        assert_eq!(put::<4>("tea"), [116, 101, 97, 0]);
        assert_eq!(put::<4>("teas"), [116, 101, 97, 0]);
        // A character of two units goes whole or not at all.
        assert_eq!(put::<4>("te\u{1f33f}"), [116, 101, 0, 0]);
    }

    #[test]
    fn each_home_has_a_name_of_its_own_that_a_lock_can_carry() {
        assert_eq!(only_name("C:\\Users\\Wren"), only_name("c:\\users\\wren"));
        assert_ne!(only_name("C:\\Users\\Wren"), only_name("C:\\Users\\Moss"));
        assert!(!only_name("C:\\Users\\Wren").contains('\\'));
        assert!(only_name(&"x".repeat(900)).len() < 240);
    }
}
