use super::*;
use std::cell::RefCell;
use std::collections::HashMap;

pub(super) const ART: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/habitat.bin"));
pub(super) type Color = u32;
pub(super) const PALETTE_BYTES: usize = 14 * 3;
/// A colour of the art built beside the reader: the plate's dark stands at 11 of the first
/// palette, the coats after both.
const fn swatch(start: usize, index: usize) -> Color {
    let i = start + index * 3;
    u32::from_le_bytes([ART[i], ART[i + 1], ART[i + 2], 0])
}
thread_local! {
    static DAYLIGHT: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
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

/// The window's surfaces and inks, one set by night and one by day.
#[derive(Clone, Copy)]
pub(super) struct Kit {
    /// The window's ground, the side panel, a raised face, the chosen row and a sunken well.
    pub ground: Color,
    pub panel: Color,
    pub raise: Color,
    pub on: Color,
    pub well: Color,
    pub rule: Color,
    pub edge: Color,
    pub edge_hi: Color,
    /// The strongest ink, then running words, controls, labels, his by-line, hints and the rest.
    pub ink: Color,
    pub prose: Color,
    pub glyph: Color,
    pub label: Color,
    pub says: Color,
    pub hint: Color,
    pub quiet: Color,
    pub code: Color,
    pub number: Color,
    pub done: Color,
    pub work: Color,
    pub cut: Color,
    pub amber: Color,
    pub amber_ground: Color,
    pub added: Color,
    pub added_number: Color,
    pub removed: Color,
    pub removed_number: Color,
    pub full: Color,
    pub empty: Color,
    pub caption: Color,
    pub close: Color,
    pub close_ink: Color,
    pub mark: Color,
    pub champagne: Color,
    pub champagne_ink: Color,
    pub champagne_shade: Color,
}

const fn rgb(hex: u32) -> Color {
    ((hex & 0xff) << 16) | (hex & 0xff00) | (hex >> 16)
}

const NIGHT_KIT: Kit = Kit {
    ground: rgb(0x191b30),
    panel: rgb(0x1d2036),
    raise: rgb(0x1f2236),
    on: rgb(0x262a43),
    well: rgb(0x151727),
    rule: rgb(0x2c3150),
    edge: rgb(0x4d5477),
    edge_hi: rgb(0x6c749d),
    ink: rgb(0xffffff),
    prose: rgb(0xe9ebf2),
    glyph: rgb(0xc0caf5),
    label: rgb(0xa2abd7),
    says: rgb(0xa4accd),
    hint: rgb(0x8890b3),
    quiet: rgb(0x7780a8),
    code: rgb(0xb9c1e6),
    number: rgb(0x565f89),
    done: rgb(0x9ece6a),
    work: rgb(0x7aa2f7),
    cut: rgb(0xf7768e),
    amber: rgb(0xe0af68),
    amber_ground: rgb(0x25242d),
    added: rgb(0x1f2f33),
    added_number: rgb(0x73a06a),
    removed: rgb(0x332436),
    removed_number: rgb(0xb0627a),
    full: rgb(0x8d97c9),
    empty: rgb(0x343a57),
    caption: rgb(0x8a90b5),
    close: rgb(0xc93f52),
    close_ink: rgb(0xffffff),
    mark: rgb(0xf3dfae),
    champagne: rgb(0xdac8a0),
    champagne_ink: rgb(0x2b2542),
    champagne_shade: rgb(0xb79f6d),
};

/// The day column: the theme's own daylight colours on the one pale ground, each text ink dark
/// enough to read at its size.
const DAY_KIT: Kit = Kit {
    ground: rgb(0xe9ebf3),
    panel: rgb(0xf1f2f8),
    raise: rgb(0xf4f5fa),
    on: rgb(0xdbdfec),
    well: rgb(0xdfe2ec),
    rule: rgb(0xc7cbdc),
    edge: rgb(0x8890b4),
    edge_hi: rgb(0x6a7298),
    ink: rgb(0x1b2040),
    prose: rgb(0x2b3150),
    glyph: rgb(0x3b4468),
    label: rgb(0x404768),
    says: rgb(0x4a5276),
    hint: rgb(0x5c6488),
    quiet: rgb(0x5c6488),
    code: rgb(0x2f3758),
    number: rgb(0x737b99),
    done: rgb(0x3b6a26),
    work: rgb(0x2b5bcf),
    cut: rgb(0xbf1e4b),
    amber: rgb(0x8c5a00),
    amber_ground: rgb(0xf3ead9),
    added: rgb(0xd9e8d8),
    added_number: rgb(0x3b6a26),
    removed: rgb(0xf3dbe2),
    removed_number: rgb(0xa3173f),
    full: rgb(0x565e80),
    empty: rgb(0xc2c7d8),
    caption: rgb(0x4a5276),
    close: rgb(0xc93f52),
    close_ink: rgb(0xffffff),
    mark: rgb(0x7a5a16),
    champagne: rgb(0xdac8a0),
    champagne_ink: rgb(0x2b2542),
    champagne_shade: rgb(0xb79f6d),
};

pub(super) fn kit() -> Kit {
    if HIGH.get() {
        let [bg, text] = {
            let (ground, ink) = system_pair(false, false, false, false);
            [ground, ink].map(|index| unsafe { GetSysColor(index) })
        };
        return Kit {
            ground: bg,
            panel: bg,
            raise: bg,
            on: bg,
            well: bg,
            rule: text,
            edge: text,
            edge_hi: text,
            ink: text,
            prose: text,
            glyph: text,
            label: text,
            says: text,
            hint: text,
            quiet: text,
            code: text,
            number: text,
            done: text,
            work: text,
            cut: text,
            amber: text,
            amber_ground: bg,
            added: bg,
            added_number: text,
            removed: bg,
            removed_number: text,
            full: text,
            empty: bg,
            caption: text,
            close: bg,
            close_ink: text,
            mark: text,
            champagne: bg,
            champagne_ink: text,
            champagne_shade: bg,
        };
    }
    if DAYLIGHT.get() { DAY_KIT } else { NIGHT_KIT }
}

/// The kit for a row that is chosen in high contrast, where only the system's own pair will do.
pub(super) fn chosen_kit() -> Kit {
    let mut k = kit();
    if HIGH.get() {
        let (ground, text) = system_pair(true, false, false, false);
        let [ground, text] = [ground, text].map(|index| unsafe { GetSysColor(index) });
        for ink in [
            &mut k.ink,
            &mut k.prose,
            &mut k.glyph,
            &mut k.label,
            &mut k.quiet,
            &mut k.done,
            &mut k.work,
            &mut k.cut,
            &mut k.amber,
            &mut k.code,
            &mut k.number,
        ] {
            *ink = text;
        }
        k.on = ground;
    }
    k
}

/// One type for each part a word plays: its size in tenths of a logical pixel, and its face.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(super) struct Face(pub i32, pub i32);
/// The title bar's own words, in the system's face.
pub(super) const CAPTION: Face = Face(125, SYSTEM);
/// The smallest words: gauges, group headings, a row's second line and key caps.
pub(super) const SMALL: Face = Face(110, 500);
pub(super) const SMALL_NAME: Face = Face(110, 600);
pub(super) const KEY: Face = Face(110, MONO);
/// Signs, and the head's project and branch.
pub(super) const WHERE: Face = Face(115, 500);
/// What a button says, and what a picker, a tab or a heading says.
pub(super) const BUTTON_WORDS: Face = Face(120, 600);
pub(super) const PICK_WORDS: Face = Face(120, 500);
/// What he types to find, and notes.
pub(super) const FIELD: Face = Face(120, MONO);
/// Work: files, code and what was done.
pub(super) const WORK: Face = Face(125, MONO);
pub(super) const ROW_TITLE: Face = Face(135, BOOK);
pub(super) const HEAD_TITLE: Face = Face(160, BOOK_HEAVY);
pub(super) const CARD_WORDS: Face = Face(150, BOOK);
const CARD_WORDS_SMALL: Face = Face(135, BOOK);
pub(super) const CARD_NAME: Face = Face(130, 600);
/// A word of code in prose.
pub(super) const CODE: Face = Face(130, MONO);
/// The conversation, and what he writes in it.
pub(super) const PROSE: Face = Face(155, BOOK);

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Align {
    Left,
    Centre,
    Right,
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Role {
    /// The act a card of ours is there for, beside its way out: the kit's box lit, its edge and
    /// its words at their strongest. Never the champagne, which is Send's alone, and never on a
    /// program's request, whose answers all weigh the same.
    Main,
    Secondary,
    Quiet,
}

/// How a control stands under his hand.
#[derive(Clone, Copy, Default)]
pub(super) struct Press {
    pub hot: bool,
    pub pressed: bool,
    pub disabled: bool,
    pub focused: bool,
}

pub(super) const BUTTON_HEIGHT: i32 = 26;
const BUTTON_PAD: i32 = 10;
const QUIET_PAD: i32 = 6;
pub(super) const KEY_CAP: [i32; 2] = [15, 16];
const KEY_GAP: i32 = 7;

/// Try again: the F5 refresh offered beside a failure, with its key cap.
pub(super) const RETRY: (&str, &str) = ("Try again", "F5");
pub(super) const BACK: (&str, &str) = ("Back", "Esc");

pub(super) fn cap_width(c: &Canvas, key: &str) -> i32 {
    (c.width(key, KEY) + 2 * c.px(3) + 2 * c.px(1)).max(c.px(KEY_CAP[0]))
}

/// Width of a kit button in device pixels: label, optional key cap, padding.
pub(super) fn button_width(c: &Canvas, label: &str, key: &str, role: Role) -> i32 {
    let pad = if role == Role::Quiet {
        QUIET_PAD
    } else {
        BUTTON_PAD
    };
    let cap = if key.is_empty() {
        0
    } else {
        cap_width(c, key) + c.px(KEY_GAP)
    };
    let edges = 2 * c.px(1);
    c.width(label, BUTTON_WORDS) + cap + 2 * c.px(pad) + edges
}

/// The face of a card's main act: lit as another button is under the hand, with the edge a
/// control's own glyph has; under the hand, brighter still.
fn main_face(k: &Kit, hot: bool) -> (Color, Color) {
    if hot {
        (mix(k.on, k.glyph, 22), k.ink)
    } else {
        (k.on, k.glyph)
    }
}

/// A key as its cap shows it.
pub(super) fn key_cap(c: &Canvas, x: i32, y: i32, key: &str, ground: Color, ink: Color) -> i32 {
    let area = [x, y, cap_width(c, key), c.px(KEY_CAP[1])];
    c.boxed(area, ground, mix(ground, kit().glyph, 60));
    c.write(area, key, KEY, ink, Align::Centre);
    area[2]
}

/// One kit button: boxed or quiet label, an optional key cap before the label. The box is as
/// tall as `area` allows up to its own height, and as wide as its words unless it fills.
pub(super) fn kit_button(
    c: &Canvas,
    area: [i32; 4],
    label: &str,
    key: &str,
    role: Role,
    align: Align,
    state: Press,
) {
    let k = kit();
    let [x, y, w, h] = area;
    let height = c.px(BUTTON_HEIGHT).min(h);
    let width = button_width(c, label, key, role).min(w);
    let left = match align {
        Align::Left => x,
        Align::Right => x + w - width,
        Align::Centre => x + (w - width) / 2,
    };
    let top = y + (h - height) / 2;
    let face = [left, top, width, height];
    let ink = if state.disabled {
        k.quiet
    } else if state.pressed {
        k.label
    } else if state.hot || state.focused || role == Role::Main {
        k.ink
    } else if role == Role::Quiet {
        k.label
    } else {
        k.glyph
    };
    let mut ground = None;
    if role != Role::Quiet || state.hot && HIGH.get() {
        let (fill, edge) = if state.disabled {
            (k.raise, k.rule)
        } else if state.pressed {
            (k.well, k.edge_hi)
        } else if role == Role::Main {
            main_face(&k, state.hot)
        } else if state.hot {
            (k.on, k.edge_hi)
        } else {
            (k.raise, k.edge)
        };
        c.boxed(face, fill, edge);
        ground = Some(fill);
    } else if state.hot && !state.disabled {
        let fill = if state.pressed { k.well } else { k.on };
        c.boxed(face, fill, fill);
        ground = Some(fill);
    }
    let words = c.width(label, BUTTON_WORDS);
    let cap = if key.is_empty() {
        0
    } else {
        cap_width(c, key) + c.px(KEY_GAP)
    };
    // The words stand in the box's middle, so answers that share a width share a look.
    let mut text_x = left + ((width - words - cap) / 2).max(c.px(4));
    if cap > 0 {
        let cap_y = top + (height - c.px(KEY_CAP[1])) / 2;
        key_cap(c, text_x, cap_y, key, ground.unwrap_or(k.ground), ink);
        text_x += cap;
    }
    c.write(
        [text_x, top, left + width - c.px(4) - text_x, height],
        label,
        BUTTON_WORDS,
        ink,
        Align::Left,
    );
    if state.focused {
        let u = c.px(2);
        c.focus([left - u, top - u, width + 2 * u, height + 2 * u]);
    }
}

pub(super) const COAT_BYTES: usize = 5 * 2 * 8 * 8 * 3;
thread_local! {static KIT: std::cell::Cell<usize> = const{std::cell::Cell::new(0)};}
pub(super) fn coat(id: usize) -> Color {
    if id / 8 >= scene::skin_count() {
        return kit().prose;
    }
    shade(id, 7)
}
/// The dark plate under a creature's name over the town, the same by night and by day.
pub(super) fn plate() -> Color {
    if HIGH.get() {
        kit().ground
    } else {
        swatch(0, 11)
    }
}
pub(super) fn coat_on_sky(id: usize) -> Color {
    pigment(id, 7, false)
}
pub(super) fn shade(id: usize, slot: usize) -> Color {
    pigment(id, slot, DAYLIGHT.get())
}
fn pigment(id: usize, slot: usize, day: bool) -> Color {
    if HIGH.get() {
        return if slot == 0 { kit().ground } else { kit().ink };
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
    fn ExtTextOutW(
        dc: Handle,
        x: i32,
        y: i32,
        options: u32,
        area: *const Rect,
        text: *const u16,
        count: u32,
        steps: *const i32,
    ) -> i32;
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
    pub(super) fn GetPixel(dc: Handle, x: i32, y: i32) -> u32;
    pub(super) fn SetPixelV(dc: Handle, x: i32, y: i32, color: u32) -> i32;
    fn SetDCBrushColor(dc: Handle, c: u32) -> u32;
    fn SetTextColor(dc: Handle, c: u32) -> u32;
    fn SetBkColor(dc: Handle, c: u32) -> u32;
    fn SetBkMode(dc: Handle, m: i32) -> i32;
    fn SelectObject(dc: Handle, object: Handle) -> Handle;
    fn DeleteObject(object: Handle) -> i32;
    fn IntersectClipRect(dc: Handle, left: i32, top: i32, right: i32, bottom: i32) -> i32;
    fn SetViewportOrgEx(dc: Handle, x: i32, y: i32, before: *mut [i32; 2]) -> i32;
    fn OffsetViewportOrgEx(dc: Handle, x: i32, y: i32, before: *mut [i32; 2]) -> i32;
    fn GetClipBox(dc: Handle, rect: *mut Rect) -> i32;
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
    fn GdiTransparentBlt(
        dc: Handle,
        x: i32,
        y: i32,
        w: i32,
        h: i32,
        from: Handle,
        sx: i32,
        sy: i32,
        sw: i32,
        sh: i32,
        clear: u32,
    ) -> i32;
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
    fn GetSystemMetrics(metric: i32) -> i32;
    fn LoadImageW(
        module: Handle,
        name: usize,
        kind: u32,
        width: i32,
        height: i32,
        flags: u32,
    ) -> Handle;
    fn DrawTextW(dc: Handle, text: *const u16, count: i32, rect: *mut Rect, format: u32) -> i32;
    fn FillRect(dc: Handle, r: *const Rect, brush: Handle) -> i32;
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
    fn DwmGetWindowAttribute(w: Handle, attr: u32, value: *mut std::ffi::c_void, size: u32) -> i32;
}
#[link(name = "user32")]
unsafe extern "system" {
    fn GetAncestor(w: Handle, flags: u32) -> Handle;
    #[link_name = "GetWindow"]
    fn NextWindow(w: Handle, command: u32) -> Handle;
    #[link_name = "GetWindowLongW"]
    fn WindowLong(w: Handle, index: i32) -> i32;
    #[link_name = "GetWindowRect"]
    fn WindowRect(w: Handle, r: *mut Rect) -> i32;
    #[link_name = "IsWindowVisible"]
    fn Shown(w: Handle) -> i32;
}
#[link(name = "gdi32")]
unsafe extern "system" {
    fn CreateRectRgn(left: i32, top: i32, right: i32, bottom: i32) -> Handle;
    fn CombineRgn(out: Handle, a: Handle, b: Handle, mode: i32) -> i32;
}

/// True when other windows above this one hide all of `child`: nothing of it can be seen, so
/// nothing need be painted. Windows that let what is under them show count as not covering.
pub(super) fn covered(child: Handle) -> bool {
    unsafe {
        let mut area = Rect::default();
        if WindowRect(child, &mut area) == 0 || area.right <= area.left || area.bottom <= area.top {
            return false;
        }
        let visible = CreateRectRgn(area.left, area.top, area.right, area.bottom);
        if visible == 0 {
            return false;
        }
        let mut left = 2;
        let mut above = NextWindow(GetAncestor(child, 2), 3);
        let mut seen = 0;
        while above != 0 && left != 1 && seen < 512 {
            seen += 1;
            let style = WindowLong(above, -20);
            let mut cloaked = 0u32;
            let hidden = DwmGetWindowAttribute(above, 14, (&mut cloaked as *mut u32).cast(), 4)
                >= 0
                && cloaked != 0;
            if Shown(above) != 0 && IsIconic(above) == 0 && !hidden && style & 0x0008_0020 == 0 {
                let mut r = Rect::default();
                let framed = DwmGetWindowAttribute(
                    above,
                    9,
                    (&mut r as *mut Rect).cast(),
                    size_of::<Rect>() as u32,
                ) >= 0
                    || WindowRect(above, &mut r) != 0;
                if framed && r.right > r.left && r.bottom > r.top {
                    let over = CreateRectRgn(r.left, r.top, r.right, r.bottom);
                    if over != 0 {
                        left = CombineRgn(visible, visible, over, 4);
                        DeleteObject(over);
                    }
                }
            }
            above = NextWindow(above, 3);
        }
        DeleteObject(visible);
        left == 1
    }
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
/// The system's own animation setting: off means reduced motion everywhere. High contrast keeps
/// motion unless animation is also off.
pub(super) fn motion() -> bool {
    let mut animate = 0u32;
    unsafe {
        SystemParametersInfoW(0x1042, 0, (&mut animate as *mut u32).cast(), 0);
    }
    animate != 0
}
pub(super) fn mix(a: Color, b: Color, amount: u32) -> Color {
    let channel = |shift: u32| {
        ((((a >> shift) & 255) * (100 - amount) + ((b >> shift) & 255) * amount + 50) / 100)
            << shift
    };
    channel(0) | channel(8) | channel(16)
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
    static HIGH:std::cell::Cell<bool>=std::cell::Cell::new(contrast());
    static FONTS:Fonts=Fonts(RefCell::new(HashMap::new()));
}
pub(super) const MIN_FONT: i32 = 11;
/// The faces a weight stands for: the mono at its own weight, the two serifs, and the system's.
pub(super) const MONO: i32 = 402;
pub(super) const BOOK: i32 = 403;
pub(super) const BOOK_HEAVY: i32 = 603;
pub(super) const SYSTEM: i32 = 404;
fn font(px: i32, weight: i32) -> Handle {
    // Greyscale smoothing: ClearType fringes read as colour on the dark ground.
    const ANTIALIASED_QUALITY: u32 = 4;
    FONTS.with(|fonts| {
        *fonts.0.borrow_mut().entry((px, weight)).or_insert_with(|| {
            let (face, bold) = match weight {
                BOOK => (typefaces::BOOK, 400),
                BOOK_HEAVY => (typefaces::BOOK_HEAVY, 600),
                MONO => (typefaces::MONO, 400),
                SYSTEM => (typefaces::system(), 400),
                500 => (typefaces::MONO_MEDIUM, 500),
                _ => (typefaces::MONO, 700),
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
                    ANTIALIASED_QUALITY,
                    0,
                    wide(face).as_ptr(),
                )
            }
        })
    })
}
/// The device height of a face at this density.
fn tall(face: Face, dpi: i32) -> i32 {
    (face.0 * dpi + 480) / 960
}
fn face(face: Face, dpi: i32) -> Handle {
    font(tall(face, dpi), face.1)
}
/// A square picture of whole colours, each 0xAARRGGBB, as an icon of Windows'.
pub(super) fn icon(pixels: &[u32]) -> Handle {
    let side = pixels.len().isqrt();
    let holes = vec![0u8; side * side.div_ceil(16) * 2];
    unsafe {
        CreateIcon(
            0,
            side as i32,
            side as i32,
            1,
            32,
            holes.as_ptr(),
            pixels.as_ptr().cast(),
        )
    }
}
pub(super) fn initialize(w: Handle) {
    unsafe {
        // The program's own icon, at the two sizes this screen asks for.
        const SMALL: usize = 0;
        const LARGE: usize = 1;
        for (kind, metric) in [(SMALL, 49), (LARGE, 11)] {
            let side = GetSystemMetrics(metric);
            let icon = LoadImageW(GetModuleHandleW(std::ptr::null()), 1, 1, side, side, 0);
            if icon != 0 {
                SendMessageW(w, 0x80, kind, icon);
            }
        }
    }
    if !contrast() {
        chrome(w, false);
    }
    fonts(w);
    transcript::retint(w);
    fields::install(w);
    scroll::install(w);
}

/// The edits he writes in, and the lists: everything whose words Windows draws or scrolls.
const EDITS: [i32; 4] = [SEARCH, chat::DRAFT, POP_FIND, GATE_NAME];
pub(super) const LISTS: [i32; 9] = [
    LIST,
    HOME,
    HOME + 1,
    LAST_HOME,
    POP_LIST,
    FILES,
    DIFF,
    LOG,
    ANSWERS,
];

/// The ground a control stands on.
pub(super) fn ground(id: i32) -> Color {
    let k = kit();
    match id {
        SEARCH | GATE_NAME => k.well,
        GATE..=LAST_GATE_ANSWER if gate::asks() => k.amber_ground,
        GATE => k.raise,
        chat::DRAFT | chat::SEND | PICTURES | ADD | LATER | PICK..=LAST_PICK | POP..=POP_LIST => {
            k.raise
        }
        QUESTION | ANSWERS | REPLY | chat::REVIEW => k.amber_ground,
        // The choices stand on the card, and under the whole request on the window's own ground.
        chat::ASK..=chat::LAST_ASK if !cards::reading() => k.amber_ground,
        TAB_CHANGES..=LOG | OPEN => k.panel,
        _ => k.ground,
    }
}

pub(super) use fields::hint;
mod fields {
    use super::*;
    use chat::{DRAFT, HISTORY};

    thread_local! {
        /// What an empty field says.
        static HINTS: RefCell<HashMap<i32, String>> = RefCell::new(HashMap::new());
    }

    /// Sets what a field says while it is empty.
    pub(in crate::win32) fn hint(w: &Window, id: i32, words: &str) {
        let same = HINTS
            .with_borrow_mut(|hints| hints.insert(id, words.to_owned()).as_deref() == Some(words));
        if !same {
            w.repaint(&[id]);
        }
    }

    pub(super) fn install(w: Handle) {
        for id in EDITS.into_iter().chain(LISTS).chain([HISTORY]) {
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
        let id = id as i32;
        // Over a step, a Copy press or a link the pointer is the hand: it can be pressed.
        if id == HISTORY
            && msg == 0x20
            && (b & 0xffff) == 1
            && transcript::under_pointer(child).is_some()
        {
            room::hand();
            return 1;
        }
        // A paste of files or of a bitmap into the message box is the window's to take in;
        // text pastes as it always did.
        if id == chat::DRAFT && msg == 0x302 && pictures::clipboard_has_more_than_text() {
            unsafe { PostMessageW(GetParent(child), ACTION, PASTED as usize, 0) };
            return 0;
        }
        // A selection that runs over a table is copied row by row, cell by cell.
        if id == HISTORY && msg == 0x301 {
            let w = unsafe { GetParent(child) };
            if let Some(text) = transcript::selected(w) {
                transcript::to_clipboard(w, &text);
                return 0;
            }
        }
        // A list paints its rows whole, so only what is under its last row is erased.
        if msg == 0x14 && LISTS.contains(&id) {
            erase_under_rows(child, a as Handle, id);
            return 1;
        }
        if msg == 0xf && fades(id) && !HIGH.get() {
            let mut r = Rect::default();
            unsafe {
                GetClientRect(child, &mut r);
                let dpi = GetDpiForWindow(child) as i32;
                let bottom = r.bottom;
                r.top = (bottom - FADE * dpi / 96).max(0);
                InvalidateRect(child, &r, 0);
                if id == HISTORY {
                    r.top = 0;
                    r.bottom = (TOP_FADE * dpi / 96).min(bottom);
                    InvalidateRect(child, &r, 0);
                }
            }
        }
        let written = EDITS.contains(&id) && !HIGH.get();
        if msg == 0xf && (written || fades(id)) && paint_whole(child) {
            return 0;
        }
        // Holding back a field's drawing and letting it go again also shows it, so one that is not
        // there is left alone: it has nothing to draw.
        let there = unsafe { GetWindowLongW(child, -16) } & 0x1000_0000 != 0;
        if written && there && selection::redraws(msg, a) {
            unsafe {
                SendMessageW(child, 0xb, 0, 0);
                let result = DefSubclassProc(child, msg, a, b);
                SendMessageW(child, 0xb, 1, 0);
                InvalidateRect(child, std::ptr::null(), 0);
                if matches!(msg, 7 | 8) {
                    // The box around a field is the window's own: its edge follows the focus.
                    room::repaint_box(GetParent(child), id);
                }
                return result;
            }
        }
        // The numbers beside the changed lines stay where they are, so a sideways scroll draws the
        // rows again rather than carry them along.
        if msg == 0x114 && id == DIFF {
            unsafe {
                SendMessageW(child, 0xb, 0, 0);
                let result = DefSubclassProc(child, msg, a, b);
                SendMessageW(child, 0xb, 1, 0);
                InvalidateRect(child, std::ptr::null(), 0);
                scroll::paint_across(child);
                return result;
            }
        }
        // A scroll moves the faded edges with the text; repaint the whole view so each fade
        // is drawn once, at its edge.
        let scrolled = id == HISTORY && !HIGH.get();
        let before = if scrolled {
            scroll_position(child)
        } else {
            None
        };
        let result = unsafe { DefSubclassProc(child, msg, a, b) };
        if scrolled && msg != 0xf && before != scroll_position(child) {
            unsafe {
                InvalidateRect(child, std::ptr::null(), 0);
            }
        }
        if id == HISTORY
            && matches!(msg, 7 | 0xb1 | 0x437 | 0x202 | 0x101)
            && unsafe { GetFocus() } == child
        {
            unsafe {
                HideCaret(child);
            }
        }
        match msg {
            0x0007 | 0x0008 | 0x000c | 0x0102 | 0x0300..=0x0303 if !LISTS.contains(&id) => unsafe {
                InvalidateRect(child, std::ptr::null(), 0);
                if id != HISTORY && matches!(msg, 7 | 8) {
                    // The box around a field is the window's own: its edge follows the focus.
                    room::repaint_box(GetParent(child), id);
                }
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
                draw(child, id, &c);
                RestoreDC(dc, saved);
                if msg == 0xf {
                    ReleaseDC(child, dc);
                }
            },
            _ => {}
        }
        result
    }

    fn erase_under_rows(child: Handle, dc: Handle, id: i32) {
        const LB_GETITEMRECT: u32 = 0x198;
        let mut r = Rect::default();
        unsafe {
            GetClientRect(child, &mut r);
            let count = SendMessageW(child, LB_COUNT, 0, 0);
            let mut last = Rect::default();
            if count > 0
                && SendMessageW(
                    child,
                    LB_GETITEMRECT,
                    count as usize - 1,
                    &mut last as *mut Rect as isize,
                ) >= 0
            {
                r.top = last.bottom.clamp(0, r.bottom);
            }
            SetDCBrushColor(dc, ground(id));
            FillRect(dc, &r, GetStockObject(18));
        }
    }

    const FADE: i32 = 20;
    /// The top of a scrolled conversation fades into the ground over 16 logical pixels, so a
    /// line cut at the top reads as scrolled rather than as the start.
    pub(super) const TOP_FADE: i32 = 16;

    fn scroll_position(child: Handle) -> Option<i32> {
        let mut info = [28, 4, 0, 0, 0, 0, 0];
        (unsafe { GetScrollInfo(child, 1, &mut info) } != 0).then_some(info[5])
    }

    /// Which ends of a scrolling view fade, from its scroll range, page and position: the top
    /// once it has left its start (the conversation only), the bottom until it reaches its end.
    pub(super) fn faded_ends(info: [i32; 7], history: bool) -> [bool; 2] {
        if info[4] <= 0 {
            return [false, false];
        }
        let end = info[3].saturating_add(i32::from(!history));
        [
            history && info[5] > info[2],
            info[5].saturating_add(info[4]) < end,
        ]
    }

    #[link(name = "user32")]
    unsafe extern "system" {
        fn GetScrollInfo(child: Handle, bar: i32, info: *mut [i32; 7]) -> i32;
        fn HideCaret(w: Handle) -> i32;
        fn GetParent(w: Handle) -> Handle;
        fn BeginPaint(w: Handle, painting: *mut u64) -> Handle;
        fn EndPaint(w: Handle, painting: *const u64) -> i32;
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

    /// The lists of jobs and the conversation fade where they are cut, so a line cut in half
    /// reads as more to come.
    fn fades(id: i32) -> bool {
        matches!(id, LIST | HISTORY | HOME..=LAST_HOME)
    }

    /// Paints a whole view off screen, with the marks and fades that lie over its words, and shows
    /// it in one step: the screen never holds the words without them. False when there is no
    /// surface to paint on.
    fn paint_whole(child: Handle) -> bool {
        const PRINT: u32 = 0x317;
        const CLIENT_AND_GROUND: isize = 0x4 | 0x8;
        thread_local! {
            static SURFACE: Cell<Option<BackBuffer>> = const { Cell::new(None) };
        }
        let mut r = Rect::default();
        unsafe { GetClientRect(child, &mut r) };
        let dc = unsafe { GetDC(child) };
        let surface = SURFACE
            .take()
            .filter(|b| b.size.0 >= r.right && b.size.1 >= r.bottom)
            .or_else(|| {
                BackBuffer::new(&Canvas {
                    dc,
                    dpi: 96,
                    w: r.right.max(1),
                    h: r.bottom.max(1),
                })
            });
        unsafe { ReleaseDC(child, dc) };
        let Some(surface) = surface else {
            return false;
        };
        let mut painting = [0u64; 9];
        unsafe {
            let dc = BeginPaint(child, painting.as_mut_ptr());
            let saved = SaveDC(surface.dc);
            SendMessageW(child, PRINT, surface.dc as usize, CLIENT_AND_GROUND);
            RestoreDC(surface.dc, saved);
            BitBlt(dc, 0, 0, r.right, r.bottom, surface.dc, 0, 0, 0x00cc0020);
            EndPaint(child, painting.as_ptr());
        }
        SURFACE.set(Some(surface));
        true
    }

    fn fade_tail(child: Handle, id: i32, c: &Canvas) {
        if HIGH.get() || !fades(id) {
            return;
        }
        // A rich edit keeps stale numbers while its bar is hidden, and its range ends at the
        // content height; a list's range ends at its last item.
        let history = id == HISTORY;
        if unsafe { GetWindowLongW(child, -16) } & 0x0020_0000 == 0 {
            return;
        }
        let mut info = [28, 7, 0, 0, 0, 0, 0];
        if unsafe { GetScrollInfo(child, 1, &mut info) } == 0 {
            return;
        }
        let [top, bottom] = faded_ends(info, history);
        if !top && !bottom {
            return;
        }
        let size = c.px(FADE).min(c.h / 3);
        let Some(pixel) = BackBuffer::new(&Canvas { w: 1, h: 1, ..*c }) else {
            return;
        };
        let one = Canvas {
            dc: pixel.dc,
            w: 1,
            h: 1,
            ..*c
        };
        one.fill(0, 0, 1, 1, ground(id));
        let band = |from: i32, size: i32, falling: bool| {
            for i in 0..5 {
                let top = from + size * i / 5;
                let next = from + size * (i + 1) / 5;
                let step = if falling { 5 - i } else { i + 1 };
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
                            ((step * 51) as u32) << 16,
                        );
                    }
                }
            }
        };
        if bottom && size > 0 {
            band(c.h - size, size, false);
        }
        let size = c.px(TOP_FADE).min(c.h / 3);
        if top && size > 0 {
            band(0, size, true);
        }
    }

    /// A list with nothing in it says so on its first line.
    fn draw_empty(child: Handle, id: i32, c: &Canvas) {
        if unsafe { SendMessageW(child, LB_COUNT, 0, 0) } > 0 {
            return;
        }
        let words = rail::words_when_empty(id);
        let left = match id {
            DIFF => 18,
            LOG => 12,
            POP_LIST => 10,
            LIST => 4,
            _ => 0,
        };
        c.write(
            [c.px(left), c.px(4), c.w - c.px(left + 4), c.px(18)],
            &words,
            CARD_WORDS_SMALL,
            kit().quiet,
            Align::Left,
        );
    }

    fn draw(child: Handle, id: i32, c: &Canvas) {
        if id == HISTORY {
            transcript::draw_marks(child, c);
        }
        fade_tail(child, id, c);
        if LISTS.contains(&id) {
            draw_empty(child, id, c);
            return;
        }
        if id == HISTORY {
            if keyboard_focus(child) {
                c.focus(c.full());
            }
            return;
        }
        selection::draw(child, id, c);
        if unsafe { GetWindowTextLengthW(child) } == 0 {
            let mut inset = Rect::default();
            unsafe {
                SendMessageW(child, 0xb2, 0, &mut inset as *mut Rect as isize);
            }
            let tone = if id == DRAFT { kit().hint } else { kit().quiet };
            let words = words_of(id);
            let hint = HINTS.with_borrow(|hints| hints.get(&id).cloned().unwrap_or_default());
            let line = c.height(words);
            // The words stand clear of a caret he has set wide.
            const CARET_WIDTH: u32 = 0x2006;
            let mut caret = 1;
            unsafe {
                if GetFocus() != child
                    || SystemParametersInfoW(CARET_WIDTH, 0, (&raw mut caret).cast(), 0) == 0
                {
                    caret = 1;
                }
            }
            let left = inset.left + if caret > c.px(1) { caret } else { 0 };
            c.write(
                [left, inset.top, c.w - left - c.px(4), line],
                &hint,
                words,
                tone,
                Align::Left,
            );
        }
    }
}
#[path = "scroll.rs"]
mod scroll;
#[path = "selection.rs"]
mod selection;

pub(super) fn forced_colors() -> Option<[u32; 4]> {
    HIGH.get().then(|| {
        [WINDOW, WINDOW_TEXT, HIGHLIGHT, GRAY_TEXT]
            .map(|role| unsafe { GetSysColor(role).swap_bytes() >> 8 })
    })
}
pub(super) fn high() -> bool {
    HIGH.get()
}

/// The controls whose own parts (bars, carets) take the system's light or dark theme.
fn themed() -> impl Iterator<Item = i32> {
    EDITS.into_iter().chain(LISTS).chain([chat::HISTORY])
}

pub(super) fn system_colors(w: Handle) {
    HIGH.set(contrast());
    if HIGH.get() {
        unsafe {
            for attr in [34, 35, 36] {
                DwmSetWindowAttribute(w, attr, &u32::MAX, 4);
            }
            DwmSetWindowAttribute(w, 20, &0, 4);
            for id in themed() {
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
        RedrawWindow(w, std::ptr::null(), 0, 0x85);
    }
}

/// The window's edge and the parts Windows draws follow the light. The title bar is the town's
/// own sky, so there is no caption to colour.
fn chrome(w: Handle, day: bool) {
    unsafe {
        let edge = if day { DAY_KIT.rule } else { NIGHT_KIT.rule };
        DwmSetWindowAttribute(w, 34, &edge, 4);
        DwmSetWindowAttribute(w, 20, &u32::from(!day), 4);
        let style = wide(if day { "Explorer" } else { "DarkMode_Explorer" });
        for id in themed() {
            SetWindowTheme(GetDlgItem(w, id), style.as_ptr(), std::ptr::null());
        }
    }
}

/// The face each control's own words take. What the window draws itself names its face there.
fn words_of(id: i32) -> Face {
    match id {
        chat::HISTORY | chat::DRAFT | GATE_NAME => PROSE,
        SEARCH | POP_FIND | chat::NOTE => FIELD,
        chat::TRANSCRIPT => CARD_NAME,
        _ => BUTTON_WORDS,
    }
}
/// Every control's face at the size the room is now laid out in.
pub(super) fn fonts(w: Handle) {
    let dpi = unsafe { GetDpiForWindow(w) }.max(96) as i32;
    for id in REFRESH..=LAST_CONTROL {
        unsafe {
            SendMessageW(GetDlgItem(w, id), 0x30, face(words_of(id), dpi) as usize, 1);
        }
    }
    transcript::retint(w);
    rail::heights(w);
    panel::extent(w);
}

/// What every control's words need, in logical pixels at this density.
pub(super) fn measures(w: Handle, dpi: i32) -> room::Measures {
    let usual = room::Measures::default();
    with_canvas(w, dpi, |c| {
        let up = |px: i32| (px * 96 + dpi - 1) / dpi;
        let strip = [12, MIN_FONT].map(|size| {
            let mut words = [5; 6];
            for (wide, &id) in words.iter_mut().zip(camera::CONTROLS) {
                if !matches!(id, camera::LEFT | camera::RIGHT) {
                    let label = control_text(unsafe { GetDlgItem(w, id) });
                    *wide = up(c.measure(&label, size, MONO));
                }
            }
            words
        });
        let reply = control_text(unsafe { GetDlgItem(w, REPLY) });
        room::Measures {
            strip,
            gauges: [0, 1, 2].map(|i| up(frame::gauge_width(c, i))),
            new: up(rail::new_width(c)),
            changes: up(panel::changes_width(c)),
            tabs: [TAB_CHANGES, TAB_LOG].map(|id| up(panel::tab_width(c, id))),
            panes: [PANE_JOBS, PANE_TALK, PANE_SIDE].map(|id| up(panel::pane_width(c, id))),
            picks: [0, 1, 2, 3, 4].map(|i| up(picker::width(c, i))),
            back: up(button_width(c, BACK.0, BACK.1, Role::Secondary)),
            retry: up(button_width(c, RETRY.0, RETRY.1, Role::Secondary)),
            reply: up(button_width(c, &reply, "", Role::Secondary)),
            line: up(c.height(PROSE)),
            note: up(c.height(FIELD)),
            choice: cards::choice_height(),
            pop: picker::size(),
            plan: plans::size(c),
            head: panel::head_widths(c).map(up),
            open: up(panel::open_width(c)),
            ..usual
        }
    })
    .unwrap_or(usual)
}
/// How many lines the note, the request and the question take in a card `column` wide.
pub(super) fn measure_cards(w: Handle, dpi: i32, column: i32, gate: i32, all: &mut room::Measures) {
    with_canvas(w, dpi, |c| {
        let card = c.px(column);
        all.code_lines = cards::code_lines(c, card);
        all.reason_lines = cards::reason_lines(c, card);
        let (answers, stacked, rows) = cards::answers(c, card);
        all.answers = answers.map(|wide| (wide * 96 + dpi - 1) / dpi);
        all.stacked = stacked;
        all.answer_rows = rows;
        all.question_lines = cards::question_lines(c, card);
        all.gate = gate::needs(c, gate);
        let note = control_text(unsafe { GetDlgItem(w, chat::NOTE) });
        let room = (card
            - if room::retrying() {
                c.px(all.retry + 8)
            } else {
                0
            })
        .max(1);
        let lines = (c.width(&note, FIELD) + room - 1) / room;
        all.note *= lines.clamp(1, 3);
    });
}

/// Sets where the words of each field stand inside it.
pub(super) fn pad(w: Handle) {
    let dpi = unsafe { GetDpiForWindow(w) }.max(96) as i32;
    let px = |n: i32| (n * dpi + 48) / 96;
    for id in EDITS {
        if !town::shown(w, id) {
            continue;
        }
        let child = unsafe { GetDlgItem(w, id) };
        if id == chat::DRAFT {
            chat::scroll_bar(w, id);
        }
        let words = words_of(id);
        let line = with_canvas(w, dpi, |c| c.height(words)).unwrap_or(px(16));
        let mut r = Rect::default();
        unsafe {
            GetClientRect(child, &mut r);
        }
        let room = if id == chat::DRAFT { px(38) } else { r.bottom };
        r.left = px(if id == chat::DRAFT { 11 } else { 6 });
        r.top = ((room - line) / 2 - if id == chat::DRAFT { px(1) } else { 0 }).max(0);
        r.right -= px(4);
        if r.right > r.left && r.bottom > r.top {
            unsafe {
                SendMessageW(child, 0xb3, 0, &r as *const Rect as isize);
            }
        }
    }
    if town::shown(w, chat::HISTORY) {
        chat::scroll_bar(w, chat::HISTORY);
        if town::shown(w, chat::CANCEL) {
            anchor(w);
        } else {
            transcript::settle(w);
        }
    }
}

/// The conversation's measure: prose is never wider than this, however wide the column.
pub(super) const MEASURE: i32 = 640;
/// How far the conversation stands in from its column's left edge.
pub(super) const INDENT: i32 = 20;

/// The conversation hangs from the message box: a short one leaves its space at the top, a long
/// one fills its column and fades where it is cut.
pub(super) fn anchor(w: Handle) -> bool {
    if !town::shown(w, chat::HISTORY) {
        return false;
    }
    let dpi = unsafe { GetDpiForWindow(w) }.max(96) as i32;
    let px = |n: i32| (n * dpi + 48) / 96;
    let child = unsafe { GetDlgItem(w, chat::HISTORY) };
    let mut r = Rect::default();
    unsafe {
        GetClientRect(child, &mut r);
    }
    let foot = r.bottom;
    r.left = px(INDENT);
    r.right = (r.left + px(MEASURE)).min(r.right - px(INDENT));
    r.top = if town::shown(w, chat::CANCEL) {
        px(3)
    } else {
        // Laid out in its new width first: only then is its height known.
        let mut current = Rect::default();
        unsafe {
            SendMessageW(child, 0xb2, 0, &mut current as *mut Rect as isize);
        }
        if current.left != r.left || current.right != r.right {
            r.top = current.top.clamp(0, foot - 1);
            unsafe {
                SendMessageW(child, 0xb3, 0, &r as *const Rect as isize);
            }
        }
        (foot - transcript::content_height(child)).max(0)
    };
    r.bottom = foot;
    let mut current = Rect::default();
    unsafe {
        SendMessageW(child, 0xb2, 0, &mut current as *mut Rect as isize);
    }
    if r.right > r.left && r.bottom > r.top && current != r {
        unsafe {
            SendMessageW(child, 0xb3, 0, &r as *const Rect as isize);
        }
        return true;
    }
    false
}

/// The corners of the kit's controls.
const RADIUS: i32 = 3;
/// A corner's pixels, row by row: each one's share of the box, and of what its edge holds.
type Corner = Vec<[u32; 2]>;
thread_local! {
    /// By radius and edge, in device pixels.
    static CORNERS: RefCell<HashMap<(i32, i32), Corner>> = RefCell::default();
}
/// How much of each pixel of a box's top left corner lies within the box, and within its edge, in
/// hundredths. High contrast takes no tone between two, so there a pixel is in or out.
fn corner(r: i32, u: i32, whole: bool) -> Corner {
    const STEPS: i32 = 8;
    let share = |dx: i32, dy: i32, radius: f32| {
        let mut within = 0;
        for i in 0..STEPS * STEPS {
            let at =
                |cell: i32, step: i32| r as f32 - cell as f32 - (step as f32 + 0.5) / STEPS as f32;
            let (x, y) = (at(dx, i % STEPS), at(dy, i / STEPS));
            within += i32::from(x * x + y * y <= radius * radius);
        }
        let share = (within * 100 / (STEPS * STEPS)) as u32;
        if whole {
            u32::from(share >= 50) * 100
        } else {
            share
        }
    };
    (0..r * r)
        .map(|i| {
            let (dx, dy) = (i % r, i / r);
            [share(dx, dy, r as f32), share(dx, dy, (r - u) as f32)]
        })
        .collect()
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
    /// Draws with the canvas's corner moved by `dx`, `dy`: what is drawn for the window lands
    /// where it stands under one control.
    pub(super) fn moved(&self, [dx, dy]: [i32; 2], draw: impl FnOnce(&Canvas)) {
        unsafe {
            let saved = SaveDC(self.dc);
            if saved == 0 {
                return;
            }
            OffsetViewportOrgEx(self.dc, dx, dy, std::ptr::null_mut());
            draw(&Canvas {
                w: self.w - dx,
                h: self.h - dy,
                ..*self
            });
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
    /// A box with an edge one pixel wide, and corners as round as the kit's controls have.
    pub(super) fn boxed(&self, area: [i32; 4], ground: Color, edge: Color) {
        self.rounded(area, RADIUS, Some(ground), edge);
    }
    /// A box whose corners round by `radius`, over whatever is drawn already. With no ground of
    /// its own only the edge is drawn.
    pub(super) fn rounded(&self, area: [i32; 4], radius: i32, ground: Option<Color>, edge: Color) {
        let [x, y, w, h] = area;
        let u = self.px(1);
        let r = self.px(radius).min(w / 2).min(h / 2).max(0);
        if w <= 0 || h <= 0 {
            return;
        }
        if let Some(ground) = ground {
            self.fill(x + r, y + u, w - 2 * r, h - 2 * u, ground);
            self.fill(x + u, y + r, r - u, h - 2 * r, ground);
            self.fill(x + w - r, y + r, r - u, h - 2 * r, ground);
        }
        self.fill(x + r, y, w - 2 * r, u, edge);
        self.fill(x + r, y + h - u, w - 2 * r, u, edge);
        self.fill(x, y + r, u, h - 2 * r, edge);
        self.fill(x + w - u, y + r, u, h - 2 * r, edge);
        CORNERS.with_borrow_mut(|corners| {
            let cells = corners
                .entry((r, u))
                .or_insert_with(|| corner(r, u, HIGH.get()));
            for (at, &[outer, inner]) in cells.iter().enumerate() {
                let (dx, dy) = (at as i32 % r, at as i32 / r);
                if outer == 0 || ground.is_none() && inner >= 100 {
                    continue;
                }
                for (px, py) in [
                    (x + dx, y + dy),
                    (x + w - 1 - dx, y + dy),
                    (x + dx, y + h - 1 - dy),
                    (x + w - 1 - dx, y + h - 1 - dy),
                ] {
                    let under = if outer < 100 || ground.is_none() {
                        unsafe { GetPixel(self.dc, px, py) }
                    } else {
                        edge
                    };
                    if under > 0x00ff_ffff {
                        // Outside what is being drawn.
                        continue;
                    }
                    let rim = mix(under, edge, outer);
                    let tint = mix(rim, ground.unwrap_or(under), inner);
                    unsafe {
                        SetPixelV(self.dc, px, py, tint);
                    }
                }
            }
        });
    }
    pub fn focus(&self, area: [i32; 4]) {
        if HIGH.get() {
            let [x, y, w, h] = area;
            let u = self.px(1);
            self.corners([x + u, y + u, w - 2 * u, h - 2 * u], kit().ground);
        }
        self.corners(area, kit().ink);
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
    pub(super) fn measure(&self, text: &str, size: i32, weight: i32) -> i32 {
        self.width(text, Face(size * 10, weight))
    }
    /// How wide a line of words is in a face, in device pixels.
    pub(super) fn width(&self, text: &str, words: Face) -> i32 {
        if text.is_empty() {
            return 0;
        }
        let mut bounds = Rect::default();
        unsafe {
            SelectObject(self.dc, face(words, self.dpi));
            DrawTextW(self.dc, wide(text).as_ptr(), -1, &mut bounds, 0xC20);
        }
        bounds.right
    }
    /// How tall a face's own line is.
    pub(super) fn height(&self, words: Face) -> i32 {
        let mut bounds = Rect::default();
        unsafe {
            SelectObject(self.dc, face(words, self.dpi));
            DrawTextW(self.dc, wide("Mg").as_ptr(), -1, &mut bounds, 0xC20);
        }
        bounds.bottom
    }
    pub fn text(&self, area: [i32; 4], text: &str, size: i32, weight: i32, c: Color, center: bool) {
        let words = Face(size.max(MIN_FONT) * 10, weight);
        self.write(
            area,
            text,
            words,
            c,
            if center { Align::Centre } else { Align::Left },
        );
    }
    /// One line of words standing in the middle of `area`'s height; cut with an ellipsis when it
    /// is too long.
    /// Selected words, letter on letter over the ones a field already drew.
    fn selected(&self, [x, y, wide, tall]: [i32; 4], text: &str, words: Face) {
        let units: Vec<u16> = text.encode_utf16().collect();
        let area = Rect {
            left: x,
            top: y,
            right: x + wide,
            bottom: y + tall,
        };
        unsafe {
            SelectObject(self.dc, face(words, self.dpi));
            SetBkMode(self.dc, 1);
            SetTextColor(self.dc, kit().ink);
            ExtTextOutW(
                self.dc,
                x,
                y,
                4,
                &area,
                units.as_ptr(),
                units.len() as u32,
                std::ptr::null(),
            );
        }
    }
    pub(super) fn write(&self, area: [i32; 4], text: &str, words: Face, c: Color, align: Align) {
        let [x, y, w, h] = area;
        if w <= 0 || h <= 0 || text.is_empty() {
            return;
        }
        let mut rect = Rect {
            left: x,
            top: y,
            right: x + w,
            bottom: y + h,
        };
        unsafe {
            SelectObject(self.dc, face(words, self.dpi));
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
            // Windows measures a line by its pen or by its ink; words that fit by either are whole.
            if self.width(text, words) > w {
                fit_text(&mut units, w, extent);
            }
            let align = match align {
                Align::Left => 0,
                Align::Centre => 1,
                Align::Right => 2,
            };
            DrawTextW(self.dc, units.as_ptr(), -1, &mut rect, 0x824 | align);
        }
    }
    /// A whole line of code from `x` on in the canvas's middle, however far it runs.
    pub(super) fn line(&self, x: i32, text: &str, words: Face, c: Color) {
        if text.is_empty() {
            return;
        }
        let mut rect = Rect {
            left: x,
            top: 0,
            right: x + 1,
            bottom: self.h,
        };
        unsafe {
            SelectObject(self.dc, face(words, self.dpi));
            SetBkMode(self.dc, 1);
            SetTextColor(self.dc, c);
            // No prefix, no clip, one line, in the middle.
            DrawTextW(self.dc, wide(text).as_ptr(), -1, &mut rect, 0x924);
        }
    }
    /// Words after words on one line, each in its own face and ink, from `x` on. Returns where
    /// the line ends.
    pub(super) fn run(&self, area: [i32; 4], parts: &[(&str, Face, Color)], gap: i32) -> i32 {
        let [mut x, y, w, h] = area;
        let end = x + w;
        for &(text, words, ink) in parts {
            if text.is_empty() || x >= end {
                continue;
            }
            let width = self.width(text, words).min(end - x);
            self.write([x, y, width + 1, h], text, words, ink, Align::Left);
            x += width + gap;
        }
        x - gap
    }
    /// A cross from corner to corner of a square, `u` thick, its edges softened.
    pub(super) fn cross(&self, x: i32, y: i32, size: i32, u: i32, ink: Color) {
        let ground = kit().ground;
        for i in 0..size {
            for (dx, dy) in [(i, i), (size - 1 - i, i)] {
                self.fill(x + dx, y + dy, u, 1, ink);
                self.fill(x + dx - 1, y + dy, 1, 1, mix(ground, ink, 45));
                self.fill(x + dx + u, y + dy, 1, 1, mix(ground, ink, 45));
            }
        }
    }
    /// A mark of a creature's or job's state, twelve across, its corner at `x`, `y`.
    pub(super) fn state(&self, state: &str, x: i32, y: i32, ink: Color) {
        // Its art keeps whole pixels, so between scales it stands a little over its place, evenly.
        let half = self.px(12) / 2;
        self.glyph(&status_mark(state), 12, x + half, y + half, ink);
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
    while end > 0 && matches!(units[end - 1], 0xd800..=0xdbff | 0x20 | 0x200d | ELLIPSIS) {
        end -= 1;
    }
    units.truncate(end);
    units.extend([ELLIPSIS, 0]);
}

fn control_text(w: Handle) -> String {
    let mut words = [0u16; 512];
    let n = unsafe { GetWindowTextW(w, words.as_mut_ptr(), 512) };
    String::from_utf16_lossy(&words[..n.max(0) as usize])
}

/// What the window itself paints: its ground, the seam's and panes' rules, the panel's ground
/// and the boxes round the fields and cards. The controls paint over it.
fn surface(w: Handle, dc: Handle) -> Option<isize> {
    let mut client = Rect::default();
    unsafe {
        if GetClientRect(w, &mut client) == 0 {
            return None;
        }
    }
    let target = Canvas {
        dc,
        dpi: unsafe { GetDpiForWindow(w) }.max(96) as i32,
        w: client.right,
        h: client.bottom,
    };
    let saved = unsafe { SaveDC(dc) };
    clip_drawn(&target, room::paint_surface);
    unsafe {
        RestoreDC(dc, saved);
    }
    Some(1)
}

pub(super) fn message(w: Handle, kind: u32, a: usize, b: isize) -> Option<isize> {
    match kind {
        0x14 if a != 0 => surface(w, a as Handle),
        0x2b if b != 0 => {
            let item = unsafe { &*(b as *const Item) };
            if !(2..=5).contains(&item.kind) {
                return None;
            }
            let id = item.id as i32;
            let dc = item.dc;
            let saved = unsafe { SaveDC(dc) };
            let canvas = Canvas {
                dc,
                dpi: unsafe { GetDpiForWindow(w) }.max(96) as i32,
                w: item.rect.right - item.rect.left,
                h: item.rect.bottom - item.rect.top,
            };
            if canvas.w > 0 && canvas.h > 0 {
                if item.kind == 2 {
                    list_row(&canvas, item);
                } else if id == SKY {
                    if !cover::hides_town(w) {
                        backdrop(w, &canvas);
                    }
                } else if id == COVER {
                    clip_drawn(&canvas, |c| cover::draw(w, c));
                } else {
                    let press = Press {
                        hot: room::hot(item.child),
                        pressed: shows_pressed(w, id, item.state & 1 != 0),
                        disabled: item.state & 4 != 0,
                        focused: keyboard_focus(item.child),
                    };
                    whole(&canvas, [0, 0], |c| {
                        if over_town(id) {
                            scene::sky_under_control(w, item.child, c);
                        } else {
                            c.fill(0, 0, c.w, c.h, ground(id));
                        }
                        control(w, c, id, item.child, press);
                    });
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
            let k = kit();
            let ink = match id {
                chat::NOTE => k.label,
                GATE_NAME => gate::name_ink().unwrap_or(k.prose),
                _ => k.prose,
            };
            let bg = ground(id);
            unsafe {
                SetBkColor(dc, bg);
                SetTextColor(dc, ink);
                SetDCBrushColor(dc, bg);
                Some(GetStockObject(18))
            }
        }
        _ => None,
    }
}

/// How a row of a list stands.
#[derive(Clone, Copy)]
pub(super) struct Row {
    pub index: usize,
    /// The listbox's own place in it, moved by the arrow keys.
    pub at: bool,
    pub hot: bool,
    pub focused: bool,
}

fn list_row(target: &Canvas, it: &Item) {
    let id = it.id as i32;
    if it.index == u32::MAX {
        return;
    }
    let row = Row {
        index: it.index as usize,
        at: it.state & 1 != 0,
        hot: room::hot_row(it.child, it.index),
        focused: keyboard_focus(it.child) && it.state & 1 != 0,
    };
    // Changed lines scroll sideways under their numbers, which stay: each row is drawn as wide as
    // the list and no wider.
    let slid = if id == DIFF {
        unsafe { GetScrollPos(it.child, 0) }
    } else {
        0
    };
    let mut view = Rect::default();
    unsafe { GetClientRect(it.child, &mut view) };
    let left = if id == DIFF { 0 } else { it.rect.left };
    let target = &Canvas {
        w: if id == DIFF { view.right } else { target.w },
        ..*target
    };
    if target.w <= 0 {
        return;
    }
    whole(target, [left, it.rect.top], |c| {
        c.fill(0, 0, c.w, c.h, ground(id));
        match id {
            LIST | HOME..=LAST_HOME => rail::draw_row(c, id, row),
            FILES | DIFF | LOG => panel::draw_row(c, id, row, slid),
            POP_LIST => picker::draw_row(c, row, view.bottom - it.rect.top),
            ANSWERS => cards::draw_choice(c, row),
            _ => {}
        }
    });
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

/// The controls that stand over the town, on the town's own pixels: the title bar's parts, the
/// town's names, tools and signs, and the seam at its foot.
pub(super) fn over_town(id: i32) -> bool {
    OVER_TOWN.contains(&id)
}
const OVER_TOWN: [i32; 26] = [
    HOME_MARK,
    GAUGE,
    GAUGE + 1,
    LAST_GAUGE,
    MINIMISE,
    MAXIMISE,
    SHUT,
    town::FIRST,
    town::FIRST + 1,
    town::LAST,
    town::BEFORE,
    town::AFTER,
    camera::LEFT,
    camera::RIGHT,
    camera::VIEW,
    camera::STYLE,
    camera::LIGHT,
    camera::MAP,
    SIGN,
    SIGN + 1,
    SIGN + 2,
    SIGN + 3,
    SIGN + 4,
    LAST_SIGN,
    SEAM,
    PLAN_CARD,
];

/// Draws `target` off screen and shows it at once at `at`, so the screen never holds it half
/// drawn: its ground filled but not yet its words.
fn whole(target: &Canvas, at: [i32; 2], draw: impl FnOnce(&Canvas)) {
    thread_local! {
        static BUFFER: RefCell<Option<BackBuffer>> = const { RefCell::new(None) };
    }
    BUFFER.with_borrow_mut(|slot| {
        if slot
            .as_ref()
            .is_none_or(|b| b.size.0 < target.w || b.size.1 < target.h)
        {
            let size = slot.as_ref().map_or((0, 0), |b| b.size);
            *slot = BackBuffer::new(&Canvas {
                w: target.w.max(size.0),
                h: target.h.max(size.1),
                ..*target
            });
        }
        let Some(buffer) = slot else {
            return;
        };
        unsafe {
            let saved = SaveDC(buffer.dc);
            draw(&Canvas {
                dc: buffer.dc,
                ..*target
            });
            RestoreDC(buffer.dc, saved);
            BitBlt(
                target.dc, at[0], at[1], target.w, target.h, buffer.dc, 0, 0, 0x00cc0020,
            );
        }
    });
}

/// Puts a box behind words that are drawn already on the window's ground: what is that ground
/// takes the box's, and the words stay.
pub(super) fn behind(c: &Canvas, area: [i32; 4]) {
    let well = kit().well;
    behind_with(c, area, well, well);
}
/// The same with a ground and an edge of its own. The part of it outside the canvas is left.
pub(super) fn behind_with(c: &Canvas, area: [i32; 4], ground: Color, edge: Color) {
    let k = kit();
    let top = area[1].max(-c.px(8));
    let foot = (area[1] + area[3]).min(c.h + c.px(8));
    let [x, y, w, h] = [area[0], top, area[2], foot - top];
    if HIGH.get() || w <= 0 || h <= 0 {
        return;
    }
    let size = Canvas { w, h, ..*c };
    let (Some(words), Some(boxed)) = (BackBuffer::new(&size), BackBuffer::new(&size)) else {
        return;
    };
    unsafe {
        for buffer in [&words, &boxed] {
            BitBlt(buffer.dc, 0, 0, w, h, c.dc, x, y, 0x00cc0020);
        }
        Canvas {
            dc: boxed.dc,
            ..size
        }
        .rounded([0, area[1] - y, w, area[3]], 2, Some(ground), edge);
        GdiTransparentBlt(boxed.dc, 0, 0, w, h, words.dc, 0, 0, w, h, k.ground);
        BitBlt(c.dc, x, y, w, h, boxed.dc, 0, 0, 0x00cc0020);
    }
}

/// Draws only the part of `target` that is being painted, off screen, and shows it at once.
fn clip_drawn(target: &Canvas, draw: impl FnOnce(&Canvas)) {
    let mut clip = Rect::default();
    let kind = unsafe { GetClipBox(target.dc, &mut clip) };
    if kind == 1 {
        return;
    }
    if kind == 0 {
        clip = Rect {
            left: 0,
            top: 0,
            right: target.w,
            bottom: target.h,
        };
    }
    let part = Canvas {
        w: clip.right - clip.left,
        h: clip.bottom - clip.top,
        ..*target
    };
    if part.w <= 0 || part.h <= 0 {
        return;
    }
    let Some(buffer) = BackBuffer::new(&part) else {
        return draw(target);
    };
    unsafe {
        SetViewportOrgEx(buffer.dc, -clip.left, -clip.top, std::ptr::null_mut());
        draw(&Canvas {
            dc: buffer.dc,
            ..*target
        });
        SetViewportOrgEx(buffer.dc, 0, 0, std::ptr::null_mut());
        BitBlt(
            target.dc, clip.left, clip.top, part.w, part.h, buffer.dc, 0, 0, 0x00cc0020,
        );
    }
}

/// The town and everything that stands over it, drawn in one pass, so nothing over the town ever
/// shows without the town under it or the town without what stands over it.
fn backdrop(w: Handle, target: &Canvas) {
    thread_local! {
        static BUFFER: RefCell<Option<BackBuffer>> = const { RefCell::new(None) };
    }
    BUFFER.with_borrow_mut(|slot| {
        // A town between two heights keeps the largest buffer it needed.
        let fresh = slot
            .as_ref()
            .is_none_or(|b| b.size.0 != target.w || b.size.1 < target.h);
        if fresh {
            *slot = BackBuffer::new(target);
        }
        let parts = frame::parts(w);
        let Some(buffer) = slot else {
            return scene::draw(target, &parts);
        };
        let mut clip = Rect::default();
        let kind = unsafe { GetClipBox(target.dc, &mut clip) };
        if kind == 1 {
            return;
        }
        let [x, y, width, height] = if fresh || kind == 0 {
            [0, 0, target.w, target.h]
        } else {
            [
                clip.left,
                clip.top,
                clip.right - clip.left,
                clip.bottom - clip.top,
            ]
        };
        let dc = buffer.dc;
        unsafe {
            let saved = SaveDC(dc);
            IntersectClipRect(dc, x, y, x + width, y + height);
            scene::draw(&Canvas { dc, ..*target }, &parts);
            let sky = GetDlgItem(w, SKY);
            if keyboard_focus(sky) {
                let c = Canvas { dc, ..*target };
                let u = c.px(3);
                c.focus([u, u, c.w - 2 * u, c.h - 2 * u]);
            }
            for id in OVER_TOWN {
                let area = frame::area_of(w, id);
                let apart = area.right <= x
                    || area.left >= x + width
                    || area.bottom <= y
                    || area.top >= y + height;
                if apart || area.right <= area.left {
                    continue;
                }
                let child = GetDlgItem(w, id);
                let button = !matches!(id, SEAM | PLAN_CARD);
                let down = button && SendMessageW(child, 0xf2, 0, 0) & 4 != 0;
                let level = SaveDC(dc);
                IntersectClipRect(dc, area.left, area.top, area.right, area.bottom);
                SetViewportOrgEx(dc, area.left, area.top, std::ptr::null_mut());
                let c = Canvas {
                    dc,
                    dpi: target.dpi,
                    w: area.right - area.left,
                    h: area.bottom - area.top,
                };
                control(
                    w,
                    &c,
                    id,
                    child,
                    Press {
                        hot: room::hot(child),
                        pressed: shows_pressed(w, id, down),
                        disabled: IsWindowEnabled(child) == 0,
                        focused: keyboard_focus(child),
                    },
                );
                RestoreDC(dc, level);
            }
            RestoreDC(dc, saved);
            BitBlt(target.dc, x, y, width, height, dc, x, y, 0x00cc0020);
        }
    });
}

/// A job's state as a mark twelve across. Each has its own shape, so none needs its colour.
fn status_mark(state: &str) -> [u16; 12] {
    match state {
        // The kit's plain tick.
        "delivered" => [
            0,
            0,
            0b000000000011,
            0b000000001111,
            0b000000011110,
            0b011000111100,
            0b011101111000,
            0b001111110000,
            0b000111100000,
            0b000011000000,
            0,
            0,
        ],
        // Words come back: a bubble.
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
        // A filled tile with the mark knocked out of it.
        "needs-you" => [
            0b001111111100,
            0b011111111110,
            0b111110011111,
            0b111110011111,
            0b111110011111,
            0b111110011111,
            0b111110011111,
            0b111111111111,
            0b111110011111,
            0b111110011111,
            0b011111111110,
            0b001111111100,
        ],
        "stopped" => [
            0,
            0b011111111110,
            0b011111111110,
            0b011000000110,
            0b011000000110,
            0b011000000110,
            0b011000000110,
            0b011000000110,
            0b011000000110,
            0b011111111110,
            0b011111111110,
            0,
        ],
        "paused" => [
            0,
            0,
            0b001110011100,
            0b001110011100,
            0b001110011100,
            0b001110011100,
            0b001110011100,
            0b001110011100,
            0b001110011100,
            0b001110011100,
            0,
            0,
        ],
        // Three steps climbing: at work.
        "working" => [
            0,
            0,
            0,
            0b000001110000,
            0b000001110000,
            0b000001110000,
            0,
            0b111000000111,
            0b111000000111,
            0b111000000111,
            0,
            0,
        ],
        // Nothing asked of it yet.
        _ => [
            0,
            0,
            0,
            0,
            0b000011110000,
            0b000010010000,
            0b000010010000,
            0b000011110000,
            0,
            0,
            0,
            0,
        ],
    }
}
/// The ink of a job's state.
pub(super) fn state_ink(k: &Kit, state: &str) -> Color {
    match state {
        "needs-you" => k.amber,
        "working" => k.work,
        "delivered" => k.done,
        "stopped" => k.cut,
        "replied" => k.glyph,
        _ => k.quiet,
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
    fn GetScrollPos(w: Handle, bar: i32) -> i32;
    fn GetDC(w: Handle) -> Handle;
    fn ReleaseDC(w: Handle, dc: Handle) -> i32;
}

pub(super) fn with_canvas<T>(w: Handle, dpi: i32, measure: impl FnOnce(&Canvas) -> T) -> Option<T> {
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
fn strip_label(c: &Canvas, ground: Color, id: i32, label: &str, ink: Color) {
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
    c.boxed(area, ground, mix(ground, kit().glyph, 60));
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

/// Lines of at most `cells` characters, broken at spaces and after path separators;
pub(super) fn code_wrap(text: &str, cells: usize) -> Vec<String> {
    let cells = cells.max(1);
    let chars: Vec<char> = text.chars().collect();
    let mut lines = Vec::new();
    let mut start = 0;
    while start < chars.len() {
        if chars.len() - start <= cells {
            lines.push(chars[start..].iter().collect());
            break;
        }
        let window = &chars[start..=start + cells];
        let cut = (1..=cells)
            .rev()
            .find(|&i| window[i] == ' ' || matches!(window[i - 1], '/' | '\\'));
        let (end, next) = match cut {
            Some(i) if window[i] == ' ' => (i, i + 1),
            Some(i) => (i, i),
            None => (cells, cells),
        };
        lines.push(chars[start..start + end].iter().collect());
        start += next;
    }
    lines
}

/// However quick the click, a press shows at least this long.
const PRESS_MS: u128 = 90;
pub(super) const PRESS_TIMER: usize = 6;
thread_local! {
    static PRESSES: RefCell<HashMap<i32, std::time::Instant>> = RefCell::new(HashMap::new());
}

/// A button went down under the pointer: it shows pressed from this moment.
pub(super) fn press(id: i32) {
    PRESSES.with_borrow_mut(|presses| {
        presses.insert(id, std::time::Instant::now());
    });
}

/// Whether button `id` shows pressed: while it is down, and after a quick release until the press
/// has shown for `PRESS_MS`, when a timer on `w` has it painted again.
fn shows_pressed(w: Handle, id: i32, down: bool) -> bool {
    PRESSES.with_borrow_mut(|presses| {
        let Some(at) = presses.get(&id) else {
            return down;
        };
        let shown = at.elapsed().as_millis();
        if down || shown < PRESS_MS {
            if !down {
                let left = (PRESS_MS - shown) as u32 + 1;
                unsafe {
                    super::SetTimer(w, PRESS_TIMER, left, 0);
                }
            }
            return true;
        }
        presses.remove(&id);
        false
    })
}

/// The buttons whose quick press has now shown long enough.
pub(super) fn lapsed_presses() -> Vec<i32> {
    PRESSES.with_borrow(|presses| {
        presses
            .iter()
            .filter(|(_, at)| at.elapsed().as_millis() >= PRESS_MS)
            .map(|(&id, _)| id)
            .collect()
    })
}
/// Draws a control on the ground already under it.
fn control(w: Handle, c: &Canvas, id: i32, child: Handle, press: Press) {
    let k = kit();
    let Press {
        hot,
        pressed,
        disabled,
        focused,
    } = press;
    let name = || control_text(child);
    match id {
        HOME_MARK => frame::draw_mark(c, press),
        GAUGE..=LAST_GAUGE => return frame::draw_gauge(c, (id - GAUGE) as usize, press),
        PLAN_CARD => return plans::draw(c),
        MINIMISE..=SHUT => return frame::draw(w, c, id),
        SEAM => return seam::draw(w, c, press),
        SIGN..=LAST_SIGN => return signs::draw(c, (id - SIGN) as usize, press),
        town::FIRST..=town::LAST => {
            if pressed || hot {
                c.focus(c.full());
            }
            scene::chip(c, (id - town::FIRST) as usize);
        }
        camera::FLAT..=camera::VIEW | town::BEFORE | town::AFTER => {
            let active = scene::selected(id);
            let ink = if hot || focused || active {
                k.ink
            } else {
                k.glyph
            };
            let inset = c.px(3);
            let face = [inset, inset, c.w - 2 * inset, c.h - 2 * inset];
            // The tools stand over the sky and its clouds: each has a plate to read on.
            let fill = if pressed {
                k.well
            } else if hot || active {
                k.on
            } else {
                mix(k.ground, k.well, 60)
            };
            let edge = if active || hot { k.edge_hi } else { k.empty };
            c.boxed(face, fill, edge);
            strip_label(c, fill, id, &name(), ink);
        }
        HEAD => return panel::draw_head(c),
        PLACE => return panel::draw_place(c, press),
        OPEN => return panel::draw_open(c, press),
        CHANGES => return panel::draw_changes(c, press),
        TAB_CHANGES | TAB_LOG => return panel::draw_tab(c, id, press),
        PANEL_SHUT => return panel::draw_shut(c, press),
        EDGE => return panel::draw_edge(w, c, press),
        HOME_HEAD..=LAST_HOME_HEAD => return rail::draw_heading(c, (id - HOME_HEAD) as usize),
        PANE_JOBS..=PANE_SIDE => return panel::draw_switch(c, id, press),
        PICK..=LAST_PICK => return picker::draw_pick(c, (id - PICK) as usize, press),
        POP => return picker::draw_box(c),
        FIGURE => return scene::draw_figure(c),
        chat::SEND => return picker::draw_send(c, press),
        chat::REVIEW => return cards::draw_request(c, press),
        QUESTION => return cards::draw_question(c),
        chat::ASK..=chat::LAST_ASK => return cards::draw_answer(c, id, press),
        GATE => return gate::draw(c),
        GATE_ANSWER..=LAST_GATE_ANSWER => return gate::draw_answer(c, id, press),
        chat::TRANSCRIPT => c.write(c.full(), &name(), HEAD_TITLE, k.ink, Align::Left),
        chat::CANCEL => {
            return kit_button(
                c,
                c.full(),
                BACK.0,
                BACK.1,
                Role::Secondary,
                Align::Right,
                press,
            );
        }
        REFRESH => {
            return kit_button(
                c,
                c.full(),
                RETRY.0,
                RETRY.1,
                Role::Secondary,
                Align::Right,
                press,
            );
        }
        NEW => return rail::draw_new(c, press),
        PICTURES => return pictures::draw_strip(c, press),
        ADD => return pictures::draw_add(c, press),
        LATER => return picker::draw_other_way(c, press),
        REPLY => {
            return kit_button(
                c,
                c.full(),
                &name(),
                "",
                Role::Secondary,
                Align::Left,
                press,
            );
        }
        _ => {}
    }
    let _ = disabled;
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
        assert_eq!(fit("asks to run bun test", 19), "asks to run bun te…");
        assert_eq!(fit("asks to run bun test", 17), "asks to run bun…");
        assert_eq!(code_wrap("bun test", 6), ["bun", "test"]);
        assert_eq!(code_wrap("read 庭/a", 5), ["read", "庭/a"]);
        assert_eq!(fit("🌿a🌿bc", 5), "🌿a…");
        assert_eq!(fit("🌿a🌿bc", 6), "🌿a🌿…");
    }

    #[test]
    fn requests_are_never_cut_and_wrap_at_spaces_and_path_separators() {
        let path = "a/long/path/to/庭/invite.md";
        let lines = code_wrap(path, 12);
        assert_eq!(lines, ["a/long/path/", "to/庭/", "invite.md"]);
        assert_eq!(lines.concat(), path);
        assert_eq!(
            code_wrap("C:\\garden\\invite.md", 10),
            ["C:\\garden\\", "invite.md"]
        );
        let command = "bun test && echo done";
        assert_eq!(code_wrap(command, 12), ["bun test &&", "echo done"]);
        assert_eq!(code_wrap("invitation.md", 13), ["invitation.md"]);
        assert_eq!(code_wrap("abcdefgh", 3), ["abc", "def", "gh"]);
        for cells in [5, 9, 17, 40] {
            let long =
                "bun test garden/paths/reservations-1.test.ts garden/paths/reservations-2.test.ts";
            let lines = code_wrap(long, cells);
            assert!(lines.iter().all(|line| line.chars().count() <= cells));
            assert_eq!(lines.join(" ").replace(' ', ""), long.replace(' ', ""));
        }
    }
}

#[cfg(test)]
mod contrast_tests {
    use super::*;

    #[test]
    fn a_round_corner_is_even_both_ways_and_hard_in_high_contrast() {
        for (r, u) in [(3, 1), (4, 1), (6, 2), (8, 2)] {
            for whole in [false, true] {
                let shares = corner(r, u, whole);
                assert_eq!(shares.len(), (r * r) as usize);
                let at = |x: i32, y: i32| shares[(y * r + x) as usize];
                for y in 0..r {
                    for x in 0..r {
                        let [within, filled] = at(x, y);
                        assert_eq!(at(x, y), at(y, x), "the same from either side");
                        assert!(filled <= within && within <= 100);
                        assert!(!whole || within % 100 == 0 && filled % 100 == 0);
                        // Further in is never less of the box.
                        assert!(x == 0 || at(x - 1, y)[0] <= within);
                    }
                }
                // The very corner is cut, and by the corner's end the box is whole again.
                assert!(at(0, 0)[0] < 50);
                assert_eq!(at(r - 1, r - 1), [100, 100]);
                assert!(
                    at(r - 1, 0)[0] >= 90 && at(r - 1, 0)[1] < 50,
                    "its edge runs on"
                );
            }
        }
    }

    #[test]
    fn marks_remain_distinct_without_colour() {
        let states = [
            "needs-you",
            "working",
            "delivered",
            "replied",
            "stopped",
            "paused",
            "idle",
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
    }

    #[test]
    fn by_day_every_part_of_the_window_shares_one_pale_ground_and_reads_on_it() {
        let light = |c: Color| {
            let part = |shift: u32| {
                let v = f64::from((c >> shift) & 0xff) / 255.;
                if v <= 0.04045 {
                    v / 12.92
                } else {
                    ((v + 0.055) / 1.055).powf(2.4)
                }
            };
            0.2126 * part(0) + 0.7152 * part(8) + 0.0722 * part(16)
        };
        let contrast = |a: Color, b: Color| {
            let (a, b) = (light(a), light(b));
            (a.max(b) + 0.05) / (a.min(b) + 0.05)
        };
        for (day, town) in [(true, rgb(0xe9ebf3)), (false, rgb(0x191b30))] {
            DAYLIGHT.set(day);
            let k = kit();
            DAYLIGHT.set(false);
            // The town, the title bar over it and the work under it stand on one ground: the one
            // the reader draws the town for.
            assert_eq!(k.ground, town);
            for (ink, ground, least) in [
                (k.prose, k.ground, 7.),
                (k.ink, k.on, 7.),
                (k.glyph, k.raise, 4.5),
                (k.label, k.ground, 4.5),
                (k.code, k.added, 4.5),
                (k.code, k.removed, 4.5),
                (k.done, k.panel, 4.5),
                (k.cut, k.panel, 4.5),
                (k.amber, k.ground, 4.5),
                (k.quiet, k.ground, 3.9),
                (k.champagne_ink, k.champagne, 7.),
            ] {
                assert!(
                    contrast(ink, ground) >= least,
                    "day {day}: {ink:06x} on {ground:06x} is {:.2}",
                    contrast(ink, ground)
                );
            }
        }
        assert_eq!(rgb(0x2b3150), 0x50_31_2b);
    }

    #[test]
    fn a_scrolled_conversation_fades_at_the_top_and_an_unfinished_one_at_the_bottom() {
        // [size, mask, min, max, page, position, track]
        let view = |max, page, position| [28, 7, 0, max, page, position, 0];
        assert_eq!(fields::faded_ends(view(999, 300, 0), true), [false, true]);
        assert_eq!(fields::faded_ends(view(999, 300, 40), true), [true, true]);
        assert_eq!(fields::faded_ends(view(999, 300, 700), true), [true, false]);
        assert_eq!(fields::faded_ends(view(200, 300, 0), true), [false, false]);
        // The feed's top never fades; its range ends one past its last row.
        assert_eq!(fields::faded_ends(view(9, 4, 3), false), [false, true]);
        assert_eq!(fields::faded_ends(view(9, 4, 6), false), [false, false]);
        assert_eq!(fields::faded_ends(view(9, 0, 3), true), [false, false]);
        assert_eq!(fields::TOP_FADE, 16);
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
