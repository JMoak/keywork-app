use super::*;
use std::cell::Cell;

const WM_NCPAINT: u32 = 0x85;
const WM_NCMOUSEMOVE: u32 = 0xa0;
const WM_NCMOUSELEAVE: u32 = 0x2a2;
const WM_VSCROLL: u32 = 0x115;
const HTVSCROLL: usize = 7;
const THUMB: usize = 3;
const STATE_UNAVAILABLE: u32 = 1;
const STATE_INVISIBLE: u32 = 0x8000;
const STATE_PRESSED: u32 = 8;
const WS_VSCROLL: i32 = 0x0020_0000;

thread_local! {
    static HOT: Cell<Handle> = const { Cell::new(0) };
}

pub(super) fn install(w: Handle) {
    for id in [chat::HISTORY, DETAIL, LIST, chat::DRAFT] {
        unsafe {
            SetWindowSubclass(GetDlgItem(w, id), scroll, id as usize, 0);
        }
    }
}

unsafe extern "system" fn scroll(
    child: Handle,
    msg: u32,
    a: usize,
    b: isize,
    id: usize,
    _: usize,
) -> isize {
    let result = unsafe { DefSubclassProc(child, msg, a, b) };
    if msg == 0x82 || HIGH.get() {
        if HOT.get() == child {
            HOT.set(0);
        }
        return result;
    }
    match msg {
        WM_NCMOUSEMOVE if a == HTVSCROLL => {
            if HOT.replace(child) != child {
                unsafe {
                    TrackMouseEvent(&mut Track {
                        size: size_of::<Track>() as u32,
                        flags: 0x12,
                        child,
                        time: 0,
                    });
                }
            }
        }
        WM_NCMOUSELEAVE if HOT.get() == child => HOT.set(0),
        WM_NCPAINT | WM_VSCROLL | 0xf | 0x100 | 0x20a | 0xa1 | 0xa2 | 0x215 | LB_SETTOPINDEX => {}
        0x317 if b & 2 != 0 => {}
        _ => return result,
    }
    if unsafe { GetWindowLongW(child, -16) } & WS_VSCROLL != 0 {
        let dc = if msg == 0x317 { a as Handle } else { 0 };
        paint_bar(child, dc, id as i32);
    }
    result
}

#[repr(C)]
#[derive(Default)]
struct Bar {
    size: u32,
    rect: Rect,
    button: i32,
    top: i32,
    bottom: i32,
    reserved: i32,
    states: [u32; 6],
}

impl Bar {
    fn thumb(&self, dpi: i32, hot: bool) -> Option<[i32; 4]> {
        let width = self.rect.right - self.rect.left;
        let height = self.rect.bottom - self.rect.top;
        if width <= 0
            || self.top < 0
            || self.top >= self.bottom
            || self.bottom > height
            || self.states[THUMB] & (STATE_UNAVAILABLE | STATE_INVISIBLE) != 0
        {
            return None;
        }
        let ink = (((if hot { 4 } else { 3 }) * dpi + 48) / 96).clamp(1, width);
        Some([(width - ink) / 2, self.top, ink, self.bottom - self.top])
    }
}

fn paint_bar(child: Handle, print: Handle, id: i32) {
    const OBJID_VSCROLL: i32 = -5;
    let mut bar = Bar {
        size: size_of::<Bar>() as u32,
        ..Default::default()
    };
    let mut window = Rect::default();
    unsafe {
        if GetScrollBarInfo(child, OBJID_VSCROLL, &mut bar) == 0
            || GetWindowRect(child, &mut window) == 0
            || bar.states[0] & STATE_INVISIBLE != 0
        {
            return;
        }
        let dc = if print != 0 {
            print
        } else {
            GetWindowDC(child)
        };
        if dc == 0 {
            return;
        }
        let saved = SaveDC(dc);
        let p = colors();
        let c = Canvas {
            dc,
            dpi: display_dpi(child).max(96) as i32,
            w: bar.rect.right - bar.rect.left,
            h: bar.rect.bottom - bar.rect.top,
        };
        let x = bar.rect.left - window.left;
        let y = bar.rect.top - window.top;
        c.fill(
            x,
            y,
            c.w,
            c.h,
            if id == chat::DRAFT { p.lift } else { p.bg },
        );
        let hot = HOT.get() == child || bar.states[THUMB] & STATE_PRESSED != 0;
        if let Some([left, top, width, height]) = bar.thumb(c.dpi, hot) {
            c.fill(
                x + left,
                y + top,
                width,
                height,
                if hot { p.white } else { p.muted },
            );
        }
        RestoreDC(dc, saved);
        if print == 0 {
            ReleaseDC(child, dc);
        }
    }
}

#[repr(C)]
struct Track {
    size: u32,
    flags: u32,
    child: Handle,
    time: u32,
}
#[link(name = "user32")]
unsafe extern "system" {
    fn GetScrollBarInfo(child: Handle, id: i32, bar: *mut Bar) -> i32;
    fn GetWindowDC(w: Handle) -> Handle;
    fn ReleaseDC(w: Handle, dc: Handle) -> i32;
    fn TrackMouseEvent(event: *mut Track) -> i32;
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn narrow_ink_tracks_the_native_thumb_inside_the_full_grab_strip() {
        let mut bar = Bar {
            rect: Rect {
                left: 1429,
                right: 1463,
                top: 608,
                bottom: 798,
            },
            top: 34,
            bottom: 111,
            ..Default::default()
        };
        assert_eq!(bar.thumb(192, false), Some([14, 34, 6, 77]));
        assert_eq!(bar.thumb(192, true), Some([13, 34, 8, 77]));
        bar.top = 79;
        bar.bottom = 156;
        assert_eq!(bar.thumb(192, false), Some([14, 79, 6, 77]));
        bar.states[3] = 0x8000;
        assert_eq!(bar.thumb(192, true), None);
    }
}
