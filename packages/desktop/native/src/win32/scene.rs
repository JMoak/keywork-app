use super::*;
use crate::model::Resident;
use paint::*;
use std::cell::RefCell;
use std::collections::HashMap;

struct Frame {
    until: u32,
    data: &'static [u8],
}
struct Sprite {
    width: usize,
    height: usize,
    frames: Vec<Frame>,
}
fn strips() -> Vec<Sprite> {
    let mut bytes = &ART[2 * PALETTE_BYTES..];
    let mut sprites = Vec::new();
    while !bytes.is_empty() {
        let (width, height, count) = (bytes[0] as usize, bytes[1] as usize, bytes[2]);
        bytes = &bytes[3..];
        let mut frames = Vec::new();
        let mut until = 0;
        for _ in 0..count {
            until += u16::from_le_bytes([bytes[0], bytes[1]]) as u32;
            let end = 2 + width * height * 4;
            frames.push(Frame {
                until,
                data: &bytes[2..end],
            });
            bytes = &bytes[end..];
        }
        sprites.push(Sprite {
            width,
            height,
            frames,
        });
    }
    sprites
}
struct Stage {
    people: Vec<Resident>,
    portraits: HashMap<String, usize>,
    focus: usize,
    offset: usize,
    hint: &'static str,
    active: i32,
    mapped: bool,
    failed: bool,
    frame: Option<crate::blocks::Frame>,
    mini: Option<crate::blocks::Frame>,
}
thread_local! {
    static SPRITES:Vec<Sprite>=strips();
    static STAGE:RefCell<Stage>=RefCell::new(Stage{
        people:vec![],portraits:HashMap::new(),focus:0,offset:0,hint:"Finding your creatures…",
        active:camera::ISO,mapped:false,failed:false,frame:None,mini:None,
    });
}

pub(super) fn set(people: &[Resident], focus: usize, offset: usize, hint: &'static str) {
    STAGE.with_borrow_mut(|m| {
        m.focus = focus;
        m.offset = offset;
        m.people = people.to_vec();
        m.hint = hint;
    });
}
pub(super) fn highlight(active: i32) {
    STAGE.with_borrow_mut(|m| m.active = active);
}
pub(super) fn selected(id: i32) -> bool {
    STAGE.with_borrow(|m| m.active == id)
}
pub(super) fn clear_frames() {
    STAGE.with_borrow_mut(|m| {
        m.frame = None;
        m.mini = None;
        m.failed = false;
    });
}
pub(super) fn drop_mini() {
    set_mini(None);
}
pub(super) fn set_mini(frame: Option<crate::blocks::Frame>) {
    STAGE.with_borrow_mut(|m| m.mini = frame);
}
pub(super) fn set_frame(
    mut frame: Option<crate::blocks::Frame>,
    mapped: bool,
    room: usize,
    day: bool,
) {
    if let Some(image) = &mut frame {
        settle_sky(image, room, day);
    }
    STAGE.with_borrow_mut(|m| {
        m.failed = frame.is_none();
        m.frame = frame;
        m.mapped = mapped;
    });
}
fn settle_sky(frame: &mut crate::blocks::Frame, room: usize, day: bool) {
    let edge = (frame.width / 16).max(1);
    let foot = frame.height - room;
    let fade = if day { foot + room / 6 } else { foot };
    let background = colors().bg.swap_bytes() >> 8;
    for (y, row) in frame.pixels.chunks_exact_mut(frame.width).enumerate() {
        let bottom = (y + 1).saturating_sub(frame.height - fade) * 100 / fade.max(1);
        let count = if bottom == 0 { edge } else { frame.width };
        for (x, pixel) in row.iter_mut().rev().take(count).enumerate() {
            if *pixel >> 24 != 0 {
                continue;
            }
            let right = edge.saturating_sub(x) * 100 / edge;
            let amount = 100 - (100 - right) * (100 - bottom) / 100;
            *pixel = mix(*pixel, background, amount as u32);
        }
    }
}
pub(super) fn sky_under_control(w: Handle, child: Handle, c: &Canvas) {
    let mut control = Rect::default();
    let mut sky = Rect::default();
    unsafe {
        if GetWindowRect(child, &mut control) == 0
            || GetWindowRect(GetDlgItem(w, SKY), &mut sky) == 0
        {
            return;
        }
    }
    STAGE.with_borrow(|m| {
        if let Some(frame) = &m.frame {
            show_frame(
                c,
                frame,
                [
                    sky.left - control.left,
                    sky.top - control.top,
                    sky.right - sky.left,
                    sky.bottom - sky.top,
                ],
            );
        }
    });
}
fn size_of_stage(child: Handle) -> Canvas {
    let mut r = Rect::default();
    unsafe {
        GetClientRect(child, &mut r);
    }
    Canvas {
        dc: 0,
        dpi: unsafe { GetDpiForWindow(child) }.max(96) as i32,
        w: r.right,
        h: r.bottom,
    }
}

fn inset(c: &Canvas) -> Option<[i32; 4]> {
    if c.w < c.px(505) || c.h < c.px(350) || c.w * 10 < c.h * 9 {
        return None;
    }
    let w = (c.w / 6).min(c.px(100)).min(c.h * 3 / 7);
    Some([c.w - w - c.px(14), c.px(14), w, w * 2 / 3])
}
pub(super) fn has_room(child: Handle) -> bool {
    inset(&size_of_stage(child)).is_some()
}

pub(super) fn hit(child: Handle, x: i32, y: i32) -> u8 {
    let c = size_of_stage(child);
    if x < 0 || y < 0 || x >= c.w || y >= c.h {
        return 0;
    }
    STAGE.with_borrow(|m| {
        if !m.mapped
            && m.mini.is_some()
            && inset(&c)
                .is_some_and(|[l, t, w, h]| x >= l && x < l + w && y >= t && y < t + h + c.px(21))
        {
            return 203;
        }
        let Some(frame) = &m.frame else { return 0 };
        frame.target(
            x as usize * frame.width / c.w as usize,
            y as usize * frame.height / c.h as usize,
        )
    })
}

fn sprite(c: &Canvas, id: usize, x: i32, feet: i32, size: i32, time: u32) {
    SPRITES.with(|all| {
        let Some(sprite) = all.get(id) else {
            return;
        };
        let frame_time = time % sprite.frames.last().unwrap().until;
        let frame = sprite.frames.iter().find(|f| frame_time < f.until).unwrap();
        let scale = |n: usize| (n as i32 * size) / sprite.width.max(sprite.height) as i32;
        let left = x - scale(sprite.width) / 2;
        let top = feet - scale(sprite.height);
        for y in 0..sprite.height {
            let row = &frame.data[y * sprite.width * 4..(y + 1) * sprite.width * 4];
            let mut i = 0;
            while i < sprite.width {
                let pixel = &row[i * 4..i * 4 + 4];
                let mut end = i + 1;
                while end < sprite.width && row[end * 4..end * 4 + 4] == *pixel {
                    end += 1;
                }
                if pixel[3] > 0 {
                    let col = u32::from_le_bytes([pixel[0], pixel[1], pixel[2], 0]);
                    let (dx, dy) = (scale(end) - scale(i), scale(y + 1) - scale(y));
                    if dx > 0 && dy > 0 {
                        c.fill(left + scale(i), top + scale(y), dx, dy, col);
                    }
                }
                i = end;
            }
        }
    });
}

// Match the same feed label across all pages. Display names can differ from the feed slug.
// Only the reader's revision-checked row binding is used to open a result.
pub(super) fn bind_portraits(people: &[Resident], feed: &Feed) {
    STAGE.with_borrow_mut(|m| {
        m.portraits = people
            .iter()
            .filter_map(|p| {
                let text = &feed.entries.get(p.row?)?.label;
                let (name, _) = text.split_once("   ·   ")?;
                Some((name.to_owned(), p.skin))
            })
            .collect();
    });
}

pub(super) fn resident_id(name: &str) -> Option<usize> {
    STAGE.with_borrow(|m| m.portraits.get(name).copied())
}
pub(super) fn portrait(c: &Canvas, index: usize, x: i32, y: i32, size: i32) {
    sprite(c, index, x, y + size / 2, size, 0);
}

#[link(name = "gdi32")]
unsafe extern "system" {
    fn StretchDIBits(
        dc: Handle,
        x: i32,
        y: i32,
        w: i32,
        h: i32,
        sx: i32,
        sy: i32,
        sw: i32,
        sh: i32,
        pixels: *const u32,
        info: *const u32,
        usage: u32,
        rop: u32,
    ) -> i32;
}

fn show_frame(c: &Canvas, frame: &crate::blocks::Frame, rect: [i32; 4]) {
    paint_pixels(c, frame, &frame.pixels, rect);
}
fn paint_pixels(c: &Canvas, frame: &crate::blocks::Frame, pixels: &[u32], rect: [i32; 4]) {
    let [x, y, w, h] = rect;
    let info = [
        40,
        frame.width as u32,
        (-(frame.height as i32)) as u32,
        0x00200001,
        0,
        0,
        0,
        0,
        0,
        0,
    ];
    unsafe {
        StretchDIBits(
            c.dc,
            x,
            y,
            w,
            h,
            0,
            0,
            frame.width as i32,
            frame.height as i32,
            pixels.as_ptr(),
            info.as_ptr(),
            0,
            0x00cc0020,
        );
    }
}

pub(super) fn draw(c: &Canvas) {
    STAGE.with_borrow(|m| {
        let Some(frame) = &m.frame else {
            c.fill(0, 0, c.w, c.h, colors().bg);
            let hint = if m.failed {
                "Town unavailable   ·   F5 to retry"
            } else if m.people.is_empty() {
                m.hint
            } else {
                "Drawing town…"
            };
            c.text(c.full(), hint, 16, 600, colors().text, true);
            return;
        };
        show_frame(c, frame, c.full());
        if let Some((x, y)) = frame.marker(m.offset + m.focus) {
            let x = x as i32 * c.w / frame.width as i32;
            let u = if c.h < c.px(300) { 1 } else { c.px(1).max(1) };
            let top = (y as i32 * c.h / frame.height as i32 - 9 * u).max(0);
            for j in 0..4 {
                c.fill(
                    x - (5 - j) * u,
                    top + j * u,
                    (10 - 2 * j) * u,
                    2 * u,
                    colors().deep,
                );
                c.fill(
                    x - (4 - j) * u,
                    top + j * u,
                    (8 - 2 * j) * u,
                    u,
                    colors().violet,
                );
            }
        }
        if !m.mapped
            && let Some(mini) = &m.mini
            && let Some([l, t, w, h]) = inset(c)
        {
            let label = c.px(21);
            let mut pixels = Vec::with_capacity(mini.pixels.len());
            for (i, &pixel) in mini.pixels.iter().enumerate() {
                let px = l as usize + (i % mini.width) * w as usize / mini.width;
                let py = t as usize + (i / mini.width) * h as usize / mini.height;
                let behind = frame.pixels[(py * frame.height / c.h as usize) * frame.width
                    + px * frame.width / c.w as usize];
                pixels.push(if pixel == 0 { behind } else { pixel });
            }
            paint_pixels(c, mini, &pixels, [l, t, w, h]);
            c.text(
                [l, t + h, w, label],
                "Map  m",
                12,
                MONO,
                colors().muted,
                true,
            );
        }
    });
}

pub(super) fn chip(c: &Canvas, i: usize, focused: bool) {
    STAGE.with_borrow(|m| {
        let Some(resident) = m.people.get(i) else {
            return;
        };
        let active = m.focus == i;
        let p = |n| c.px(n);
        if focused {
            c.block(c.full(), p(4), colors().bg, colors().violet);
        }
        if active {
            let d = p(6);
            c.block(
                [p(5), (c.h - d) / 2, d, d],
                d,
                colors().violet,
                colors().violet,
            );
        }
        c.text(
            [p(16), 0, c.w - p(18), c.h],
            &resident.name,
            14,
            MONO,
            if active {
                colors().violet
            } else {
                colors().muted
            },
            false,
        );
    });
}
pub(super) fn headline(c: &Canvas) {
    STAGE.with_borrow(|m| {
        let Some(person) = m.people.get(m.focus) else {
            c.text(c.full(), m.hint, 14, BOOK, colors().muted, false);
            return;
        };
        let sentence = if person.title.is_empty() {
            format!("{}  ·  {}", person.name, person.state)
        } else if person.state == "Delivered" {
            format!("{} delivered {}.", person.name, person.title)
        } else {
            format!("{}  ·  {}  ·  {}", person.name, person.state, person.title)
        };
        let size = c.px(22);
        c.text([0, 0, size, c.h], "★", 14, 400, colors().gold, true);
        c.text(
            [size, 0, c.w - size, c.h],
            &sentence,
            14,
            BOOK,
            colors().muted,
            false,
        );
    });
}
