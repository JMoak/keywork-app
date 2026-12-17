use super::*;
use std::cell::RefCell;
use std::collections::HashMap;

pub(super) const ART: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/habitat.bin"));
pub(super) type Color = u32;
pub(super) const PALETTE_BYTES: usize = 13 * 3;
pub(super) struct Palette {
    pub bg: Color,
    pub panel: Color,
    pub lift: Color,
    pub text: Color,
    pub muted: Color,
    pub border: Color,
    pub violet: Color,
    pub green: Color,
    pub rose: Color,
    pub amber: Color,
    pub gold: Color,
    pub deep: Color,
    pub white: Color,
}
const fn swatch(start: usize, index: usize) -> Color {
    let i = start + index * 3;
    u32::from_le_bytes([ART[i], ART[i + 1], ART[i + 2], 0])
}
const fn palette(start: usize) -> Palette {
    Palette {
        bg: swatch(start, 0),
        panel: swatch(start, 1),
        lift: swatch(start, 2),
        text: swatch(start, 3),
        muted: swatch(start, 4),
        border: swatch(start, 5),
        violet: swatch(start, 6),
        green: swatch(start, 7),
        rose: swatch(start, 8),
        amber: swatch(start, 9),
        gold: swatch(start, 10),
        deep: swatch(start, 11),
        white: swatch(start, 12),
    }
}
const NIGHT: Palette = palette(0);
const DAY: Palette = palette(PALETTE_BYTES);
thread_local! { static DAYLIGHT:std::cell::Cell<bool>=const{std::cell::Cell::new(false)}; }
pub(super) fn colors() -> &'static Palette {
    if DAYLIGHT.get() { &DAY } else { &NIGHT }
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
    fn GetStockObject(index: i32) -> Handle;
    fn SetDCBrushColor(dc: Handle, c: u32) -> u32;
    fn SetDCPenColor(dc: Handle, c: u32) -> u32;
    fn RoundRect(dc: Handle, x: i32, y: i32, r: i32, b: i32, w: i32, h: i32) -> i32;
    fn SetTextColor(dc: Handle, c: u32) -> u32;
    fn SetBkColor(dc: Handle, c: u32) -> u32;
    fn SetBkMode(dc: Handle, m: i32) -> i32;
    fn SelectObject(dc: Handle, object: Handle) -> Handle;
    fn DeleteObject(object: Handle) -> i32;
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
    fn GetDlgCtrlID(w: Handle) -> i32;
    fn SystemParametersInfoW(action: u32, size: u32, p: *mut std::ffi::c_void, flags: u32) -> i32;
    pub(super) fn IsIconic(w: Handle) -> i32;
    fn GetSysColor(index: i32) -> u32;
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
        ((((a >> shift) & 255) * (100 - amount) + ((b >> shift) & 255) * amount) / 100) << shift
    };
    channel(0) | channel(8) | channel(16)
}
fn color(c: Color) -> Color {
    if !HIGH.with(|h| *h) {
        return c;
    }
    unsafe {
        GetSysColor(
            if [colors().bg, colors().panel, colors().lift, colors().deep].contains(&c) {
                5
            } else if c == colors().gold {
                13
            } else {
                8
            },
        )
    }
}
struct Fonts(RefCell<HashMap<(i32, i32), Handle>>);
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
    static HIGH:bool=contrast();
    static FONTS:Fonts=Fonts(RefCell::new(HashMap::new()));
}
pub(super) const SERIF: i32 = 701;
const ICON: i32 = 401;
pub(super) const MONO: i32 = 402;
pub(super) const BOOK: i32 = 403;
fn font(px: i32, weight: i32) -> Handle {
    FONTS.with(|fonts| {
        *fonts.0.borrow_mut().entry((px, weight)).or_insert_with(|| {
            let (face, bold) = match weight {
                SERIF => ("Georgia", 700),
                BOOK => ("Georgia", 400),
                MONO => ("Consolas", 400),
                ICON => ("Segoe MDL2 Assets", 400),
                _ => ("Segoe UI", weight),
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
                    5,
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
}

pub(super) fn lighting(w: Handle, day: bool) {
    if DAYLIGHT.replace(day) == day || contrast() {
        return;
    }
    chrome(w, day);
    unsafe {
        InvalidateRect(w, std::ptr::null(), 1);
    }
    for id in 100..=chat::PROMPT {
        let child = unsafe { GetDlgItem(w, id) };
        if child != 0 {
            unsafe {
                InvalidateRect(child, std::ptr::null(), 1);
            }
        }
    }
}
fn chrome(w: Handle, day: bool) {
    unsafe {
        DwmSetWindowAttribute(w, 20, &u32::from(!day), 4);
        DwmSetWindowAttribute(w, 35, &colors().bg, 4);
        let style = wide(if day { "Explorer" } else { "DarkMode_Explorer" });
        for id in [SEARCH, DETAIL, LIST, 115, 117, 119] {
            SetWindowTheme(GetDlgItem(w, id), style.as_ptr(), std::ptr::null());
        }
    }
}
pub(super) fn fonts(w: Handle) {
    let dpi = unsafe { GetDpiForWindow(w) }.max(96) as i32;
    unsafe {
        for id in 100..=125 {
            let (height, weight) = match id {
                STATUS => (13, 400),
                118 | 122 => (13, MONO),
                117 => (16, BOOK),
                119 => (14, MONO),
                COUNT | TITLE | 116 => (16, 600),
                DETAIL => (15, 400),
                _ => (14, 500),
            };
            SendMessageW(
                GetDlgItem(w, id),
                0x30,
                font(height * dpi / 96, weight) as usize,
                1,
            );
        }
        for (idx, h) in [(0, 32), (usize::MAX, 46)] {
            SendMessageW(GetDlgItem(w, 115), 0x153, idx, (h * dpi / 96) as isize);
        }
        SendMessageW(GetDlgItem(w, LIST), 0x1a0, 0, (64 * dpi / 96) as isize);
    }
}
pub(super) fn pad(w: Handle) {
    let dpi = unsafe { GetDpiForWindow(w) }.max(96) as i32;
    for id in [DETAIL, 117, 119] {
        chat::scroll_bar(w, id);
        let child = unsafe { GetDlgItem(w, id) };
        let mut r = Rect::default();
        unsafe {
            GetClientRect(child, &mut r);
        }
        let composer = id == 119 && town::shown(w, SKY);
        let x = if composer { 0 } else { 13 * dpi / 96 };
        let y = if composer {
            11 * dpi / 96
        } else {
            (10 * dpi / 96).min(r.bottom / 6)
        };
        r.left += x;
        r.right -= x;
        r.top += y;
        r.bottom -= y;
        if r.right > r.left && r.bottom > r.top {
            unsafe {
                SendMessageW(child, 0xb3, 0, &r as *const Rect as isize);
            }
        }
    }
    unsafe {
        SendMessageW(
            GetDlgItem(w, SEARCH),
            0xd3,
            3,
            ((10 * dpi / 96) * 65537) as isize,
        );
    }
}

pub(super) struct Canvas {
    pub dc: Handle,
    pub dpi: i32,
    pub w: i32,
    pub h: i32,
}
impl Canvas {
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
            SetDCBrushColor(self.dc, color(c));
            FillRect(self.dc, &r, GetStockObject(18));
        }
    }
    pub fn block(&self, area: [i32; 4], radius: i32, bg: Color, edge: Color) {
        let [x, y, w, h] = area;
        unsafe {
            SelectObject(self.dc, GetStockObject(18));
            SelectObject(self.dc, GetStockObject(19));
            SetDCBrushColor(self.dc, color(bg));
            SetDCPenColor(self.dc, color(edge));
            RoundRect(self.dc, x, y, x + w, y + h, radius * 2, radius * 2);
        }
    }
    pub fn text(&self, area: [i32; 4], text: &str, size: i32, weight: i32, c: Color, center: bool) {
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
            SelectObject(self.dc, font(self.px(size), weight));
            SetBkMode(self.dc, 1);
            SetTextColor(self.dc, color(c));
            DrawTextW(
                self.dc,
                wide(text).as_ptr(),
                -1,
                &mut rect,
                0x8824 | u32::from(center),
            );
        }
    }
    pub fn full(&self) -> [i32; 4] {
        [0, 0, self.w, self.h]
    }
}

fn caption(w: Handle) -> String {
    let mut words = [0u16; 512];
    let n = unsafe { GetWindowTextW(w, words.as_mut_ptr(), 512) };
    String::from_utf16_lossy(&words[..n.max(0) as usize]).replace('&', "")
}
pub(super) fn message(w: Handle, kind: u32, a: usize, b: isize) -> Option<isize> {
    match kind {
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
                } else {
                    control(w, &canvas, item);
                }
            }
            unsafe {
                RestoreDC(dc, saved);
            }
            Some(1)
        }
        0x132..=0x138 if !HIGH.with(|h| *h) => {
            let dc = a as Handle;
            let id = unsafe { GetDlgCtrlID(b) };
            let bg = if id == 117 && town::shown(w, SKY) {
                colors().bg
            } else if matches!(id, SEARCH | 119 | 115) {
                colors().lift
            } else if matches!(id, DETAIL | LIST | 117) || kind == 0x134 {
                colors().panel
            } else {
                colors().bg
            };
            let fg = if matches!(id, STATUS | 122 | FIND_LABEL | 114 | 118) {
                mix(colors().muted, colors().text, 36)
            } else if matches!(id, COUNT | TITLE | 116 | SEARCH | 119) {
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

fn backdrop(target: &Canvas) {
    unsafe {
        let dc = CreateCompatibleDC(target.dc);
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
        let bmp = CreateDIBSection(target.dc, info.as_ptr(), 0, &mut bits, 0, 0);
        if dc != 0 && bmp != 0 {
            let old = SelectObject(dc, bmp);
            let canvas = Canvas { dc, ..*target };
            scene::draw(&canvas);
            BitBlt(target.dc, 0, 0, target.w, target.h, dc, 0, 0, 0x00cc0020);
            SelectObject(dc, old);
        } else {
            scene::draw(target);
        }
        if bmp != 0 {
            DeleteObject(bmp);
        }
        if dc != 0 {
            DeleteDC(dc);
        }
    }
}

fn contact(c: &Canvas, it: &Item) {
    let (x, y) = (it.rect.left, it.rect.top);
    let active = it.state & 1 != 0 && it.state & 0x1000 == 0;
    c.fill(
        x,
        y,
        c.w,
        c.h,
        if active {
            colors().border
        } else {
            colors().lift
        },
    );
    if it.index == u32::MAX {
        return;
    }
    let mut data = [0u16; 540];
    let len = unsafe { SendMessageW(it.child, 0x149, it.index as usize, 0) };
    if len <= 0 || len >= data.len() as isize {
        return;
    }
    unsafe {
        SendMessageW(
            it.child,
            0x148,
            it.index as usize,
            data.as_mut_ptr() as isize,
        );
    }
    let label = String::from_utf16_lossy(&data[..len as usize]);
    let name = label.split(" · ").next().unwrap_or(&label);
    let title = it.state & 0x1000 != 0 && c.h >= c.px(39) && c.w >= c.px(180);
    let mut dx = c.px(10);
    if it.data > 0 {
        if title && !HIGH.with(|h| *h) {
            let width = c.px(56);
            scene::portrait(c, it.data - 1, x + width / 2, y + c.h / 2, c.px(39));
            dx = width + c.px(14);
        } else {
            scene::portrait(c, it.data - 1, x + c.px(22), y + c.h / 2, c.px(25));
            dx = c.px(42);
        }
    }
    let area = [x + dx, y, c.w - dx - c.px(5), c.h];
    let text = if c.w < c.px(220) { name } else { &label };
    if title && text == name {
        c.text(area, text, 20, SERIF, colors().white, false);
    } else {
        c.text(area, text, 14, 600, colors().white, false);
    }
    if it.state & 0x10 != 0 && it.state & 0x200 == 0 {
        c.fill(x, y + c.h - c.px(2), c.w, c.px(2), colors().gold);
    }
}

fn list_item(c: &Canvas, it: &Item) {
    let y = it.rect.top;
    let selected = it.state & 1 != 0;
    let bg = if selected {
        mix(colors().lift, colors().violet, 16)
    } else {
        colors().panel
    };
    c.fill(0, y, c.w, c.h, bg);
    if it.index == u32::MAX {
        return;
    }
    let mut data = [0u16; 512];
    let size = unsafe { SendMessageW(it.child, 0x18a, it.index as usize, 0) };
    if size <= 0 || size >= data.len() as isize {
        return;
    }
    unsafe {
        SendMessageW(
            it.child,
            0x189,
            it.index as usize,
            data.as_mut_ptr() as isize,
        );
    }
    let line = String::from_utf16_lossy(&data[..size as usize]);
    let mut values = line.splitn(3, "   ·   ");
    let name = values.next().unwrap_or("");
    let state = values.next().unwrap_or("");
    let title = values.next().unwrap_or("");
    let x = if let Some(id) = scene::resident_id(name) {
        scene::portrait(c, id, c.px(32), y + c.h / 2, c.px(37));
        c.px(64)
    } else {
        c.px(16)
    };
    c.text(
        [x, y + c.px(7), c.w - x - c.px(12), c.px(22)],
        &format!("{name}   ·   {state}"),
        13,
        600,
        if selected {
            colors().gold
        } else {
            colors().text
        },
        false,
    );
    c.text(
        [x, y + c.px(29), c.w - x - c.px(12), c.px(24)],
        title,
        15,
        600,
        colors().white,
        false,
    );
    if selected {
        c.fill(
            0,
            y,
            c.px(3),
            c.h,
            if it.state & 16 != 0 {
                colors().gold
            } else {
                colors().violet
            },
        );
    }
    c.fill(0, y + c.h - 1, c.w, 1, colors().bg);
}

fn control(w: Handle, c: &Canvas, it: &Item) {
    let id = it.id as i32;
    let pressed = it.state & 1 != 0;
    let focused = it.state & 0x10 != 0 && it.state & 0x200 == 0;
    let disabled = it.state & 4 != 0;
    let name = caption(it.child);
    let p = |v| c.px(v);
    c.fill(0, 0, c.w, c.h, colors().bg);
    match id {
        camera::FLAT..=camera::ANGLE
        | UPDATES
        | WORKSPACE
        | LATEST
        | chat::CHAT_RESULT
        | town::BEFORE
        | town::AFTER
            if town::shown(w, SKY) =>
        {
            if camera::CONTROLS.contains(&id) {
                scene::sky_under_control(w, it.child, c);
            }
            let active = scene::selected(id);
            let bg = if pressed {
                colors().border
            } else if active {
                mix(colors().bg, colors().violet, 15)
            } else {
                colors().bg
            };
            if active || pressed || focused {
                c.block(
                    c.full(),
                    p(5),
                    bg,
                    if focused {
                        colors().white
                    } else {
                        colors().violet
                    },
                );
            }
            let ink = if active || matches!(id, LATEST | chat::CHAT_RESULT) {
                colors().violet
            } else if focused {
                colors().white
            } else {
                colors().muted
            };
            let (glyph, key) = match id {
                camera::LEFT => ("◀", ""),
                camera::RIGHT => ("▶", ""),
                town::BEFORE => ("‹", ""),
                town::AFTER => ("›", ""),
                WORKSPACE if c.w < p(55) => ("…", ""),
                WORKSPACE => ("Workspace", ""),
                camera::ISO if c.w > p(94) => (name.as_str(), "i"),
                camera::MAP if c.w > p(45) => (name.as_str(), "m"),
                camera::EYE => (name.as_str(), "e"),
                camera::ANGLE => (name.as_str(), "c"),
                camera::LIGHT if c.w > p(54) => (name.as_str(), "l"),
                camera::STYLE if c.w > p(100) => (name.as_str(), "t"),
                _ => (name.as_str(), ""),
            };
            let end = if key.is_empty() { 0 } else { p(16) };
            let start = if id == camera::ISO {
                // Outlined isometric cube, snapped to device pixels.
                for (row, bits) in [
                    0x040u16, 0x1b0, 0x60c, 0x1803, 0x1405, 0x1309, 0x10f1, 0x1041, 0x1041, 0x1041,
                    0x0c46, 0x0358, 0x00e0, 0x0040,
                ]
                .into_iter()
                .enumerate()
                {
                    for col in 0..13 {
                        if bits & (1 << col) != 0 {
                            c.fill(
                                p(6 + col),
                                (c.h - p(14)) / 2 + p(row as i32),
                                p(1),
                                p(1),
                                ink,
                            );
                        }
                    }
                }
                p(19)
            } else {
                0
            };
            c.text(
                [start, 0, c.w - end - start, c.h],
                glyph,
                13,
                MONO,
                ink,
                true,
            );
            if end > 0 {
                let area = [c.w - p(19), (c.h - p(16)) / 2, p(13), p(16)];
                c.block(area, p(3), colors().lift, colors().lift);
                c.text(area, key, 11, MONO, ink, true);
            }
        }
        chat::PROMPT => {
            c.block([0, 0, c.w + p(10), c.h], p(8), colors().lift, colors().lift);
            c.text(c.full(), "›", 20, MONO, colors().muted, true);
        }
        120 if town::shown(w, SKY) => {
            c.block(
                [-p(10), 0, c.w + p(10), c.h],
                p(8),
                colors().lift,
                colors().lift,
            );
            let bg = if disabled {
                mix(colors().lift, colors().violet, 60)
            } else if pressed {
                colors().white
            } else {
                colors().violet
            };
            let area = [p(5), p(6), p(30), p(30)];
            c.block(area, p(7), bg, if focused { colors().white } else { bg });
            c.text(area, "↑", 19, 600, colors().deep, true);
        }
        town::BRAND => {
            let logo = MARK;
            let u = p(2);
            for (y, line) in logo.iter().enumerate() {
                for (x, ch) in line.bytes().enumerate() {
                    if ch == b'#' {
                        c.fill(
                            x as i32 * u,
                            (c.h - 10 * u) / 2 + y as i32 * u,
                            u,
                            u,
                            colors().gold,
                        );
                    }
                }
            }
            if c.w > p(100) {
                c.text(
                    [p(31), 0, c.w - p(31), c.h],
                    "Stead",
                    24,
                    SERIF,
                    colors().white,
                    false,
                );
            }
        }
        town::MODE => {
            let u = p(7);
            let dot = if name.starts_with("Offline") {
                colors().muted
            } else {
                colors().green
            };
            c.block([0, (c.h - u) / 2, u, u], u, dot, dot);
            c.text(
                [p(14), 0, c.w - p(14), c.h],
                &name,
                13,
                500,
                colors().text,
                false,
            );
        }
        HOME | UPDATES | TALK => {
            let current = if town::shown(w, SKY) {
                HOME
            } else if town::shown(w, 117) {
                TALK
            } else {
                UPDATES
            };
            let selected = id == current;
            let ink = if disabled {
                colors().muted
            } else if selected {
                colors().gold
            } else {
                colors().text
            };
            if selected || focused || pressed {
                let bg = if pressed {
                    colors().border
                } else {
                    colors().lift
                };
                c.block(
                    c.full(),
                    p(9),
                    bg,
                    if focused && !selected {
                        colors().violet
                    } else {
                        bg
                    },
                );
            }
            let icon = match id {
                HOME => "\u{e80f}",
                UPDATES => "\u{e8fd}",
                _ => "\u{e8f2}",
            };
            if c.w > p(80) {
                c.text([p(11), 0, p(18), c.h], icon, 15, ICON, ink, true);
                c.text([p(30), 0, c.w - p(39), c.h], &name, 14, 600, ink, true);
            } else {
                c.text(c.full(), &name, 14, 600, ink, true);
            }
            if selected && focused {
                c.fill(c.w / 2 - p(13), c.h - p(3), p(26), p(2), colors().gold);
            }
        }
        town::FIRST..=town::LAST => scene::chip(c, (id - town::FIRST) as usize, focused),
        town::HEADLINE => scene::headline(c),
        _ => {
            let prime = matches!(id, VISIT | READ | 120 | 125);
            let (bg, fg) = if disabled {
                (colors().panel, colors().muted)
            } else if prime {
                (
                    if pressed {
                        colors().amber
                    } else {
                        colors().gold
                    },
                    colors().deep,
                )
            } else {
                (
                    if pressed {
                        colors().border
                    } else {
                        colors().lift
                    },
                    if id == 124 {
                        colors().rose
                    } else {
                        colors().white
                    },
                )
            };
            let edge = if focused {
                if prime {
                    colors().white
                } else {
                    colors().violet
                }
            } else if prime || disabled {
                bg
            } else {
                colors().border
            };
            c.block(c.full(), p(9), bg, edge);
            if focused && !disabled {
                c.block(
                    [p(2), p(2), c.w - 2 * p(2), c.h - 2 * p(2)],
                    p(7),
                    bg,
                    if prime { colors().deep } else { edge },
                );
            }
            let glyph = match id {
                WORKSPACE => "\u{e838}",
                town::BEFORE => "\u{e76b}",
                town::AFTER => "\u{e76c}",
                VISIT if name.starts_with("Chat") => "\u{e8f2}",
                LATEST | 143 => "\u{e8a5}",
                120 => "\u{e724}",
                _ => "",
            };
            if !glyph.is_empty() && c.w < p(70) {
                c.text(c.full(), glyph, 16, ICON, fg, true);
            } else if !glyph.is_empty() && c.w >= p(95) {
                c.text([p(12), 0, p(19), c.h], glyph, 15, ICON, fg, true);
                c.text(
                    [p(33), 0, c.w - p(41), c.h],
                    name.trim_end_matches('…'),
                    14,
                    600,
                    fg,
                    true,
                );
            } else {
                c.text([p(4), 0, c.w - p(8), c.h], &name, 14, 600, fg, true);
            }
        }
    }
}
