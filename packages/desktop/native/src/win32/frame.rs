//! The window's own title bar. The client area runs to the window's top edge and the town's sky
//! with it; 32 logical pixels of it answer as the caption, so Windows still moves, snaps, sizes
//! and closes the window, and shows its menu, as it does for any other.

use super::*;
use paint::Canvas;

/// The title bar's height in logical pixels.
pub(super) const BAR: i32 = 32;
const CLIENT: isize = 1;
const CAPTION: isize = 2;
const TOP: isize = 12;
const TOP_LEFT: isize = 13;
const TOP_RIGHT: isize = 14;
const THROUGH: isize = -1;
const NC_MOUSE_MOVE: u32 = 0xa0;
const NC_DOWN: u32 = 0xa1;
const NC_UP: u32 = 0xa2;
const NC_DOUBLE: u32 = 0xa3;
const NC_RIGHT_UP: u32 = 0xa5;
const NC_LEAVE: u32 = 0x2a2;
const SYSTEM_COMMAND: u32 = 0x112;

thread_local! {
    /// The caption button under the pointer, and the one held down.
    static HOT: Cell<i32> = const { Cell::new(0) };
    static HELD: Cell<i32> = const { Cell::new(0) };
}

/// What Windows calls each of the caption's buttons when it asks what a point lies on. Naming the
/// maximise button is what brings its snap layouts.
fn part_of(id: i32) -> isize {
    match id {
        MINIMISE => 8,
        MAXIMISE => 9,
        _ => 20,
    }
}
fn button_of(part: usize) -> Option<i32> {
    [MINIMISE, MAXIMISE, SHUT]
        .into_iter()
        .find(|&id| part_of(id) == part as isize)
}

pub(super) fn hot(id: i32) -> bool {
    HOT.get() == id
}
pub(super) fn held(id: i32) -> bool {
    HELD.get() == id && HOT.get() == id
}

pub(super) fn zoomed(w: Handle) -> bool {
    unsafe { IsZoomed(w) != 0 }
}

pub(super) fn install(window: &Window) {
    unsafe {
        for id in [MINIMISE, MAXIMISE, SHUT, SKY] {
            SetWindowSubclass(window.child(id), through, id as usize, 0);
        }
        // The frame is asked for again now that this window answers for it.
        SetWindowPos(window.0, 0, 0, 0, 0, 0, 0x37);
    }
}

/// The caption's buttons, and the sky as far down as the title bar reaches, leave the pointer to
/// the window, so Windows sees its own caption there.
unsafe extern "system" fn through(
    child: Handle,
    msg: u32,
    a: usize,
    b: isize,
    id: usize,
    _: usize,
) -> isize {
    if msg == 0x84 {
        if id as i32 != SKY {
            return THROUGH;
        }
        let mut r = Rect::default();
        unsafe { GetWindowRect(child, &mut r) };
        let dpi = unsafe { GetDpiForWindow(child) }.max(96) as i32;
        if ((b >> 16) as i16 as i32) < r.top + (BAR * dpi + 48) / 96 {
            return THROUGH;
        }
    }
    unsafe { DefSubclassProc(child, msg, a, b) }
}

/// How thick the edge a window is sized by is at this density.
fn edge(dpi: u32) -> i32 {
    unsafe { GetSystemMetricsForDpi(33, dpi) + GetSystemMetricsForDpi(92, dpi) }
}

/// The client's top: the window's own top edge, except that a maximised window hangs its sizing
/// edge outside its screen, so the client starts below that much.
fn client_top(window_top: i32, zoomed: bool, edge: i32) -> i32 {
    window_top + if zoomed { edge } else { 0 }
}

/// What a point of the title bar is to Windows. `at` is the point and `size` the client's size,
/// in device pixels; `buttons` the caption buttons' areas.
fn part_at(
    at: [i32; 2],
    size: [i32; 2],
    bar: i32,
    edge: i32,
    zoomed: bool,
    buttons: &[(i32, Rect)],
) -> isize {
    let [x, y] = at;
    if y < 0 || y >= size[1] || x < 0 || x >= size[0] {
        return CLIENT;
    }
    if let Some((id, _)) = buttons
        .iter()
        .find(|(_, r)| x >= r.left && x < r.right && y >= r.top && y < r.bottom)
    {
        return part_of(*id);
    }
    if !zoomed && y < edge {
        return if x < 2 * edge {
            TOP_LEFT
        } else if x >= size[0] - 2 * edge {
            TOP_RIGHT
        } else {
            TOP
        };
    }
    if y < bar { CAPTION } else { CLIENT }
}

/// The answer to a message about the window's frame, or None when Windows answers as usual.
pub(super) fn message(w: Handle, kind: u32, a: usize, b: isize) -> Option<isize> {
    match kind {
        0x83 if a != 0 && b != 0 => {
            let client = unsafe { &mut *(b as *mut Rect) };
            let top = client.top;
            unsafe { DefWindowProcW(w, kind, a, b) };
            let zoomed = zoomed(w);
            client.top = client_top(top, zoomed, edge(unsafe { display_dpi(w) }));
            if zoomed {
                spare_hidden_taskbar(w, client);
            }
            Some(0)
        }
        // Without a caption of Windows' own there is none to draw as it gains or loses the front.
        0x86 => {
            unsafe {
                InvalidateRect(GetDlgItem(w, SKY), &title_area(w), 0);
            }
            Some(unsafe { DefWindowProcW(w, kind, a, -1) })
        }
        0x84 => {
            let usual = unsafe { DefWindowProcW(w, kind, a, b) };
            if usual != CLIENT {
                return Some(usual);
            }
            let mut at = [b as i16 as i32, (b >> 16) as i16 as i32];
            let mut client = Rect::default();
            let dpi = unsafe { GetDpiForWindow(w) }.max(96) as i32;
            unsafe {
                room::ScreenToClient(w, at.as_mut_ptr().cast());
                GetClientRect(w, &mut client);
            }
            let buttons = [MINIMISE, MAXIMISE, SHUT].map(|id| (id, area_of(w, id)));
            Some(part_at(
                at,
                [client.right, client.bottom],
                (BAR * dpi + 48) / 96,
                edge(unsafe { display_dpi(w) }),
                zoomed(w),
                &buttons,
            ))
        }
        NC_MOUSE_MOVE => {
            let over = button_of(a).unwrap_or(0);
            if over != 0 {
                unsafe {
                    TrackMouseEvent(&mut Track {
                        size: size_of::<Track>() as u32,
                        flags: 0x12,
                        child: w,
                        time: 0,
                    });
                }
            }
            hover(w, over);
            (over != 0).then_some(0)
        }
        NC_LEAVE => {
            HELD.set(0);
            hover(w, 0);
            None
        }
        NC_DOWN | NC_DOUBLE if button_of(a).is_some() => {
            HELD.set(button_of(a).unwrap_or(0));
            repaint(w, HELD.get());
            Some(0)
        }
        NC_UP if button_of(a).is_some() => {
            let id = button_of(a).unwrap_or(0);
            if HELD.replace(0) == id {
                act(w, id);
            }
            repaint(w, id);
            Some(0)
        }
        NC_RIGHT_UP if a as isize == CAPTION => {
            menu(w, b as i16 as i32, (b >> 16) as i16 as i32);
            Some(0)
        }
        _ => None,
    }
}

/// A hidden taskbar slides out only over a window that leaves it a row of the screen.
fn spare_hidden_taskbar(w: Handle, client: &mut Rect) {
    const GET_AUTO_HIDE_BAR: u32 = 0xb;
    let mut monitor = Monitor {
        size: size_of::<Monitor>() as u32,
        ..Default::default()
    };
    unsafe {
        if GetMonitorInfoW(MonitorFromWindow(w, 2), &mut monitor) == 0 {
            return;
        }
        for side in 0..4u32 {
            let mut bar = AppBar {
                size: size_of::<AppBar>() as u32,
                edge: side,
                rect: monitor.screen,
                ..Default::default()
            };
            if SHAppBarMessage(GET_AUTO_HIDE_BAR, &mut bar) == 0 {
                continue;
            }
            match side {
                0 => client.left += 2,
                1 => client.top += 2,
                2 => client.right -= 2,
                _ => client.bottom -= 2,
            }
        }
    }
}

fn hover(w: Handle, id: i32) {
    let old = HOT.replace(id);
    if old != id {
        repaint(w, old);
        repaint(w, id);
    }
}

fn repaint(w: Handle, id: i32) {
    if id != 0 {
        unsafe { InvalidateRect(GetDlgItem(w, id), std::ptr::null(), 0) };
    }
}

fn title_area(w: Handle) -> Rect {
    let dpi = unsafe { GetDpiForWindow(w) }.max(96) as i32;
    Rect {
        left: 0,
        top: 0,
        right: i32::MAX,
        bottom: (BAR * dpi + 48) / 96,
    }
}

/// A child's area in the window's client pixels; nothing for one that is not shown.
pub(super) fn area_of(w: Handle, id: i32) -> Rect {
    let mut r = Rect::default();
    if !town::shown(w, id) {
        return r;
    }
    unsafe {
        let mut at = [0i32; 2];
        ClientToScreen(w, at.as_mut_ptr());
        GetWindowRect(GetDlgItem(w, id), &mut r);
        r.left -= at[0];
        r.right -= at[0];
        r.top -= at[1];
        r.bottom -= at[1];
    }
    r
}

/// The parts of the title bar that hold words and marks, as spans across the window in device
/// pixels: the house and the window's name at the left, and from the first gauge that shows to the
/// last button at the right. The town keeps its sky behind them (scene.rs, `veil`).
pub(super) fn parts(w: Handle) -> Vec<[i32; 2]> {
    let shown = |id: i32| {
        let area = area_of(w, id);
        (area.right > area.left).then_some([area.left, area.right])
    };
    let right: Vec<[i32; 2]> = (GAUGE..=LAST_GAUGE)
        .chain(MINIMISE..=SHUT)
        .filter_map(shown)
        .collect();
    spans(shown(HOME_MARK), &right)
}
/// The name's span from the window's edge, and one span over all that stands at the right.
fn spans(name: Option<[i32; 2]>, right: &[[i32; 2]]) -> Vec<[i32; 2]> {
    let mut spans: Vec<[i32; 2]> = name.map(|[_, end]| [0, end]).into_iter().collect();
    if let Some(from) = right.iter().map(|span| span[0]).min() {
        let to = right.iter().map(|span| span[1]).max().unwrap_or(from);
        spans.push([from, to]);
    }
    spans
}

/// The caption button's act, as Windows' own would ask for it.
pub(super) fn act(w: Handle, id: i32) {
    let command = match id {
        MINIMISE => 0xf020,
        MAXIMISE if zoomed(w) => 0xf120,
        MAXIMISE => 0xf030,
        _ => 0xf060,
    };
    unsafe {
        PostMessageW(w, SYSTEM_COMMAND, command, 0);
    }
}

/// The window's menu, as a right press on any title bar brings it.
fn menu(w: Handle, x: i32, y: i32) {
    unsafe {
        let menu = GetSystemMenu(w, 0);
        if menu == 0 {
            return;
        }
        let zoomed = zoomed(w);
        for (item, on) in [
            (0xf120, zoomed),
            (0xf010, !zoomed),
            (0xf000, !zoomed),
            (0xf020, true),
            (0xf030, !zoomed),
            (0xf060, true),
        ] {
            EnableMenuItem(menu, item, u32::from(!on));
        }
        SetMenuDefaultItem(menu, 0xf060, 0);
        let chosen = TrackPopupMenu(menu, 0x102, x, y, 0, w, std::ptr::null());
        if chosen != 0 {
            PostMessageW(w, SYSTEM_COMMAND, chosen as usize, 0);
        }
    }
}

/// A right press on a gauge is one on the title bar it stands in: it brings the window's menu.
pub(super) fn pass_on(w: Handle, msg: &mut Message) {
    let to = match msg.kind {
        0x205 => NC_RIGHT_UP,
        _ => return,
    };
    let id = unsafe { GetDlgCtrlID(msg.hwnd) };
    if msg.hwnd == w || !(GAUGE..=LAST_GAUGE).contains(&id) {
        return;
    }
    let mut at = [msg.l as i16 as i32, (msg.l >> 16) as i16 as i32];
    unsafe { ClientToScreen(msg.hwnd, at.as_mut_ptr()) };
    msg.hwnd = w;
    msg.kind = to;
    msg.w = CAPTION as usize;
    msg.l = ((at[0] & 0xffff) | (at[1] << 16)) as isize;
}

/// The house mark and the name, over the sky; a press goes home.
pub(super) fn draw_mark(c: &Canvas, press: paint::Press) {
    let k = paint::kit();
    let ink = if press.hot || press.focused {
        k.ink
    } else {
        k.caption
    };
    const HOUSE: [u16; 11] = [96, 240, 504, 1020, 2046, 4095, 2046, 2046, 2046, 2046, 2046];
    const DOOR: [u16; 11] = [0, 0, 0, 0, 0, 0, 1020, 924, 924, 924, 0];
    let middle = c.px(8) + 12 * c.px(1) / 2;
    c.glyph(&HOUSE, 12, middle, c.h / 2, k.mark);
    c.glyph(&DOOR, 12, middle, c.h / 2, k.well);
    let left = c.px(8 + 12 + 8);
    c.write(
        [left, 0, c.w - left, c.h],
        "Stead",
        paint::CAPTION,
        ink,
        paint::Align::Left,
    );
}

thread_local! {
    static PLANS: RefCell<Vec<Plan>> = const { RefCell::new(Vec::new()) };
}
/// A gauge's ten blocks: nine wide and eight high, a pixel apart.
const BLOCK: [i32; 2] = [9, 8];
const GAUGE_GAP: i32 = 7;
/// How wide the ten are together, each a whole number of pixels as it is drawn.
pub(super) fn blocks(dpi: i32) -> i32 {
    let px = |n: i32| (n * dpi + 48) / 96;
    10 * (px(BLOCK[0]) + px(1)) - px(1)
}

pub(super) fn gauge_width(c: &Canvas, i: usize) -> i32 {
    PLANS.with_borrow(|plans| {
        plans.get(i).map_or(0, |plan| {
            c.width(&plan.name, paint::SMALL)
                + c.width(&format!("{}%", plan.percent), paint::SMALL)
                + blocks(c.dpi)
                + 2 * c.px(GAUGE_GAP)
                + c.px(1)
        })
    })
}
/// How many of the ten show a share used: at least one once any is, and all only at the end.
fn lit(percent: i32) -> i32 {
    ((percent + 5) / 10).clamp(i32::from(percent > 0), 10)
}
/// The ten blocks from `x` on, in the middle of a line that begins at `y`; amber once little is
/// left.
pub(super) fn draw_blocks(c: &Canvas, [x, y, line]: [i32; 3], percent: i32, amber: bool) {
    let k = paint::kit();
    let [wide, tall] = BLOCK.map(|n| c.px(n));
    for block in 0..10 {
        let ink = match block < lit(percent) {
            true if amber => k.amber,
            true => k.full,
            false => k.empty,
        };
        let x = x + block * (wide + c.px(1));
        c.fill(x, y + (line - tall) / 2, wide, tall, ink);
    }
}
/// A plan as the reader last told of it, by its place among the gauges.
pub(super) fn plan<T>(i: usize, read: impl FnOnce(&Plan) -> T) -> Option<T> {
    PLANS.with_borrow(|plans| plans.get(i).map(read))
}
/// How much of a plan is used: its name, ten blocks and the share.
pub(super) fn draw_gauge(c: &Canvas, i: usize, press: paint::Press) {
    PLANS.with_borrow(|plans| {
        let Some(plan) = plans.get(i) else {
            return;
        };
        let k = paint::kit();
        let gap = c.px(GAUGE_GAP);
        let name = c.width(&plan.name, paint::SMALL);
        let words = if press.hot || press.focused {
            k.ink
        } else {
            k.label
        };
        c.write(
            [0, 0, name + 1, c.h],
            &plan.name,
            paint::SMALL,
            words,
            paint::Align::Left,
        );
        draw_blocks(c, [name + gap, 0, c.h], plan.percent, plan.amber);
        let x = name + 2 * gap + blocks(c.dpi);
        let share = format!("{}%", plan.percent);
        c.write(
            [x, 0, c.w - x, c.h],
            &share,
            paint::SMALL,
            words,
            paint::Align::Left,
        );
        if press.focused {
            let inset = c.px(6);
            c.focus([0, inset, c.w, c.h - 2 * inset]);
        }
    });
}
pub(super) const GAUGE_ACT: &str = "Show each limit  Ctrl+U";
/// A gauge's tip: when its plan starts again, and what a press shows.
pub(super) fn gauge_tip(i: usize) -> Option<String> {
    plan(i, |plan| match plan.resets.as_str() {
        "" => GAUGE_ACT.to_owned(),
        resets => format!("{resets}. {GAUGE_ACT}"),
    })
}

impl App {
    pub(super) fn show_gauges(&mut self) {
        for (i, plan) in self.plans.iter().take(3).enumerate() {
            let reset = if plan.resets.is_empty() {
                String::new()
            } else {
                format!(". {}", plan.resets)
            };
            self.window.say(
                GAUGE + i as i32,
                &format!("{}, {}% used{reset}", plan.name, plan.percent),
            );
        }
        PLANS.set(self.plans.clone());
        self.refresh_plan();
        self.compose();
        self.window.repaint(&[SKY]);
    }
    /// The gauge a narrow window shows: that of the open job's agent. The town keeps its sky
    /// behind it as behind every part of the title bar, so it shows wherever it has room.
    pub(super) fn own_gauge(&self) -> Option<i32> {
        let agent = self.chat.agent()?;
        let i = self.plans.iter().position(|plan| plan.name == agent)?;
        Some(i as i32)
    }
}

/// Minimise, maximise or restore, and close: the usual shapes, ten logical pixels across.
pub(super) fn draw(w: Handle, c: &Canvas, id: i32) {
    let k = paint::kit();
    let (over, down) = (hot(id), held(id));
    if over {
        let fill = match (id, down) {
            (SHUT, false) => k.close,
            (SHUT, true) => paint::mix(k.close, k.ground, 30),
            (_, false) => k.on,
            (_, true) => k.edge,
        };
        c.fill(0, 0, c.w, c.h, fill);
    }
    let ink = if over && id == SHUT {
        k.close_ink
    } else if over {
        k.ink
    } else {
        k.caption
    };
    let u = c.px(1).max(1);
    let size = c.px(10);
    // Where Windows stands them: in the middle of a wide button, and of a narrow one.
    let x = if c.w < c.px(44) { c.px(13) } else { c.px(18) };
    let y = (c.h - size) / 2;
    let square = |x: i32, y: i32, size: i32| {
        c.fill(x, y, size, u, ink);
        c.fill(x, y + size - u, size, u, ink);
        c.fill(x, y, u, size, ink);
        c.fill(x + size - u, y, u, size, ink);
    };
    match id {
        MINIMISE => c.fill(x, y + size / 2, size, u, ink),
        MAXIMISE if zoomed(w) => {
            // The window behind shows its top and right past the one in front.
            let step = 2 * u;
            square(x, y + step, size - step);
            c.fill(x + step, y, size - step, u, ink);
            c.fill(x + size - u, y, u, size - step, ink);
        }
        MAXIMISE => square(x, y, size),
        _ => c.cross(x, y, size, u, ink),
    }
}

#[repr(C)]
#[derive(Default)]
struct AppBar {
    size: u32,
    window: Handle,
    callback: u32,
    edge: u32,
    rect: Rect,
    data: isize,
}
#[repr(C)]
struct Track {
    size: u32,
    flags: u32,
    child: Handle,
    time: u32,
}
type Subclass = unsafe extern "system" fn(Handle, u32, usize, isize, usize, usize) -> isize;
#[link(name = "comctl32")]
unsafe extern "system" {
    fn SetWindowSubclass(w: Handle, callback: Subclass, id: usize, data: usize) -> i32;
    fn DefSubclassProc(w: Handle, msg: u32, a: usize, b: isize) -> isize;
}
#[link(name = "shell32")]
unsafe extern "system" {
    fn SHAppBarMessage(message: u32, bar: *mut AppBar) -> usize;
}
#[link(name = "user32")]
unsafe extern "system" {
    fn DefWindowProcW(w: Handle, msg: u32, a: usize, b: isize) -> isize;
    fn IsZoomed(w: Handle) -> i32;
    fn GetSystemMetricsForDpi(index: i32, dpi: u32) -> i32;
    fn ClientToScreen(w: Handle, point: *mut i32) -> i32;
    fn TrackMouseEvent(event: *mut Track) -> i32;
    fn GetSystemMenu(w: Handle, revert: i32) -> Handle;
    fn EnableMenuItem(menu: Handle, item: u32, state: u32) -> i32;
    fn SetMenuDefaultItem(menu: Handle, item: u32, by_position: u32) -> i32;
    fn TrackPopupMenu(
        menu: Handle,
        flags: u32,
        x: i32,
        y: i32,
        reserved: i32,
        owner: Handle,
        rect: *const Rect,
    ) -> i32;
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(x: i32, y: i32, zoomed: bool) -> isize {
        let area = |left, right| Rect {
            left,
            top: 0,
            right,
            bottom: 32,
        };
        let buttons = [
            (MINIMISE, area(1136, 1182)),
            (MAXIMISE, area(1182, 1228)),
            (SHUT, area(1228, 1280)),
        ];
        part_at([x, y], [1280, 750], 32, 8, zoomed, &buttons)
    }

    #[test]
    fn any_use_lights_a_block_and_only_a_plan_nearly_gone_lights_them_all() {
        assert_eq!(
            [0, 1, 4, 14, 15, 46, 94, 95, 100].map(lit),
            [0, 1, 1, 1, 2, 5, 9, 10, 10]
        );
    }

    #[test]
    fn a_gauge_is_as_wide_as_its_ten_blocks_are_drawn_at_every_scale() {
        assert_eq!([96, 144, 168, 192].map(blocks), [99, 158, 178, 198]);
    }

    #[test]
    fn the_title_bar_answers_as_a_caption_with_its_buttons_and_its_sizing_edge() {
        // The maximise button names itself, so Windows offers its snap layouts there.
        assert_eq!([at(1150, 12, false), at(1200, 2, false)], [8, 9]);
        assert_eq!(at(1279, 0, false), 20);
        assert_eq!(at(600, 12, false), CAPTION);
        assert_eq!(at(600, 32, false), CLIENT);
        // The top edge sizes the window, its corners both ways.
        assert_eq!(at(600, 3, false), TOP);
        assert_eq!(at(3, 3, false), TOP_LEFT);
        assert_eq!(at(1100, 7, false), TOP);
        // A maximised window has no edge to size it by: the top row takes hold of it.
        assert_eq!(at(600, 0, true), CAPTION);
        assert_eq!(at(1200, 0, true), 9);
        assert_eq!(at(600, -1, true), CLIENT);
    }

    #[test]
    fn a_maximised_window_starts_below_the_edge_it_hangs_outside_its_screen() {
        assert_eq!(client_top(100, false, 8), 100);
        for (window, edge) in [(-8, 8), (-11, 11), (-14, 14), (-16, 16)] {
            assert_eq!(client_top(window, true, edge), 0);
        }
    }

    #[test]
    fn the_town_keeps_its_sky_behind_the_name_and_from_the_first_gauge_to_the_last_button() {
        let (name, gauges, buttons) = ([8, 152], [[1490, 1850], [1886, 2260]], [2272, 2560]);
        // The window's name from its edge; the gauges and the buttons as one.
        assert_eq!(
            spans(Some(name), &[gauges[0], gauges[1], buttons]),
            [[0, 152], [1490, 2560]]
        );
        // A narrow window with its one gauge, and with none.
        assert_eq!(
            spans(Some(name), &[gauges[1], buttons]),
            [[0, 152], [1886, 2560]]
        );
        assert_eq!(spans(Some(name), &[buttons]), [[0, 152], [2272, 2560]]);
        assert_eq!(spans(None, &[]), Vec::<[i32; 2]>::new());
    }

    #[test]
    fn each_caption_button_is_known_by_the_part_windows_names() {
        for id in [MINIMISE, MAXIMISE, SHUT] {
            assert_eq!(button_of(part_of(id) as usize), Some(id));
        }
        assert_eq!(button_of(CAPTION as usize), None);
    }
}
