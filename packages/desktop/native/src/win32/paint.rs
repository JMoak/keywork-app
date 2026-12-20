use super::*;
use std::cell::RefCell;
use std::collections::HashMap;

pub(super) const ART: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/habitat.bin"));
pub(super) type Color = u32;
pub(super) const PALETTE_BYTES: usize = 13 * 3;
#[derive(Clone, Copy)]
pub(super) struct Palette {
    pub bg: Color,
    pub lift: Color,
    pub text: Color,
    pub muted: Color,
    pub border: Color,
    pub violet: Color,
    pub rose: Color,
    pub amber: Color,
    pub gold: Color,
    pub deep: Color,
    pub white: Color,
    pub blue: Color,
}
const fn swatch(start: usize, index: usize) -> Color {
    let i = start + index * 3;
    u32::from_le_bytes([ART[i], ART[i + 1], ART[i + 2], 0])
}
const fn palette(start: usize) -> Palette {
    Palette {
        bg: swatch(start, 0),
        lift: swatch(start, 2),
        text: swatch(start, 3),
        muted: swatch(start, 4),
        border: swatch(start, 5),
        violet: swatch(start, 6),
        rose: swatch(start, 8),
        amber: swatch(start, 9),
        gold: swatch(start, 10),
        deep: swatch(start, 11),
        white: swatch(start, 1),
        blue: swatch(start, 12),
    }
}
const NIGHT: Palette = palette(0);
const DAY: Palette = palette(PALETTE_BYTES);
thread_local! {
    static DAYLIGHT: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    static DAY_SKY: std::cell::Cell<Color> = const { std::cell::Cell::new(DAY.bg) };
    static NIGHT_SKY: std::cell::Cell<Color> = const { std::cell::Cell::new(NIGHT.bg) };
}
const WINDOW: i32 = 5;
const WINDOW_TEXT: i32 = 8;
const HIGHLIGHT: i32 = 13;
const HIGHLIGHT_TEXT: i32 = 14;
const BUTTON_FACE: i32 = 15;
const GRAY_TEXT: i32 = 17;
const BUTTON_TEXT: i32 = 18;
const HOTLIGHT: i32 = 26;

fn system_pair(selected: bool, button: bool, disabled: bool, link: bool) -> (i32, i32) {
    if selected && !disabled {
        (HIGHLIGHT, HIGHLIGHT_TEXT)
    } else if button && !link {
        (BUTTON_FACE, if disabled { GRAY_TEXT } else { BUTTON_TEXT })
    } else {
        (
            WINDOW,
            if disabled {
                GRAY_TEXT
            } else if link {
                HOTLIGHT
            } else {
                WINDOW_TEXT
            },
        )
    }
}

fn system_palette(selected: bool, button: bool, disabled: bool, link: bool) -> Palette {
    let (background, foreground) = system_pair(selected, button, disabled, link);
    let bg = unsafe { GetSysColor(background) };
    let ink = unsafe { GetSysColor(foreground) };
    Palette {
        bg,
        lift: bg,
        text: ink,
        muted: ink,
        border: ink,
        violet: ink,
        rose: ink,
        amber: ink,
        gold: ink,
        deep: bg,
        white: ink,
        blue: ink,
    }
}

pub(super) fn colors() -> Palette {
    if HIGH.get() {
        return system_palette(false, false, false, false);
    }
    if DAYLIGHT.get() {
        DAY
    } else {
        Palette {
            bg: NIGHT_SKY.get(),
            ..NIGHT
        }
    }
}

pub(super) const COAT_BYTES: usize = 5 * 2 * 8 * 8 * 3;
thread_local! {static KIT: std::cell::Cell<usize> = const{std::cell::Cell::new(0)};}
pub(super) fn coat(id: usize) -> Color {
    if id / 8 >= scene::skin_count() {
        return colors().text;
    }
    shade(id, 7)
}
pub(super) fn coat_on_sky(id: usize) -> Color {
    pigment(id, 7, false)
}
pub(super) fn shade(id: usize, slot: usize) -> Color {
    pigment(id, slot, DAYLIGHT.get())
}
fn pigment(id: usize, slot: usize, day: bool) -> Color {
    if HIGH.get() {
        return if slot == 0 {
            colors().bg
        } else {
            colors().text
        };
    }
    let group = (KIT.get() * 2 + usize::from(day)) * 8 + id % 8;
    swatch(2 * PALETTE_BYTES, group * 8 + slot)
}

#[repr(C)]
struct Item {
    kind: u32,
    id: u32,
    index: u32,
    action: u32,
    state: u32,
    child: Handle,
    dc: Handle,
    rect: Rect,
    data: usize,
}
#[repr(C)]
struct Contrast {
    size: u32,
    flags: u32,
    scheme: *mut u16,
}

type Subclass = unsafe extern "system" fn(Handle, u32, usize, isize, usize, usize) -> isize;
#[link(name = "comctl32")]
unsafe extern "system" {
    fn SetWindowSubclass(w: Handle, callback: Subclass, id: usize, data: usize) -> i32;
    fn DefSubclassProc(w: Handle, msg: u32, a: usize, b: isize) -> isize;
}
#[link(name = "gdi32")]
unsafe extern "system" {
    fn CreateFontW(
        h: i32,
        w: i32,
        e: i32,
        o: i32,
        weight: i32,
        italic: u32,
        underline: u32,
        strike: u32,
        charset: u32,
        out: u32,
        clip: u32,
        quality: u32,
        pitch: u32,
        name: *const u16,
    ) -> Handle;
    fn GetTextExtentExPointW(
        dc: Handle,
        text: *const u16,
        length: i32,
        max: i32,
        fit: *mut i32,
        advances: *mut i32,
        size: *mut [i32; 2],
    ) -> i32;
    fn GetStockObject(index: i32) -> Handle;
    fn SetDCBrushColor(dc: Handle, c: u32) -> u32;
    fn SetTextColor(dc: Handle, c: u32) -> u32;
    fn SetBkColor(dc: Handle, c: u32) -> u32;
    fn SetBkMode(dc: Handle, m: i32) -> i32;
    fn SelectObject(dc: Handle, object: Handle) -> Handle;
    fn DeleteObject(object: Handle) -> i32;
    fn IntersectClipRect(dc: Handle, left: i32, top: i32, right: i32, bottom: i32) -> i32;
    fn SaveDC(dc: Handle) -> i32;
    fn RestoreDC(dc: Handle, level: i32) -> i32;
    fn CreateCompatibleDC(dc: Handle) -> Handle;
    fn CreateDIBSection(
        dc: Handle,
        info: *const u32,
        usage: u32,
        data: *mut *mut u32,
        section: Handle,
        offset: u32,
    ) -> Handle;
    fn BitBlt(
        dc: Handle,
        x: i32,
        y: i32,
        w: i32,
        h: i32,
        from: Handle,
        sx: i32,
        sy: i32,
        rop: u32,
    ) -> i32;
    fn DeleteDC(dc: Handle) -> i32;
}
#[link(name = "user32")]
unsafe extern "system" {
    fn CreateIcon(
        module: Handle,
        width: i32,
        height: i32,
        planes: u8,
        bits: u8,
        and_bits: *const u8,
        xor_bits: *const u8,
    ) -> Handle;
    fn DestroyIcon(icon: Handle) -> i32;
    fn DrawTextW(dc: Handle, text: *const u16, count: i32, rect: *mut Rect, format: u32) -> i32;
    fn FillRect(dc: Handle, r: *const Rect, brush: Handle) -> i32;
    fn GetSystemMetricsForDpi(index: i32, dpi: u32) -> i32;
    fn GetDlgCtrlID(w: Handle) -> i32;
    fn SystemParametersInfoW(action: u32, size: u32, p: *mut std::ffi::c_void, flags: u32) -> i32;
    pub(super) fn IsIconic(w: Handle) -> i32;
    fn GetSysColor(index: i32) -> u32;
    fn RedrawWindow(w: Handle, rect: *const Rect, region: Handle, flags: u32) -> i32;
}
#[link(name = "uxtheme")]
unsafe extern "system" {
    fn SetWindowTheme(w: Handle, theme: *const u16, id: *const u16) -> i32;
}
#[link(name = "dwmapi")]
unsafe extern "system" {
    fn DwmSetWindowAttribute(w: Handle, attr: u32, value: *const u32, size: u32) -> i32;
}
pub(super) fn contrast() -> bool {
    let mut data = Contrast {
        size: size_of::<Contrast>() as u32,
        flags: 0,
        scheme: std::ptr::null_mut(),
    };
    unsafe {
        SystemParametersInfoW(0x42, data.size, (&mut data as *mut Contrast).cast(), 0);
    }
    data.flags & 1 != 0
}
pub(super) fn motion() -> bool {
    let mut animate = 0u32;
    unsafe {
        SystemParametersInfoW(0x1042, 0, (&mut animate as *mut u32).cast(), 0);
    }
    animate != 0 && !contrast()
}
pub(super) fn mix(a: Color, b: Color, amount: u32) -> Color {
    let channel = |shift: u32| {
        ((((a >> shift) & 255) * (100 - amount) + ((b >> shift) & 255) * amount + 50) / 100)
            << shift
    };
    channel(0) | channel(8) | channel(16)
}
struct Fonts(RefCell<HashMap<(i32, i32, u32), Handle>>);
impl Drop for Fonts {
    fn drop(&mut self) {
        for font in self.0.get_mut().values() {
            unsafe {
                DeleteObject(*font);
            }
        }
    }
}
thread_local! {
    static HIGH:std::cell::Cell<bool>=std::cell::Cell::new(contrast());
    static OVER_ART:std::cell::Cell<bool>=const {std::cell::Cell::new(false)};
    static FONTS:Fonts=Fonts(RefCell::new(HashMap::new()));
}
pub(super) const MIN_FONT: i32 = 11;
pub(super) const MONO: i32 = 402;
pub(super) const BOOK: i32 = 403;
fn font(px: i32, weight: i32) -> Handle {
    const ANTIALIASED_QUALITY: u32 = 4;
    const CLEARTYPE_QUALITY: u32 = 5;
    let quality = if OVER_ART.get() {
        ANTIALIASED_QUALITY
    } else {
        CLEARTYPE_QUALITY
    };
    FONTS.with(|fonts| {
        *fonts
            .0
            .borrow_mut()
            .entry((px, weight, quality))
            .or_insert_with(|| {
                let (face, bold) = match weight {
                    BOOK => (typefaces::BOOK, 400),
                    MONO => (typefaces::MONO, 400),
                    _ => (typefaces::MONO, weight),
                };
                unsafe {
                    CreateFontW(
                        -px,
                        0,
                        0,
                        0,
                        bold,
                        0,
                        0,
                        0,
                        1,
                        0,
                        0,
                        quality,
                        0,
                        wide(face).as_ptr(),
                    )
                }
            })
    })
}
const MARK: [&str; 10] = [
    "     #     ",
    "    ###    ",
    "   #####   ",
    "  ### ###  ",
    " ###   ### ",
    "###  #  ###",
    " ## ### ## ",
    " ##  #  ## ",
    " ##     ## ",
    " ######### ",
];
struct Icon(Handle);
impl Drop for Icon {
    fn drop(&mut self) {
        unsafe {
            DestroyIcon(self.0);
        }
    }
}
thread_local! {
    static MARK_ICON:Icon= {
        let mut pixels=[0u32;32*32];
        for (y,line) in MARK.iter().enumerate() {
            for (x,byte) in line.bytes().enumerate() {
                for dy in 0..2 {for dx in 0..2 {
                    let i=(y*2+dy+6)*32+x*2+dx+5;
                    let color=if byte==b'#'{colors().gold}else{colors().bg};
                    pixels[i]=0xff000000|(color.swap_bytes()>>8);
                }}
            }
        }
        Icon(unsafe{CreateIcon(0,32,32,1,32,[0u8;128].as_ptr(),pixels.as_ptr().cast())})
    };
}
pub(super) fn initialize(w: Handle) {
    let high = contrast();
    unsafe {
        MARK_ICON.with(|icon| {
            if icon.0 != 0 {
                SendMessageW(w, 0x80, 0, icon.0);
                SendMessageW(w, 0x80, 1, icon.0);
            }
        });
    }
    if !high {
        chrome(w, false);
    }
    fonts(w);
    transcript::retint(w);
    fields::install(w);
    scroll::install(w);
}

mod fields {
    use super::*;
    use chat::{DRAFT, HISTORY, ROSTER};

    pub(super) fn install(w: Handle) {
        for id in [ROSTER, DRAFT, HISTORY, SEARCH, DETAIL, LIST] {
            unsafe {
                SetWindowSubclass(GetDlgItem(w, id), field, id as usize, 0);
            }
        }
    }

    unsafe extern "system" fn field(
        child: Handle,
        msg: u32,
        a: usize,
        b: isize,
        id: usize,
        _data: usize,
    ) -> isize {
        if id as i32 == ROSTER && matches!(msg, 0xf | 0x318) {
            return paint_chooser(child, msg, a);
        }
        if msg == 0xf && matches!(id as i32, LIST | HISTORY) && !HIGH.get() {
            let mut r = Rect::default();
            unsafe {
                GetClientRect(child, &mut r);
                r.top = (r.bottom - FADE * GetDpiForWindow(child) as i32 / 96).max(0);
                InvalidateRect(child, &r, 0);
            }
        }
        let result = unsafe { DefSubclassProc(child, msg, a, b) };
        if matches!(id as i32, HISTORY | DETAIL)
            && matches!(msg, 7 | 0xb1 | 0x437 | 0x202 | 0x101)
            && unsafe { GetFocus() } == child
        {
            unsafe {
                HideCaret(child);
            }
        }
        match msg {
            0x0007 | 0x0008 | 0x000c | 0x0102 | 0x0300..=0x0303 => unsafe {
                InvalidateRect(child, std::ptr::null(), 0);
            },
            0xf | 0x318 => unsafe {
                let dc = if msg == 0xf {
                    GetDC(child)
                } else {
                    a as Handle
                };
                if dc == 0 {
                    return result;
                }
                let mut r = Rect::default();
                GetClientRect(child, &mut r);
                let saved = SaveDC(dc);
                let c = Canvas {
                    dc,
                    dpi: GetDpiForWindow(child).max(96) as i32,
                    w: r.right,
                    h: r.bottom,
                };
                draw(child, id as i32, &c);
                RestoreDC(dc, saved);
                if msg == 0xf {
                    ReleaseDC(child, dc);
                }
            },
            _ => {}
        }
        result
    }

    const FADE: i32 = 20;

    #[link(name = "user32")]
    unsafe extern "system" {
        fn GetScrollInfo(child: Handle, bar: i32, info: *mut [i32; 7]) -> i32;
    }

    #[link(name = "msimg32")]
    unsafe extern "system" {
        fn AlphaBlend(
            dc: Handle,
            x: i32,
            y: i32,
            width: i32,
            height: i32,
            source: Handle,
            sx: i32,
            sy: i32,
            sw: i32,
            sh: i32,
            blend: u32,
        ) -> i32;
    }

    fn fade_tail(child: Handle, id: i32, c: &Canvas) {
        if HIGH.get() || !matches!(id, LIST | HISTORY) {
            return;
        }
        let mut info = [28, 7, 0, 0, 0, 0, 0];
        if unsafe { GetScrollInfo(child, 1, &mut info) } == 0
            || info[4] <= 0
            || info[5].saturating_add(info[4]) > info[3]
        {
            return;
        }
        let size = if id == LIST {
            let row = unsafe { SendMessageW(child, 0x1a1, 0, 0) }.max(1) as i32;
            c.px(FADE).min(c.h % row)
        } else {
            c.px(FADE).min(c.h / 3)
        };
        if size <= 0 {
            return;
        }
        let Some(pixel) = BackBuffer::new(&Canvas { w: 1, h: 1, ..*c }) else {
            return;
        };
        let ground = Canvas {
            dc: pixel.dc,
            w: 1,
            h: 1,
            ..*c
        };
        ground.fill(0, 0, 1, 1, colors().bg);
        for i in 0..5 {
            let top = c.h - size + size * i / 5;
            let next = c.h - size + size * (i + 1) / 5;
            if next > top {
                unsafe {
                    AlphaBlend(
                        c.dc,
                        0,
                        top,
                        c.w,
                        next - top,
                        pixel.dc,
                        0,
                        0,
                        1,
                        1,
                        (((i + 1) * 51) as u32) << 16,
                    );
                }
            }
        }
    }

    fn draw(child: Handle, id: i32, c: &Canvas) {
        fade_tail(child, id, c);
        let p = colors();
        let px = |n| c.px(n);
        let focus = (unsafe { GetFocus() }) == child;
        if id == LIST {
            if unsafe { SendMessageW(child, 0x18b, 0, 0) } == 0 {
                c.text(
                    [px(5), 0, c.w - px(10), px(36)],
                    "No updates to show.",
                    13,
                    MONO,
                    p.text,
                    false,
                );
                if keyboard_focus(child) {
                    c.focus(c.full());
                }
            }
            return;
        }
        if matches!(id, DRAFT | SEARCH) {
            let u = px(1);
            if HIGH.get() {
                for y in [0, c.h - u] {
                    c.fill(0, y, c.w, u, p.text);
                }
                for x in [0, c.w - u] {
                    c.fill(x, 0, u, c.h, p.text);
                }
            } else if id == SEARCH {
                c.fill(0, c.h - u, c.w, u, if focus { p.text } else { p.border });
            } else {
                for x in [0, c.w - u] {
                    for y in [0, c.h - u] {
                        c.fill(x, y, u, u, p.bg);
                    }
                }
            }
            if id == DRAFT {
                c.glyph(&[24, 12, 6, 3, 6, 12, 24], 5, px(12), px(16), p.blue);
            }
            if unsafe { GetWindowTextLengthW(child) } == 0 && !focus {
                let x = if id == DRAFT { px(22) } else { px(9) };
                let hint = if id == DRAFT {
                    "Write a message…"
                } else {
                    "Search feed"
                };
                let edit_font = if id == DRAFT {
                    unsafe { SendMessageW(child, 0x31, 0, 0) }
                } else {
                    0
                };
                c.draw_text(
                    [x, 0, c.w - x - px(5), c.h],
                    hint,
                    if edit_font == 0 {
                        font(px(13), MONO)
                    } else {
                        edit_font
                    },
                    if HIGH.get() {
                        p.text
                    } else {
                        mix(p.muted, p.text, 48)
                    },
                    false,
                );
            }
        }
        if keyboard_focus(child) || focus && matches!(id, DRAFT | SEARCH) {
            c.focus(c.full());
        }
    }

    #[link(name = "user32")]
    unsafe extern "system" {
        fn HideCaret(w: Handle) -> i32;
    }
    #[repr(C)]
    #[derive(Default)]
    struct Paint {
        dc: Handle,
        erase: i32,
        update: Rect,
        restore: i32,
        incremental: i32,
        reserved: [u8; 32],
    }
    #[link(name = "user32")]
    unsafe extern "system" {
        fn BeginPaint(w: Handle, paint: *mut Paint) -> Handle;
        fn EndPaint(w: Handle, paint: *const Paint) -> i32;
    }

    fn paint_chooser(child: Handle, msg: u32, a: usize) -> isize {
        const WM_PAINT: u32 = 0xf;
        unsafe {
            let mut paint = Paint::default();
            let dc = if msg == WM_PAINT {
                BeginPaint(child, &mut paint)
            } else {
                a as Handle
            };
            let mut r = Rect::default();
            if dc != 0 && GetClientRect(child, &mut r) != 0 {
                let saved = SaveDC(dc);
                draw_chooser(
                    child,
                    &Canvas {
                        dc,
                        dpi: GetDpiForWindow(child).max(96) as i32,
                        w: r.right,
                        h: r.bottom,
                    },
                );
                RestoreDC(dc, saved);
            }
            if msg == WM_PAINT {
                EndPaint(child, &paint);
            }
        }
        0
    }

    fn draw_chooser(child: Handle, c: &Canvas) {
        let hot = room::hot(child);
        let focus = unsafe { GetFocus() } == child;
        let p = if HIGH.get() {
            system_palette(hot, true, unsafe { IsWindowEnabled(child) } == 0, false)
        } else {
            colors()
        };
        let px = |n| c.px(n);
        c.fill(0, 0, c.w, c.h, p.bg);
        if hot || focus {
            c.step([px(2), px(2), c.w - px(4), c.h - px(4)], p.lift, p.muted);
        }
        let index = unsafe { SendMessageW(child, 0x147, 0, 0) };
        let label = item_text(child, index as u32, 0x149, 0x148);
        let name = label
            .rsplit_once(" · ")
            .map_or(label.as_str(), |(name, _)| name);
        let skin = unsafe { SendMessageW(child, 0x150, index as usize, 0) };
        let dx = if skin > 0 {
            scene::portrait(c, skin as usize - 1, px(18), c.h / 2);
            px(36)
        } else {
            px(4)
        };
        let ink = if HIGH.get() {
            p.text
        } else {
            coat(skin.wrapping_sub(1) as usize)
        };
        let available = c.w - dx - px(22);
        let size = (MIN_FONT..=14)
            .rev()
            .find(|&size| c.measure(name, size, 700) <= available)
            .unwrap_or(MIN_FONT);
        let (width, arrow) = name_layout(c, dx, c.measure(name, size, 700));
        c.text([dx, 0, width, c.h], name, size, 700, ink, false);
        c.glyph(&[387, 198, 108, 56, 16], 9, arrow, c.h / 2, p.text);
        if keyboard_focus(child) {
            c.focus(c.full());
        }
    }

    fn name_layout(c: &Canvas, left: i32, measured: i32) -> (i32, i32) {
        let width = measured.min((c.w - left - c.px(22)).max(0));
        (width, left + width + c.px(11))
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        #[test]
        fn arrow_follows_short_names_and_reserves_room_for_ellipsis() {
            for dpi in [96, 144, 192] {
                let c = Canvas {
                    dc: 0,
                    dpi,
                    w: 158 * dpi / 96,
                    h: 32 * dpi / 96,
                };
                for name in [25, 320] {
                    let left = c.px(36);
                    let (width, arrow) = name_layout(&c, left, c.px(name));
                    assert_eq!(arrow - left - width, c.px(11));
                    assert!(arrow + c.px(5) <= c.w);
                    if name == 25 {
                        assert_eq!(width, c.px(name));
                    } else {
                        assert!(width < c.px(name));
                    }
                }
            }
        }
    }
}
#[path = "scroll.rs"]
mod scroll;

pub(super) fn forced_colors() -> Option<[u32; 4]> {
    HIGH.get().then(|| {
        [WINDOW, WINDOW_TEXT, HIGHLIGHT, GRAY_TEXT]
            .map(|role| unsafe { GetSysColor(role).swap_bytes() >> 8 })
    })
}

pub(super) fn system_colors(w: Handle) {
    HIGH.set(contrast());
    if HIGH.get() {
        unsafe {
            for attr in [34, 35, 36] {
                DwmSetWindowAttribute(w, attr, &u32::MAX, 4);
            }
            DwmSetWindowAttribute(w, 20, &0, 4);
            for id in [
                SEARCH,
                DETAIL,
                LIST,
                chat::ROSTER,
                chat::HISTORY,
                chat::DRAFT,
            ] {
                SetWindowTheme(GetDlgItem(w, id), std::ptr::null(), std::ptr::null());
            }
        }
    } else {
        chrome(w, DAYLIGHT.get());
    }
    transcript::retint(w);
    pad(w);
    unsafe {
        RedrawWindow(w, std::ptr::null(), 0, 0x85);
    }
}

pub(super) fn lighting(w: Handle, day: bool, kit: usize) {
    let same_kit = KIT.replace(kit) == kit;
    if (DAYLIGHT.replace(day) == day && same_kit) || contrast() {
        return;
    }
    chrome(w, day);
    transcript::retint(w);
    pad(w);
    unsafe {
        InvalidateRect(w, std::ptr::null(), 1);
    }
    for id in REFRESH..=LAST_CONTROL {
        let child = unsafe { GetDlgItem(w, id) };
        if child != 0 {
            unsafe {
                InvalidateRect(child, std::ptr::null(), 1);
            }
        }
    }
}
pub(super) fn sky(w: Handle, top: Color) {
    let day = DAYLIGHT.get();
    let old = if day {
        DAY_SKY.replace(top)
    } else {
        NIGHT_SKY.replace(top)
    };
    if old != top && !HIGH.get() {
        if !day {
            transcript::retint(w);
        }
        unsafe {
            RedrawWindow(w, std::ptr::null(), 0, 0x85);
        }
    }
    caption(w, top);
}

fn caption(w: Handle, top: Color) {
    if HIGH.get() {
        return;
    }
    unsafe {
        if DwmSetWindowAttribute(w, 35, &top, 4) >= 0 {
            DwmSetWindowAttribute(w, 34, &top, 4);
            let ink = if DAYLIGHT.get() {
                DAY.text
            } else {
                NIGHT.muted
            };
            DwmSetWindowAttribute(w, 36, &ink, 4);
            DwmSetWindowAttribute(w, 20, &u32::from(!DAYLIGHT.get()), 4);
        }
    }
}
fn chrome(w: Handle, day: bool) {
    caption(w, if day { DAY_SKY.get() } else { NIGHT_SKY.get() });
    unsafe {
        let style = wide(if day { "Explorer" } else { "DarkMode_Explorer" });
        for id in [
            SEARCH,
            DETAIL,
            LIST,
            chat::ROSTER,
            chat::HISTORY,
            chat::DRAFT,
        ] {
            SetWindowTheme(GetDlgItem(w, id), style.as_ptr(), std::ptr::null());
        }
    }
}
pub(super) fn fonts(w: Handle) {
    let dpi = unsafe { GetDpiForWindow(w) }.max(96) as i32;
    unsafe {
        for id in REFRESH..=chat::ALLOW {
            let (height, weight) = match id {
                STATUS => (MIN_FONT, MONO),
                chat::NOTE => (12, MONO),
                chat::HISTORY => (17, BOOK),
                chat::DRAFT => (15, BOOK),
                chat::TRANSCRIPT => (14, 600),
                DETAIL => (15, BOOK),
                SEARCH => (12, MONO),
                _ => (14, 500),
            };
            SendMessageW(
                GetDlgItem(w, id),
                0x30,
                font(height * dpi / 96, weight) as usize,
                1,
            );
        }
        let roster = GetDlgItem(w, chat::ROSTER);
        for (idx, h) in [(0, 36), (usize::MAX, 27)] {
            SendMessageW(
                GetDlgItem(w, chat::ROSTER),
                0x153,
                idx,
                (h * dpi / 96) as isize,
            );
        }
        let mut r = Rect::default();
        if GetWindowRect(roster, &mut r) != 0 {
            let current = SendMessageW(roster, 0x154, usize::MAX, 0) as i32;
            let target = current + 32 * dpi / 96 - (r.bottom - r.top);
            if target > 0 && target != current {
                SendMessageW(roster, 0x153, usize::MAX, target as isize);
            }
        }
    }
    roster_width(w);
    room::zoom_text(w);
}
pub(super) fn pad(w: Handle) {
    let dpi = unsafe { GetDpiForWindow(w) }.max(96) as i32;
    for (id, left, top) in [
        (DETAIL, 4, 5),
        (chat::HISTORY, 4, 3),
        (chat::DRAFT, 22, 5),
        (SEARCH, 9, 6),
    ] {
        if !town::shown(w, id) {
            continue;
        }
        let child = unsafe { GetDlgItem(w, id) };
        if id == chat::DRAFT {
            chat::scroll_bar(w, id);
        }
        let mut r = Rect::default();
        unsafe {
            GetClientRect(child, &mut r);
        }
        let inset = if id == DETAIL {
            ((r.right - 525 * dpi / 96) / 2).max(0)
        } else {
            0
        };
        r.left = left * dpi / 96 + inset;
        r.top = top * dpi / 96;
        r.right -= 6 * dpi / 96 + inset;
        r.bottom -= 3 * dpi / 96;
        if r.right > r.left && r.bottom > r.top {
            unsafe {
                SendMessageW(child, 0xb3, 0, &r as *const Rect as isize);
            }
        }
        if id != chat::DRAFT {
            chat::scroll_bar(w, id);
        }
    }
}

pub(super) struct Canvas {
    pub dc: Handle,
    pub dpi: i32,
    pub w: i32,
    pub h: i32,
}
impl Canvas {
    pub(super) fn clipped(&self, [x, y, w, h]: [i32; 4], draw: impl FnOnce()) {
        unsafe {
            let saved = SaveDC(self.dc);
            if saved == 0 {
                return;
            }
            if IntersectClipRect(self.dc, x, y, x + w, y + h) > 1 {
                draw();
            }
            RestoreDC(self.dc, saved);
        }
    }
    pub fn px(&self, n: i32) -> i32 {
        (n * self.dpi + 48) / 96
    }
    pub fn fill(&self, x: i32, y: i32, w: i32, h: i32, c: Color) {
        let r = Rect {
            left: x,
            top: y,
            right: x + w,
            bottom: y + h,
        };
        unsafe {
            SetDCBrushColor(self.dc, c);
            FillRect(self.dc, &r, GetStockObject(18));
        }
    }
    fn step(&self, area: [i32; 4], bg: Color, edge: Color) {
        let [x, y, w, h] = area;
        let u = self.px(1);
        for (offset, tint) in [(0, edge), (u, bg)] {
            let l = x + offset;
            let t = y + offset;
            let w = w - 2 * offset;
            let h = h - 2 * offset;
            self.fill(l + 3 * u, t, w - 6 * u, h, tint);
            self.fill(l + u, t + u, w - 2 * u, h - 2 * u, tint);
            self.fill(l, t + 3 * u, w, h - 6 * u, tint);
        }
    }
    pub fn focus(&self, area: [i32; 4]) {
        if HIGH.get() {
            let [x, y, w, h] = area;
            let u = self.px(1);
            self.corners([x + u, y + u, w - 2 * u, h - 2 * u], colors().bg);
        }
        self.corners(area, colors().white);
    }
    fn corners(&self, area: [i32; 4], ink: Color) {
        let [x, y, w, h] = area;
        let u = self.px(1);
        let d = self.px(7);
        for (a, b) in [(x, x), (x + w - u, x + w - d)] {
            for (t, l) in [(y, y), (y + h - u, y + h - d)] {
                self.fill(a, l, u, d, ink);
                self.fill(b, t, d, u, ink);
            }
        }
    }
    pub(super) fn glyph(&self, rows: &[u16], width: i32, cx: i32, cy: i32, ink: Color) {
        let u = self.px(1);
        let left = cx - width * u / 2;
        let top = cy - rows.len() as i32 * u / 2;
        for (row, bits) in rows.iter().enumerate() {
            for col in 0..width {
                if bits & (1 << (width - 1 - col)) != 0 {
                    self.fill(left + col * u, top + row as i32 * u, u, u, ink);
                }
            }
        }
    }
    fn measure(&self, text: &str, size: i32, weight: i32) -> i32 {
        let mut bounds = Rect::default();
        unsafe {
            SelectObject(self.dc, font(self.px(size), weight));
            DrawTextW(self.dc, wide(text).as_ptr(), -1, &mut bounds, 0xC20);
        }
        bounds.right
    }
    fn fit_mono(&self, text: &str, width: i32, max: i32) -> (i32, i32) {
        for size in (MIN_FONT..=max).rev() {
            let measured = self.measure(text, size, MONO);
            if measured <= width {
                return (size, measured);
            }
        }
        (MIN_FONT, width)
    }
    pub fn text(&self, area: [i32; 4], text: &str, size: i32, weight: i32, c: Color, center: bool) {
        self.draw_text(
            area,
            text,
            font(self.px(size.max(MIN_FONT)), weight),
            c,
            center,
        );
    }
    fn draw_text(&self, area: [i32; 4], text: &str, face: Handle, c: Color, center: bool) {
        let [x, y, w, h] = area;
        if w <= 0 || h <= 0 {
            return;
        }
        let mut rect = Rect {
            left: x,
            top: y,
            right: x + w,
            bottom: y + h,
        };
        unsafe {
            SelectObject(self.dc, face);
            SetBkMode(self.dc, 1);
            SetTextColor(self.dc, c);
            let mut units = wide(text);
            let extent = |s: &[u16], limit: i32| {
                let mut size = [0; 2];
                let mut fit = 0;
                let ok = GetTextExtentExPointW(
                    self.dc,
                    s.as_ptr(),
                    s.len() as i32,
                    limit,
                    &mut fit,
                    std::ptr::null_mut(),
                    &mut size,
                );
                if ok == 0 {
                    (s.len(), 0)
                } else {
                    (fit.max(0) as usize, size[0])
                }
            };
            fit_text(&mut units, w, extent);
            DrawTextW(
                self.dc,
                units.as_ptr(),
                -1,
                &mut rect,
                0x824 | u32::from(center),
            );
        }
    }
    pub fn full(&self) -> [i32; 4] {
        [0, 0, self.w, self.h]
    }
}

fn fit_text(units: &mut Vec<u16>, width: i32, measure: impl Fn(&[u16], i32) -> (usize, i32)) {
    const ELLIPSIS: u16 = '…' as u16;
    let text = &units[..units.len() - 1];
    if measure(text, width).0 >= text.len() {
        return;
    }
    let (_, dot) = measure(&[ELLIPSIS], width);
    let mut end = measure(text, (width - dot).max(0)).0.min(text.len());
    if text.get(end) != Some(&0x20)
        && let Some(boundary) = text[..end].iter().rposition(|&u| u == 0x20)
        && boundary > 0
    {
        end = boundary;
    }
    while end > 0 && matches!(units[end - 1], 0xd800..=0xdbff | 0x20 | 0x200d | ELLIPSIS) {
        end -= 1;
    }
    units.truncate(end);
    units.extend([ELLIPSIS, 0]);
}

fn control_text(w: Handle) -> String {
    let mut words = [0u16; 512];
    let n = unsafe { GetWindowTextW(w, words.as_mut_ptr(), 512) };
    let value = String::from_utf16_lossy(&words[..n.max(0) as usize]);
    if matches!(
        unsafe { GetDlgCtrlID(w) },
        FILENAME | BYLINE | chat::REVIEW | town::FIRST..=town::LAST
    ) {
        value
    } else {
        value.replace('&', "")
    }
}
fn header_tone(top: Color, ground: Color, y: i32, height: i32) -> Color {
    let t = (100 * y / (height - 1).max(1)).clamp(0, 100);
    mix(top, ground, (t * t * (300 - 2 * t) / 10000) as u32)
}

fn daylight_margin(w: Handle, dc: Handle) -> Option<isize> {
    let mut client = Rect::default();
    let mut sky = Rect::default();
    unsafe {
        if GetClientRect(w, &mut client) == 0 || GetWindowRect(GetDlgItem(w, SKY), &mut sky) == 0 {
            return None;
        }
    }
    let dpi = unsafe { GetDpiForWindow(w) }.max(96) as i32;
    let c = Canvas {
        dc,
        dpi,
        w: client.right,
        h: client.bottom,
    };
    if c.w * 96 / dpi < 760 {
        return None;
    }
    let saved = unsafe { SaveDC(dc) };
    c.fill(0, 0, c.w, c.h, DAY.bg);
    let left = (sky.right - sky.left).clamp(0, c.w);
    let height = c.px((c.h * 96 / dpi / 19).clamp(12, 52) - 4);
    let corner = c.px(10).min(c.w - left);
    for y in 0..height {
        let color = header_tone(DAY_SKY.get(), DAY.bg, y, height);
        c.fill(left + corner, y, c.w - left - corner, 1, color);
        for dx in 0..corner {
            c.fill(left + dx, y, 1, 1, header_tone(DAY.bg, color, dx, corner));
        }
    }
    unsafe {
        RestoreDC(dc, saved);
    }
    Some(1)
}

pub(super) fn message(w: Handle, kind: u32, a: usize, b: isize) -> Option<isize> {
    match kind {
        0x14 if a != 0 && DAYLIGHT.get() && !HIGH.get() => daylight_margin(w, a as Handle),
        0x2b if b != 0 => {
            let item = unsafe { &*(b as *const Item) };
            if !(2..=5).contains(&item.kind) {
                return None;
            }
            let dc = item.dc;
            let saved = unsafe { SaveDC(dc) };
            let canvas = Canvas {
                dc,
                dpi: unsafe { GetDpiForWindow(w) }.max(96) as i32,
                w: item.rect.right - item.rect.left,
                h: item.rect.bottom - item.rect.top,
            };
            if canvas.w > 0 && canvas.h > 0 {
                if item.id as i32 == LIST {
                    list_item(&canvas, item);
                } else if item.kind == 3 {
                    contact(&canvas, item);
                } else if item.id as i32 == SKY {
                    backdrop(&canvas);
                    if keyboard_focus(item.child) {
                        canvas.focus(canvas.full());
                    }
                } else {
                    control(w, &canvas, item);
                }
            }
            unsafe {
                RestoreDC(dc, saved);
            }
            Some(1)
        }
        0x132..=0x138 if !HIGH.get() => {
            let dc = a as Handle;
            let id = unsafe { GetDlgCtrlID(b) };
            let bg = if matches!(id, chat::DRAFT | chat::ROSTER)
                || kind == 0x134 && !matches!(id, LIST | SEARCH)
            {
                colors().lift
            } else {
                colors().bg
            };
            let fg = if matches!(id, STATUS | chat::NOTE) {
                mix(colors().muted, colors().text, 36)
            } else if matches!(id, chat::TRANSCRIPT | SEARCH | chat::DRAFT | DETAIL) {
                colors().white
            } else {
                colors().text
            };
            unsafe {
                SetBkColor(dc, bg);
                SetTextColor(dc, fg);
                SetDCBrushColor(dc, bg);
                Some(GetStockObject(18))
            }
        }
        _ => None,
    }
}

struct BackBuffer {
    dc: Handle,
    bitmap: Handle,
    previous: Handle,
    size: (i32, i32),
}

impl BackBuffer {
    fn new(target: &Canvas) -> Option<Self> {
        let info = [
            40,
            target.w as u32,
            (-target.h) as u32,
            0x00200001,
            0,
            0,
            0,
            0,
            0,
            0,
        ];
        let mut bits = std::ptr::null_mut();
        unsafe {
            let dc = CreateCompatibleDC(target.dc);
            if dc == 0 {
                return None;
            }
            let bitmap = CreateDIBSection(target.dc, info.as_ptr(), 0, &mut bits, 0, 0);
            let previous = if bitmap == 0 {
                0
            } else {
                SelectObject(dc, bitmap)
            };
            let buffer = Self {
                dc,
                bitmap,
                previous,
                size: (target.w, target.h),
            };
            (previous != 0).then_some(buffer)
        }
    }
}

impl Drop for BackBuffer {
    fn drop(&mut self) {
        unsafe {
            if self.previous != 0 {
                SelectObject(self.dc, self.previous);
            }
            DeleteDC(self.dc);
            if self.bitmap != 0 {
                DeleteObject(self.bitmap);
            }
        }
    }
}

fn backdrop(target: &Canvas) {
    thread_local! {
        static BUFFER: RefCell<Option<BackBuffer>> = const { RefCell::new(None) };
    }
    BUFFER.with_borrow_mut(|slot| {
        if slot.as_ref().is_none_or(|b| b.size != (target.w, target.h)) {
            *slot = BackBuffer::new(target);
        }
        let Some(buffer) = slot else {
            return scene::draw(target);
        };
        let dc = buffer.dc;
        unsafe {
            let saved = SaveDC(dc);
            scene::draw(&Canvas { dc, ..*target });
            RestoreDC(dc, saved);
            BitBlt(target.dc, 0, 0, target.w, target.h, dc, 0, 0, 0x00cc0020);
        }
    });
}

const HIGHLIGHTED_NAME_USES_TEXT_INK: bool = true;

fn contact(c: &Canvas, it: &Item) {
    let (x, y) = (it.rect.left, it.rect.top);
    let active = it.state & 1 != 0;
    let p = if HIGH.get() {
        system_palette(active, false, it.state & 4 != 0, false)
    } else {
        colors()
    };
    c.fill(
        x,
        y,
        c.w,
        c.h,
        if active && !HIGH.get() {
            p.border
        } else {
            p.lift
        },
    );
    if it.index == u32::MAX {
        return;
    }
    let label = item_text(it.child, it.index, 0x149, 0x148);
    let mut dx = c.px(10);
    if it.data > 0 {
        scene::portrait(c, it.data - 1, x + c.px(19), y + c.h / 2);
        dx = c.px(39);
    }
    let ink = if HIGH.get() || active && HIGHLIGHTED_NAME_USES_TEXT_INK {
        p.text
    } else {
        coat(it.data.wrapping_sub(1))
    };
    c.text(
        [x + dx, y, c.w - dx - c.px(5), c.h],
        &label,
        13,
        600,
        ink,
        false,
    );
}
fn item_text(child: Handle, index: u32, len: u32, get: u32) -> String {
    let n = unsafe { SendMessageW(child, len, index as usize, 0) };
    if n <= 0 {
        return String::new();
    }
    let mut data = vec![0u16; n as usize + 1];
    let copied = unsafe { SendMessageW(child, get, index as usize, data.as_mut_ptr() as isize) };
    String::from_utf16_lossy(&data[..(copied.max(0) as usize).min(n as usize)])
}

thread_local! {
    static FEED_ROWS: RefCell<Vec<[String; 3]>> = const { RefCell::new(Vec::new()) };
    static QUESTION: RefCell<(String, String)> = RefCell::default();
}

pub(super) fn bind_rows(feed: &Feed) {
    FEED_ROWS.replace(
        feed.shown
            .iter()
            .map(|&i| {
                let entry = &feed.entries[i];
                [
                    feed.name(entry).to_owned(),
                    entry.state.clone(),
                    entry.title.clone(),
                ]
            })
            .collect(),
    );
}

pub(super) fn request_text(name: &str, question: &str) -> String {
    QUESTION.replace((name.to_owned(), question.to_owned()));
    format!("{name}   ·   {question}")
}

fn row_parts(index: usize, sample: bool) -> [String; 3] {
    let mut parts = FEED_ROWS.with_borrow(|rows| rows.get(index).cloned().unwrap_or_default());
    if sample && let Some((title, _, _)) = result::revision(&parts[2]) {
        parts[2].truncate(title.len());
    }
    parts
}

fn named_line(available: i32, measured: i32, minimum: i32, gap: i32) -> (i32, i32) {
    let space = available.max(0);
    let name = measured.min(space);
    (name, (name.max(minimum) + gap).min(space))
}

fn list_item(c: &Canvas, it: &Item) {
    let y = it.rect.top;
    let px = |v| c.px(v);
    let selected = it.state & 1 != 0;
    let p = if HIGH.get() {
        system_palette(selected, false, false, false)
    } else {
        colors()
    };
    let focused = keyboard_focus(it.child);
    let active = selected || room::hot_row(it.index);
    let bg = if active && !HIGH.get() { p.lift } else { p.bg };
    c.fill(0, y, c.w, c.h, bg);
    if it.index == u32::MAX {
        return;
    }
    let [ref name, ref state, ref title] = row_parts(it.index as usize, room::sample());
    let ink = if HIGH.get() {
        p.text
    } else {
        it.data.checked_sub(1).map_or(p.text, coat)
    };
    let muted = mix(p.muted, p.text, 51);
    if c.h < px(48) {
        let cy = y + c.h / 2;
        status(c, p, state, px(14), cy);
        let (width, title_x) = named_line(c.w - px(30), c.measure(name, 14, 700), px(88), px(4));
        c.text([px(30), y, width, c.h], name, 14, 700, ink, false);
        let start = px(30) + title_x;
        c.text([start, y, c.w - start, c.h], title, 12, MONO, muted, false);
    } else {
        status(c, p, state, px(10), y + px(16));
        c.text([px(22), y, c.w - px(22), px(32)], name, 14, 700, ink, false);
        c.text(
            [px(4), y + px(27), c.w - px(4), px(20)],
            title,
            c.fit_mono(title, c.w - px(4), 12).0,
            MONO,
            muted,
            false,
        );
    }
    if active && !selected && HIGH.get() {
        c.fill(0, y, px(2), c.h, p.text);
    }
    if selected && focused {
        c.focus([0, y, c.w, c.h]);
    }
}

fn status(c: &Canvas, p: Palette, state: &str, x: i32, y: i32) {
    let ink = match state {
        "needs you" | "needs-you" => p.amber,
        "stuck" | "stopped" => p.rose,
        "working" => p.blue,
        _ => p.text,
    };
    c.glyph(&status_mark(state), 12, x, y, ink);
}

fn status_mark(state: &str) -> [u16; 12] {
    match state {
        "delivered" => [
            0b000011110000,
            0b001100001100,
            0b010000000010,
            0b010000001010,
            0b100000010001,
            0b100000100001,
            0b100101000001,
            0b100010000001,
            0b010000000010,
            0b010000000010,
            0b001100001100,
            0b000011110000,
        ],
        "replied" => [
            0b001111111100,
            0b010000000010,
            0b100000000001,
            0b100000000001,
            0b100000000001,
            0b100000000001,
            0b100000000001,
            0b010000000010,
            0b001001111100,
            0b001010000000,
            0b001100000000,
            0b001000000000,
        ],
        "earned" => [
            0b000001000000,
            0b000001000000,
            0b000010100000,
            0b000010010000,
            0b111100001111,
            0b010000000010,
            0b001000000100,
            0b000100001000,
            0b001000000100,
            0b001001100100,
            0b010110011010,
            0b011000000110,
        ],
        "needs you" | "needs-you" => [
            0b011111111110,
            0b100000000001,
            0b100001000001,
            0b100001000001,
            0b100001000001,
            0b100001000001,
            0b100001000001,
            0b100000000001,
            0b100001000001,
            0b100000000001,
            0b100000000001,
            0b011111111110,
        ],
        "stuck" | "stopped" => [
            0b000000000000,
            0b011111111110,
            0b010000000010,
            0b010000000010,
            0b010000000010,
            0b010000000010,
            0b010000000010,
            0b010000000010,
            0b010000000010,
            0b010000000010,
            0b011111111110,
            0b000000000000,
        ],
        "asleep" | "at home" => [
            0b000011110000,
            0b001100100000,
            0b010001000000,
            0b010001000000,
            0b100001000000,
            0b100000100000,
            0b100000010000,
            0b100000001111,
            0b010000000010,
            0b010000000010,
            0b001100001100,
            0b000011110000,
        ],
        _ => [
            0b000000000000,
            0b000000000000,
            0b000000000000,
            0b000011100000,
            0b000010100000,
            0b000011100000,
            0b111000001110,
            0b101000001010,
            0b111000001110,
            0b000000000000,
            0b000000000000,
            0b000000000000,
        ],
    }
}

thread_local! {static KEYBOARD:std::cell::Cell<bool>=const{std::cell::Cell::new(false)};}
pub(super) fn input(keyboard: bool) {
    if KEYBOARD.replace(keyboard) != keyboard {
        let focus = unsafe { GetFocus() };
        if focus != 0 {
            unsafe {
                InvalidateRect(focus, std::ptr::null(), 0);
            }
        }
    }
}
fn keyboard_focus(child: Handle) -> bool {
    (KEYBOARD.get() || HIGH.get()) && (unsafe { GetFocus() }) == child
}

const CHEVRON_LEFT: &[u16] = &[3, 6, 12, 24, 12, 6, 3];
const CHEVRON_RIGHT: &[u16] = &[24, 12, 6, 3, 6, 12, 24];

#[link(name = "user32")]
unsafe extern "system" {
    fn GetDC(w: Handle) -> Handle;
    fn ReleaseDC(w: Handle, dc: Handle) -> i32;
}

fn with_canvas<T>(w: Handle, dpi: i32, measure: impl FnOnce(&Canvas) -> T) -> Option<T> {
    unsafe {
        let dc = GetDC(w);
        if dc == 0 {
            return None;
        }
        let saved = SaveDC(dc);
        let c = Canvas {
            dc,
            dpi,
            w: 0,
            h: 0,
        };
        let value = measure(&c);
        RestoreDC(dc, saved);
        ReleaseDC(w, dc);
        Some(value)
    }
}

pub(super) fn roster_width(w: Handle) {
    let dpi = unsafe { GetDpiForWindow(w) }.max(96) as i32;
    let roster = unsafe { GetDlgItem(w, chat::ROSTER) };
    let count = unsafe { SendMessageW(roster, 0x146, 0, 0) }.max(0);
    let Some(width) = with_canvas(w, dpi, |c| {
        let bar = unsafe { GetSystemMetricsForDpi(2, display_dpi(w)) };
        let longest = (0..count)
            .map(|index| {
                let label = item_text(roster, index as u32, 0x149, 0x148);
                c.measure(&label, 13, 600)
            })
            .max()
            .unwrap_or(0);
        (longest + c.px(48) + bar).clamp(c.px(230), c.px(400))
    }) else {
        return;
    };
    unsafe {
        SendMessageW(roster, 0x160, width as usize, 0);
    }
}

pub(super) fn feed_measure(w: Handle, dpi: i32, sample: bool) -> room::FeedMeasure {
    with_canvas(w, dpi, |c| {
        let child = unsafe { GetDlgItem(w, LIST) };
        let count = unsafe { SendMessageW(child, 0x18b, 0, 0) }.max(0) as i32;
        let mut width = 0;
        for index in 0..count {
            let [ref name, _, ref title] = row_parts(index as usize, sample);
            width = width
                .max(c.measure(name, 14, 700) + c.px(26))
                .max(c.measure(title, 12, MONO) + c.px(8));
            if width >= c.px(room::MAX_RAIL) {
                break;
            }
        }
        let bar = unsafe { GetSystemMetricsForDpi(2, display_dpi(w)) };
        room::FeedMeasure {
            width: (width * 96 + dpi - 1) / dpi,
            count,
            bar: (bar * 96 + dpi - 1) / dpi,
        }
    })
    .unwrap_or_default()
}

pub(super) fn measurements(w: Handle, dpi: i32, state: room::State) -> room::Measurements {
    with_canvas(w, dpi, |c| {
        let logical = |pixels: i32| (pixels * 96 + dpi - 1) / dpi;
        let mut result = room::Measurements::default();
        if state.tools {
            for (i, &id) in camera::CONTROLS.iter().enumerate() {
                let label = control_text(unsafe { GetDlgItem(w, id) });
                for (row, size) in result.strip.iter_mut().zip([12, MIN_FONT]) {
                    let pixels = if matches!(id, camera::LEFT | camera::RIGHT) {
                        5 * c.px(1)
                    } else {
                        c.measure(&label, size, MONO)
                    };
                    row[i] = logical(pixels);
                }
            }
        }
        if state.ask || state.waiting {
            result.request_width = chat::REQUEST_BUTTONS
                .iter()
                .map(|(_, label)| logical(c.measure(label, MIN_FONT, MONO) + c.px(12)))
                .max()
                .unwrap_or_default();
        }
        if state.reading {
            result.counters = [REVISION, FILE_INDEX].map(|id| {
                let label = control_text(unsafe { GetDlgItem(w, id) });
                logical(c.measure(&label, MIN_FONT, MONO)) + 6
            });
            let label = control_text(unsafe { GetDlgItem(w, BYLINE) });
            let inset = if scene::resident_id(BYLINE).is_some() {
                36
            } else {
                3
            };
            result.byline = inset + logical(c.measure(&label, 14, 700)) + 6;
        }
        if state.result {
            let label = control_text(unsafe { GetDlgItem(w, chat::CHAT_RESULT) });
            result.open = (logical(c.measure(&label, 12, MONO)) + 8).max(8);
        }
        result
    })
    .unwrap_or_default()
}

fn strip_label(c: &Canvas, p: Palette, id: i32, label: &str, ink: Color) {
    let cy = c.h / 2;
    let left = matches!(id, camera::LEFT | town::BEFORE);
    let mark = if left { CHEVRON_LEFT } else { CHEVRON_RIGHT };
    if matches!(id, town::BEFORE | town::AFTER) {
        c.glyph(mark, 5, c.w / 2, cy, ink);
        return;
    }
    let style = room::STRIP.get();
    let chip = c.px(style.chip);
    let gap = c.px(style.gap);
    let turn = matches!(id, camera::LEFT | camera::RIGHT);
    let width = if turn {
        5 * c.px(1)
    } else {
        c.measure(label, style.size, MONO)
    };
    let start = (c.w - width - gap - chip) / 2;
    let area = [start + width + gap, (c.h - chip) / 2, chip, chip];
    c.step(area, p.bg, p.muted);
    if turn {
        c.glyph(mark, 5, start + width / 2, cy, ink);
        let arrow = if left {
            [8, 16, 32, 127, 32, 16, 8]
        } else {
            [8, 4, 2, 127, 2, 4, 8]
        };
        c.glyph(&arrow, 7, area[0] + chip / 2, cy, ink);
        return;
    }
    let key = match id {
        camera::VIEW => "v",
        camera::STYLE => "t",
        camera::LIGHT => "l",
        camera::MAP => "m",
        _ => return,
    };
    c.text([start, 0, width, c.h], label, style.size, MONO, ink, true);
    c.text(area, key, MIN_FONT, MONO, ink, true);
}

fn request_space(available: i32, name: i32, question: i32, minimum: i32, gap: i32) -> (i32, i32) {
    let width = name
        .min((available - gap - question).max(minimum))
        .min(available.max(0));
    (width, width + gap)
}

fn question_lines(line: &str, cells: usize) -> [&str; 2] {
    let Some((end, _)) = line.char_indices().nth(cells) else {
        return [line, ""];
    };
    let split = line[..end]
        .rfind(' ')
        .filter(|&n| {
            !line[end..].starts_with(' ')
                && n > 0
                && (file_question(line).is_none()
                    || line[n..].trim_start().chars().count() <= cells)
        })
        .unwrap_or(end);
    [&line[..split], line[split..].trim_start()]
}

fn file_question(line: &str) -> Option<(&str, &str)> {
    ["asks to read ", "asks to edit ", "asks to write "]
        .into_iter()
        .find_map(|prefix| line.strip_prefix(prefix).map(|path| (prefix, path)))
}

fn request_label(line: &str, limit: usize) -> String {
    if let Some((prefix, path)) = file_question(line) {
        let keep = limit.saturating_sub(prefix.len() + 1);
        let skip = path.chars().count().saturating_sub(keep);
        if skip > 1 {
            return format!("{prefix}…{}", path.chars().skip(skip).collect::<String>());
        }
    }
    line.to_owned()
}

fn control(w: Handle, c: &Canvas, it: &Item) {
    let id = it.id as i32;
    let px = |v| c.px(v);
    let hot = room::hot(it.child);
    let pressed = it.state & 1 != 0;
    let disabled = it.state & 4 != 0;
    let focused = keyboard_focus(it.child);
    let p = if HIGH.get() && enter_click(id) {
        system_palette(
            hot || pressed || scene::selected(id),
            true,
            disabled,
            matches!(id, chat::CHAT_RESULT | LATEST) || id == READ && !town::shown(w, BACK),
        )
    } else {
        colors()
    };
    let name = control_text(it.child);
    c.fill(0, 0, c.w, c.h, p.bg);
    let inset = px(3);
    let face = [inset, inset, c.w - 2 * inset, c.h - 2 * inset];
    match id {
        town::HEADLINE => scene::headline(c),
        town::FIRST..=town::LAST => {
            if !HIGH.get() {
                scene::sky_under_control(w, it.child, c);
            }
            if pressed || hot {
                c.focus(c.full());
            }
            let old = OVER_ART.replace(true);
            scene::chip(c, (id - town::FIRST) as usize);
            OVER_ART.set(old);
        }
        camera::FLAT..=camera::VIEW | town::BEFORE | town::AFTER => {
            if !HIGH.get() {
                scene::sky_under_control(w, it.child, c);
            }
            let active = scene::selected(id);
            let ink = if hot || focused {
                p.white
            } else if active {
                p.violet
            } else {
                p.text
            };
            if pressed || hot || active || HIGH.get() {
                c.step(
                    face,
                    if pressed && !HIGH.get() {
                        p.border
                    } else {
                        p.lift
                    },
                    if active { p.violet } else { p.muted },
                );
            }
            strip_label(c, p, id, &name, ink);
        }
        RULE => c.fill(0, 0, c.w, c.h, p.muted),
        BYLINE => {
            let skin = scene::resident_id(BYLINE);
            let mut x = px(3);
            if let Some(skin) = skin {
                scene::portrait(c, skin, px(18), c.h / 2);
                x = px(36);
            }
            c.text(
                [x, 0, c.w - x - px(6), c.h],
                &name,
                14,
                700,
                skin.map_or(p.text, coat),
                false,
            );
            c.fill(c.w - px(1), px(6), px(1), c.h - px(12), p.muted);
        }
        FILENAME | FILE_INDEX | REVISION => {
            let start = if id == FILENAME { px(5) } else { 0 };
            let size = match id {
                FILENAME if c.w < px(119) => 11,
                FILENAME => 13,
                _ => c.fit_mono(&name, c.w, 11).0,
            };
            c.text(
                [start, 0, c.w - start, c.h],
                &name,
                size,
                MONO,
                if id == REVISION {
                    mix(p.muted, p.text, 42)
                } else {
                    p.text
                },
                id != FILENAME,
            );
        }
        BACK | PREV_REV | NEXT_REV | PREV_FILE | READ if id != READ || town::shown(w, BACK) => {
            if hot && !disabled {
                c.step(face, p.lift, p.lift);
            }
            let ink = if disabled {
                p.muted
            } else if hot || focused {
                p.white
            } else {
                p.text
            };
            let (glyph, bits): (&[u16], _) = match id {
                BACK => (&[257, 130, 68, 40, 16, 40, 68, 130, 257], 9),
                PREV_FILE | PREV_REV => (CHEVRON_LEFT, 5),
                _ => (CHEVRON_RIGHT, 5),
            };
            c.glyph(glyph, bits, c.w / 2, c.h / 2, ink);
        }
        chat::REVIEW | chat::ASK_YES..=chat::ASK_NO if town::shown(w, chat::ASK_YES) => {
            if hot || pressed {
                c.fill(0, 0, c.w, c.h, p.lift);
            }
            if id == chat::REVIEW {
                c.fill(0, 0, c.w, px(1), p.muted);
                let (ref who, ref question) = QUESTION.with_borrow(Clone::clone);
                let (len, question_x) = request_space(
                    c.w - px(27),
                    c.measure(who, 14, 700),
                    c.measure(question, 12, MONO),
                    px(52),
                    px(10),
                );
                status(c, p, "needs you", px(10), c.h / 2);
                let roster = unsafe { GetDlgItem(w, chat::ROSTER) };
                let row = unsafe { SendMessageW(roster, 0x147, 0, 0) };
                let skin = unsafe { SendMessageW(roster, 0x150, row as usize, 0) };
                c.text(
                    [px(23), 0, len, c.h],
                    who,
                    14,
                    700,
                    if HIGH.get() {
                        p.text
                    } else {
                        scene::resident_id(chat::REVIEW)
                            .map_or_else(|| coat(skin.wrapping_sub(1) as usize), coat)
                    },
                    false,
                );
                let width = c.w - question_x - px(27);
                let cells = (width / c.measure("M", 12, MONO).max(1)).max(1) as usize;
                let question = request_label(question, cells * 2);
                let [first, second] = question_lines(&question, cells);
                let line = if second.is_empty() { c.h } else { c.h / 2 };
                for (i, text) in [first, second]
                    .into_iter()
                    .enumerate()
                    .filter(|(_, s)| !s.is_empty())
                {
                    c.text(
                        [px(23) + question_x, i as i32 * line, width, line],
                        text,
                        12,
                        MONO,
                        p.text,
                        false,
                    );
                }
            } else {
                let area = [px(4), 0, c.w - px(8), c.h];
                let ink = if disabled { p.muted } else { p.text };
                let size = c.fit_mono(&name, area[2], 12).0;
                c.text(area, &name, size, MONO, ink, true);
            }
        }
        chat::SEND => {
            let bg = if disabled {
                p.lift
            } else if HIGH.get() {
                p.bg
            } else if pressed {
                mix(p.gold, p.deep, 18)
            } else if hot {
                mix(p.gold, p.white, 45)
            } else {
                p.gold
            };
            let ink = if HIGH.get() {
                p.text
            } else if disabled {
                p.muted
            } else {
                p.deep
            };
            c.step(
                face,
                bg,
                if disabled || DAYLIGHT.get() || HIGH.get() {
                    p.muted
                } else {
                    bg
                },
            );
            c.glyph(
                &[24, 12, 6, 2047, 2047, 6, 12, 24],
                11,
                c.w / 2,
                c.h / 2,
                ink,
            );
        }
        _ => {
            let secondary = matches!(id, chat::DENY | chat::ALLOW | chat::REVIEW | READ);
            let ink = if disabled {
                p.muted
            } else if hot || focused {
                p.white
            } else if id == chat::CHAT_RESULT {
                p.violet
            } else {
                p.text
            };
            if secondary || pressed || hot {
                let bg = if HIGH.get() {
                    p.bg
                } else if pressed {
                    p.border
                } else if hot {
                    mix(p.lift, p.text, 10)
                } else {
                    p.lift
                };
                c.step(
                    face,
                    bg,
                    if secondary {
                        if disabled { p.muted } else { p.text }
                    } else {
                        bg
                    },
                );
            }
            let label = match id {
                WORKSPACE => "Workspace",
                chat::REVIEW => "Review request",
                REFRESH if c.w < px(110) && name.contains("revision") => "Next",
                _ => &name,
            };
            let trailing = matches!(id, WORKSPACE | REFRESH)
                || id == chat::CHAT_RESULT && town::shown(w, LIST);
            let leading = matches!(id, UPDATES | chat::FEED | chat::CHAT_RESULT | VISIT);
            if trailing || leading {
                let width = c.measure(label, 12, MONO).min(c.w - px(8));
                let left = if trailing { c.w - px(4) - width } else { px(4) };
                c.text([left, 0, width, c.h], label, 12, MONO, ink, false);
            } else {
                c.text(
                    face,
                    label,
                    12,
                    if secondary { 600 } else { MONO },
                    ink,
                    true,
                );
            }
        }
    }
    if focused {
        c.focus(c.full());
    }
}

#[cfg(test)]
mod request_tests {
    use super::*;

    #[test]
    fn fitted_labels_use_a_single_ellipsis_and_keep_utf16_pairs_intact() {
        let fit = |text: &str, cells| {
            let mut units = wide(text);
            fit_text(&mut units, cells, |s, limit| {
                (s.len().min(limit as usize), s.len() as i32)
            });
            String::from_utf16(&units[..units.len() - 1]).unwrap()
        };
        assert_eq!(fit("Wren of the Winter Garden", 9), "Wren of…");
        assert_eq!(fit("Moss Under the Old Oak", 4), "Mos…");
        assert_eq!(fit("Pip", 3), "Pip");
        assert_eq!(fit("asks to run bun test", 19), "asks to run bun…");
        assert_eq!(
            question_lines("asks to run bun test", 14),
            ["asks to run", "bun test"]
        );
        assert_eq!(question_lines("read 庭/a", 5), ["read", "庭/a"]);
        assert_eq!(fit("🌿a🌿bc", 5), "🌿a…");
        assert_eq!(fit("🌿a🌿bc", 6), "🌿a🌿…");
    }

    #[test]
    fn feed_keeps_the_name_and_requests_give_the_action_priority() {
        for name in [
            "Wren of the Winter Garden",
            "Moss Under the Old Oak",
            "Rosemary from the Greenhouse",
        ] {
            let measured = name.len() as i32 * 9;
            assert_eq!(request_space(338, measured, 400, 52, 10), (52, 62));
            assert_eq!(
                request_space(338, measured, 90, 52, 10).0,
                measured.min(238)
            );
            {
                let (available, minimum, gap) = (376 - 37, 88, 4);
                let (name_width, title) = named_line(available, measured, minimum, gap);
                assert_eq!(name_width, measured);
                assert_eq!(title, measured + gap);
                assert!(title < available);
                assert_eq!(named_line(100, measured, minimum, gap), (100, 100));
            }
        }
    }

    #[test]
    fn file_questions_keep_the_filename_and_commands_keep_the_start() {
        let path = super::request_label("asks to read a/long/path/to/庭/invite.md", 25);
        assert!(path.starts_with("asks to read …") && path.ends_with("invite.md"));
        assert!(path.chars().count() <= 25);
        assert_eq!(
            question_lines("asks to read invite.md", 17),
            ["asks to read", "invite.md"]
        );
        let long = request_label("asks to read a/long/path/to/庭/invite.md", 34);
        let [first, second] = question_lines(&long, 17);
        assert!(first.chars().count() <= 17 && second.chars().count() <= 17);
        assert!(second.ends_with("invite.md"));
        let command = "asks to run bun test && echo done";
        assert_eq!(super::request_label(command, 25), command);
    }
}

#[cfg(test)]
mod contrast_tests {
    use super::*;

    #[test]
    fn marks_remain_distinct_without_colour() {
        let states = [
            "needs-you",
            "working",
            "delivered",
            "replied",
            "earned",
            "stopped",
            "asleep",
        ];
        let marks = states.map(status_mark);
        assert_eq!(
            marks
                .into_iter()
                .collect::<std::collections::HashSet<_>>()
                .len(),
            states.len()
        );
        assert!(marks.iter().flatten().all(|row| *row < 1 << 12));
        assert_eq!(status_mark("needs you"), status_mark("needs-you"));
    }

    #[test]
    fn day_sky_reaches_the_caption_and_ends_before_the_first_line() {
        let (top, ground) = (0xfa_c1_a8, 0xf2_eb_e9);
        for height in [8, 22, 44, 96] {
            assert_eq!(header_tone(top, ground, 0, height), top);
            assert_eq!(header_tone(top, ground, height - 1, height), ground);
        }
    }

    #[test]
    fn system_text_stays_on_its_matching_surface() {
        assert_eq!(
            system_pair(false, false, false, false),
            (WINDOW, WINDOW_TEXT)
        );
        assert_eq!(
            system_pair(false, true, false, false),
            (BUTTON_FACE, BUTTON_TEXT)
        );
        assert_eq!(system_pair(false, true, false, true), (WINDOW, HOTLIGHT));
        assert_eq!(
            system_pair(true, true, true, false),
            (BUTTON_FACE, GRAY_TEXT)
        );
        for button in [true, false] {
            assert_eq!(
                system_pair(true, button, false, false),
                (HIGHLIGHT, HIGHLIGHT_TEXT)
            );
        }
    }
}
