use super::*;
use std::cell::Cell;

const WM_NCPAINT: u32 = 0x85;
const WM_NCMOUSEMOVE: u32 = 0xa0;
const WM_NCMOUSELEAVE: u32 = 0x2a2;
const WM_HSCROLL: u32 = 0x114;
const WM_VSCROLL: u32 = 0x115;
const HTHSCROLL: usize = 6;
const HTVSCROLL: usize = 7;
const THUMB: usize = 3;
const STATE_UNAVAILABLE: u32 = 1;
const STATE_INVISIBLE: u32 = 0x8000;
const STATE_PRESSED: u32 = 8;
const WS_VSCROLL: i32 = 0x0020_0000;
const WS_HSCROLL: i32 = 0x0010_0000;

thread_local! {
    static HOT: Cell<Handle> = const { Cell::new(0) };
}

pub(super) fn install(w: Handle) {
    for id in LISTS.into_iter().chain([chat::HISTORY, chat::DRAFT]) {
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
        WM_NCMOUSEMOVE if matches!(a, HTVSCROLL | HTHSCROLL) => {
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
        WM_NCPAINT | WM_HSCROLL | WM_VSCROLL | 0xf | 0x100 | 0x20a | 0xa1 | 0xa2 | 0x215
        | LB_SETTOPINDEX => {}
        0x317 if b & 2 != 0 => {}
        _ => return result,
    }
    let dc = if msg == 0x317 { a as Handle } else { 0 };
    paint_bars(child, dc, id as i32);
    result
}

/// The bar along the foot of the changed lines, after they moved sideways.
pub(super) fn paint_across(child: Handle) {
    paint_bars(child, 0, DIFF);
}
fn paint_bars(child: Handle, print: Handle, id: i32) {
    let style = unsafe { GetWindowLongW(child, -16) };
    let [down, across] = [style & WS_VSCROLL != 0, style & WS_HSCROLL != 0];
    if down {
        paint_bar(child, print, id, false, across);
    }
    if across {
        paint_bar(child, print, id, true, down);
    }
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
    /// The thumb inside its strip, `across` for one that lies along the foot: thin, and a little
    /// thicker under the pointer.
    fn thumb(&self, dpi: i32, hot: bool, across: bool) -> Option<[i32; 4]> {
        let mut size = [
            self.rect.right - self.rect.left,
            self.rect.bottom - self.rect.top,
        ];
        if across {
            size.reverse();
        }
        let [width, length] = size;
        if width <= 0
            || self.top < 0
            || self.top >= self.bottom
            || self.bottom > length
            || self.states[THUMB] & (STATE_UNAVAILABLE | STATE_INVISIBLE) != 0
        {
            return None;
        }
        let ink = (((if hot { 4 } else { 3 }) * dpi + 48) / 96).clamp(1, width);
        let edge = (width - ink) / 2;
        let long = self.bottom - self.top;
        Some(if across {
            [self.top, edge, long, ink]
        } else {
            [edge, self.top, ink, long]
        })
    }
}

fn paint_bar(child: Handle, print: Handle, id: i32, across: bool, both: bool) {
    const OBJID_VSCROLL: i32 = -5;
    const OBJID_HSCROLL: i32 = -6;
    let mut bar = Bar {
        size: size_of::<Bar>() as u32,
        ..Default::default()
    };
    let mut window = Rect::default();
    unsafe {
        if GetScrollBarInfo(
            child,
            if across { OBJID_HSCROLL } else { OBJID_VSCROLL },
            &mut bar,
        ) == 0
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
        let k = kit();
        let c = Canvas {
            dc,
            dpi: display_dpi(child).max(96) as i32,
            w: bar.rect.right - bar.rect.left,
            h: bar.rect.bottom - bar.rect.top,
        };
        let x = bar.rect.left - window.left;
        let y = bar.rect.top - window.top;
        // Where two bars meet, the corner between them is this one's too.
        let corner = if both { c.w.min(c.h) } else { 0 };
        c.fill(
            x,
            y,
            c.w + if across { corner } else { 0 },
            c.h + if across { 0 } else { corner },
            ground(id),
        );
        let hot = HOT.get() == child || bar.states[THUMB] & STATE_PRESSED != 0;
        if let Some([left, top, width, height]) = bar.thumb(c.dpi, hot, across) {
            c.fill(
                x + left,
                y + top,
                width,
                height,
                if hot { k.glyph } else { k.edge_hi },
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
        assert_eq!(bar.thumb(192, false, false), Some([14, 34, 6, 77]));
        assert_eq!(bar.thumb(192, true, false), Some([13, 34, 8, 77]));
        bar.top = 79;
        bar.bottom = 156;
        assert_eq!(bar.thumb(192, false, false), Some([14, 79, 6, 77]));
        // The same thumb along the foot of a list lies on its side.
        let foot = Bar {
            rect: Rect {
                left: 608,
                right: 798,
                top: 1429,
                bottom: 1463,
            },
            top: 34,
            bottom: 111,
            ..Default::default()
        };
        assert_eq!(foot.thumb(192, false, true), Some([34, 14, 77, 6]));
        bar.states[3] = 0x8000;
        assert_eq!(bar.thumb(192, true, false), None);
    }
}
