use super::*;
use crate::model::Resident;
use paint::*;
use std::cell::RefCell;
use std::collections::HashMap;

struct Sprite {
    width: usize,
    height: usize,
    data: &'static [u8],
}
pub(super) fn skin_count() -> usize {
    SPRITES.with(Vec::len)
}
fn strips() -> Vec<Sprite> {
    let mut bytes = ART
        .get(2 * PALETTE_BYTES + COAT_BYTES..)
        .unwrap_or_default();
    let mut sprites = Vec::new();
    while !bytes.is_empty() {
        let (width, height) = (bytes[0] as usize, bytes[1] as usize);
        let end = 2 + width * height * 4;
        sprites.push(Sprite {
            width,
            height,
            data: &bytes[2..end],
        });
        bytes = &bytes[end..];
    }
    sprites
}
struct Stage {
    people: Vec<Resident>,
    portraits: HashMap<i32, usize>,
    focus: usize,
    offset: usize,
    line: String,
    hint: &'static str,
    active: i32,
    failed: bool,
    frame: Option<crate::blocks::Frame>,
    before: Option<crate::blocks::Frame>,
    arrival: Option<u32>,
}
thread_local! {
    static SPRITES:Vec<Sprite>=strips();
    static STAGE:RefCell<Stage>=RefCell::new(Stage{
        people:vec![],portraits:HashMap::new(),focus:0,offset:0,hint:"Finding your creatures…",
        line:String::new(),active:0,failed:false,frame:None,before:None,arrival:None,
    });
}

pub(super) fn set(w: Handle, people: &[Resident], focus: usize, offset: usize, hint: &'static str) {
    let previous = chosen_resident();
    let changed = STAGE.with_borrow_mut(|m| {
        let changed = m
            .people
            .iter()
            .map(|p| (&p.key, &p.name))
            .ne(people.iter().map(|p| (&p.key, &p.name)));
        m.focus = focus;
        m.offset = offset;
        m.people = people.to_vec();
        m.hint = hint;
        changed
    });
    if changed && room::tools() {
        room::track_names();
    }
    if previous != chosen_resident() {
        unsafe {
            PostMessageW(w, VIEW_CHANGED, 0, 0);
        }
    }
}
pub(super) fn highlight(active: i32) {
    STAGE.with_borrow_mut(|m| m.active = active);
}
pub(super) fn selected(id: i32) -> bool {
    STAGE.with_borrow(|m| m.active == id)
}
pub(super) fn chosen_resident() -> usize {
    STAGE.with_borrow(|m| {
        if m.focus < m.people.len() {
            m.offset + m.focus + 1
        } else {
            0
        }
    })
}
pub(super) fn change_roster() {
    STAGE.with_borrow_mut(|m| {
        m.before = m.frame.take();
        m.arrival = None;
        m.failed = false;
    });
}
pub(super) fn clear_frames() {
    STAGE.with_borrow_mut(|m| {
        m.before = None;
        m.arrival = None;
        m.frame = None;
        m.failed = false;
    });
}
pub(super) fn sky_top(frame: &crate::blocks::Frame) -> Color {
    let top = &frame.pixels[..frame.width];
    let mut rgb = top[0];
    let mut votes = 0;
    for &pixel in top {
        if votes == 0 {
            rgb = pixel;
        }
        votes += if pixel == rgb { 1 } else { -1 };
    }
    rgb.swap_bytes() >> 8
}

pub(super) fn label_width(index: usize) -> i32 {
    STAGE.with_borrow(|stage| {
        stage.people.get(index).map_or(88, |person| {
            (person.name.chars().count() as i32 * 9 + 18).max(45)
        })
    })
}

pub(super) fn resident_key(slot: usize) -> Option<String> {
    STAGE.with_borrow(|stage| stage.people.get(slot).map(|p| p.key.clone()))
}

pub(super) fn figures(pane: [i32; 2]) -> [Option<crate::blocks::Figure>; 3] {
    STAGE.with_borrow(|stage| {
        let Some(frame) = &stage.frame else {
            return [const { None }; 3];
        };
        let [x, y, _, _] = placement(frame, pane);
        let mut figures = frame.figures(std::array::from_fn(|i| {
            stage.people.get(i).map(|p| p.key.as_str())
        }));
        for figure in figures.iter_mut().flatten() {
            figure.anchor.0 += x;
            figure.anchor.1 += y;
        }
        figures
    })
}

#[derive(Debug, PartialEq)]
pub(super) struct Place {
    pub(super) line: String,
    pub(super) hit: Option<Hit>,
}

pub(super) fn step_place(current: Option<&Place>, forward: bool) -> Option<Place> {
    STAGE.with_borrow(|stage| {
        let frame = stage.frame.as_ref()?;
        let places = frame.places();
        let count = places.len();
        if count == 0 {
            return None;
        }
        let position = current.and_then(|place| {
            places
                .iter()
                .position(|&(id, line)| line == place.line && target(frame, id) == place.hit)
        });
        let next = match (position, forward) {
            (None, true) => 0,
            (None, false) => count - 1,
            (Some(i), true) => (i + 1) % count,
            (Some(i), false) => (i + count - 1) % count,
        };
        let (id, line) = places[next];
        Some(Place {
            line: line.to_owned(),
            hit: target(frame, id),
        })
    })
}

pub(super) fn place_line(pointer: Option<(i32, i32)>, name: Option<&str>) -> bool {
    STAGE.with_borrow_mut(|stage| {
        let line = name
            .or_else(|| {
                let (x, y) = pointer?;
                let frame = stage.frame.as_ref()?;
                frame.line_at(x as usize / frame.step, y as usize / frame.step)
            })
            .unwrap_or_default();
        if stage.line == line {
            return false;
        }
        line.clone_into(&mut stage.line);
        true
    })
}

pub(super) fn set_frame(
    mut frame: Option<crate::blocks::Frame>,
    room: usize,
    day: bool,
    edge: usize,
) -> bool {
    if let Some(image) = &mut frame {
        settle_sky(
            image,
            room.div_ceil(image.step),
            day,
            edge.div_ceil(image.step),
        );
    }
    STAGE.with_borrow_mut(|m| {
        let arrival = frame.as_ref().and_then(crate::blocks::Frame::arrival_id);
        if arrival.is_none() {
            m.before = None;
        } else if m.arrival != arrival && m.frame.is_some() {
            m.before = m.frame.take();
        }
        m.arrival = arrival;
        if let (Some(next), Some(before)) = (&mut frame, &m.before) {
            next.reveal(before);
        }
        if m.failed == frame.is_none() && m.frame == frame {
            return false;
        }
        m.failed = frame.is_none();
        m.frame = frame;
        true
    })
}
fn settle_sky(frame: &mut crate::blocks::Frame, room: usize, day: bool, edge: usize) {
    let edge = edge.min(frame.width);
    let ramp: Vec<_> = (0..edge)
        .map(|x| {
            let t = 1. - x as f32 / edge as f32;
            (100. * t * t * (3. - 2. * t)).round() as usize
        })
        .collect();
    let foot = frame.height - room;
    let fade = foot + room / if day { 6 } else { 9 };
    let background = colors().bg.swap_bytes() >> 8;
    for (y, row) in frame.pixels.chunks_exact_mut(frame.width).enumerate() {
        let bottom = (y + 1).saturating_sub(frame.height - fade) * 100 / fade.max(1);
        let count = if bottom == 0 { edge } else { frame.width };
        for (x, pixel) in row.iter_mut().rev().take(count).enumerate() {
            if *pixel >> 24 != 0 {
                continue;
            }
            let right = ramp.get(x).copied().unwrap_or(0);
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
pub(super) fn size_of_stage(child: Handle) -> Canvas {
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

#[derive(Debug, PartialEq, Eq)]
pub(super) enum Hit {
    Resident(String),
    House,
    Storehouse,
}

fn placement(frame: &crate::blocks::Frame, [width, height]: [i32; 2]) -> [i32; 4] {
    let w = (frame.width * frame.step) as i32;
    let h = (frame.height * frame.step) as i32;
    // A partial last art pixel belongs at the clipped edge of a fitted frame.
    let gap = |n: i32| {
        if n <= 0 && -n < frame.step as i32 {
            0
        } else {
            n
        }
    };
    [gap(width - w) / 2, gap(height - h), w, h]
}

fn picture_point(frame: &crate::blocks::Frame, c: &Canvas, x: i32, y: i32) -> Option<(i32, i32)> {
    let [left, top, width, height] = placement(frame, [c.w, c.h]);
    if x < 0 || y < 0 || x >= c.w || y >= c.h - c.px(room::PLACE_LINE) {
        return None;
    }
    let (x, y) = (x - left, y - top);
    ((0..width).contains(&x) && (0..height).contains(&y)).then_some((x, y))
}

pub(super) fn point(child: Handle, (x, y): (i32, i32)) -> Option<(i32, i32)> {
    let c = size_of_stage(child);
    STAGE.with_borrow(|m| picture_point(m.frame.as_ref()?, &c, x, y))
}

pub(super) fn hit(child: Handle, x: i32, y: i32) -> Option<Hit> {
    let (x, y) = point(child, (x, y))?;
    STAGE.with_borrow(|m| hit_at(m.frame.as_ref()?, x as usize, y as usize))
}

fn hit_at(frame: &crate::blocks::Frame, x: usize, y: usize) -> Option<Hit> {
    target(frame, frame.target(x / frame.step, y / frame.step))
}

fn target(frame: &crate::blocks::Frame, id: u8) -> Option<Hit> {
    match id {
        201 => Some(Hit::House),
        202 => Some(Hit::Storehouse),
        id => Some(Hit::Resident(frame.resident_key(id)?.to_owned())),
    }
}

pub(super) fn portrait(c: &Canvas, id: usize, cx: i32, cy: i32) {
    SPRITES.with(|all| {
        let Some(sprite) = all.get(id / 8) else {
            return;
        };
        let slot = c.px(29).min(c.h);
        let x = cx - slot / 2;
        let y = cy - slot / 2;
        let [dx, dy, size] = portrait_placement(sprite.width as i32, sprite.height as i32, slot);
        let scale = |n: usize| (n as i32 * size) / sprite.width.max(sprite.height) as i32;
        let left = x + dx - scale(sprite.width) / 2;
        let top = y + dy + size / 2 - scale(sprite.height);
        c.clipped([x, y, slot, slot], || {
            for y in 0..sprite.height {
                let row = &sprite.data[y * sprite.width * 4..(y + 1) * sprite.width * 4];
                let mut i = 0;
                while i < sprite.width {
                    let pixel = &row[i * 4..i * 4 + 4];
                    let mut end = i + 1;
                    while end < sprite.width && row[end * 4..end * 4 + 4] == *pixel {
                        end += 1;
                    }
                    if pixel[3] > 0 {
                        let col = if pixel[3] == 255 {
                            u32::from_le_bytes([pixel[0], pixel[1], pixel[2], 0])
                        } else {
                            paint::shade(id, pixel[3] as usize - 1)
                        };
                        let (dx, dy) = (scale(end) - scale(i), scale(y + 1) - scale(y));
                        if dx > 0 && dy > 0 {
                            c.fill(left + scale(i), top + scale(y), dx, dy, col);
                        }
                    }
                    i = end;
                }
            }
        });
    });
}

pub(super) fn bind_portrait(control: i32, portrait: Option<usize>) {
    STAGE.with_borrow_mut(|m| {
        if let Some(id) = portrait {
            m.portraits.insert(control, id);
        } else {
            m.portraits.remove(&control);
        }
    });
}

pub(super) fn resident_id(control: i32) -> Option<usize> {
    STAGE.with_borrow(|m| m.portraits.get(&control).copied())
}
fn portrait_placement(w: i32, h: i32, slot: i32) -> [i32; 3] {
    // The shared painter centres horizontally and anchors the feet at y + size/2.
    let factor = (slot / w.max(h)).max(1);
    let size = w.max(h) * factor;
    let (face_x, face_y) = match (w, h) {
        (52, 29) => (26, 14),
        (45, 34) => (22, 18),
        (44, 41) => (11, 13),
        (50, 44) => (18, 17),
        (44, 44) => (22, 21),
        (50, 55) => (28, 14),
        (58, 57) => (41, 16),
        (53, 57) => (36, 16),
        (56, 47) => (39, 17),
        _ => (w / 2, h / 2),
    };
    let origin = |length: i32, face: i32| {
        let spill = length * factor - slot;
        if spill <= 0 {
            -spill / 2
        } else {
            -(face * factor - slot / 2).clamp(0, spill)
        }
    };
    [
        origin(w, face_x) + w * factor / 2,
        origin(h, face_y) + h * factor - size / 2,
        size,
    ]
}

#[link(name = "gdi32")]
unsafe extern "system" {
    fn SetStretchBltMode(dc: Handle, mode: i32) -> i32;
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
    let [left, top, width, height] = rect;
    let [x, y, w, h] = placement(frame, [width, height]);
    if w < width || h < height {
        c.fill(0, 0, c.w, c.h, colors().bg);
    }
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
        const COLORONCOLOR: i32 = 3;
        let previous = SetStretchBltMode(c.dc, COLORONCOLOR);
        StretchDIBits(
            c.dc,
            left + x,
            top + y,
            w,
            h,
            0,
            0,
            frame.width as i32,
            frame.height as i32,
            frame.pixels.as_ptr(),
            info.as_ptr(),
            0,
            0x00cc0020,
        );
        if previous != 0 {
            SetStretchBltMode(c.dc, previous);
        }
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
        if !m.line.is_empty() && room::tools() {
            let h = c.px(room::PLACE_LINE);
            let pad = c.px(8);
            c.fill(0, c.h - h, c.w, h, colors().bg);
            c.text(
                [pad, c.h - h, c.w - 2 * pad, h],
                &m.line,
                12,
                MONO,
                colors().muted,
                true,
            );
        }
        if !room::tools()
            && let Some(selected) = m.people.get(m.focus)
            && let Some((x, y)) = frame.marker_for(&selected.key)
        {
            let [dx, dy, _, _] = placement(frame, [c.w, c.h]);
            let x = dx + (x * frame.step) as i32;
            let u = if c.h < c.px(300) { 1 } else { c.px(1).max(1) };
            let top = (dy + (y * frame.step) as i32 - 9 * u).max(0);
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
                    paint::coat_on_sky(selected.portrait()),
                );
            }
        }
    });
}

pub(super) fn chip(c: &Canvas, i: usize) {
    STAGE.with_borrow(|m| {
        let Some(resident) = m.people.get(i) else {
            return;
        };
        let width = c.w - c.px(4);
        let height = c.h - c.px(6);
        let ink = paint::coat_on_sky(resident.portrait());
        let draw = |dx, dy, color| {
            c.text(
                [c.px(2) + dx, dy, width, height],
                &resident.name,
                13,
                700,
                color,
                true,
            )
        };
        for y in -1..=1 {
            for x in -1..=1 {
                draw(x, y, colors().deep);
            }
        }
        draw(0, 0, ink);
        if i == m.focus {
            c.glyph(
                &[511, 511, 254, 124, 56, 16],
                9,
                c.w / 2,
                height + c.px(2),
                colors().deep,
            );
            c.glyph(&[127, 62, 28, 8], 7, c.w / 2, height + c.px(2), ink);
        }
    });
}
pub(super) fn caption(person: &Resident) -> String {
    if person.title.is_empty() {
        format!("{}  ·  {}", person.name, person.state)
    } else if person.state == "Delivered" {
        format!("{} delivered {}.", person.name, person.title)
    } else {
        format!("{}  ·  {}  ·  {}", person.name, person.state, person.title)
    }
}

pub(super) fn headline(c: &Canvas) {
    STAGE.with_borrow(|m| {
        let Some(person) = m.people.get(m.focus) else {
            c.text(c.full(), m.hint, 14, BOOK, colors().muted, false);
            return;
        };
        let sentence = caption(person);
        c.text(c.full(), &sentence, 14, BOOK, colors().muted, false);
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    const PLACES: &[(u8, &str)] = &[
        (101, "Moss · working"),
        (1, "Moss · workshop"),
        (201, "the house"),
        (202, "storehouse"),
        (0, "street lamp"),
        (0, "check mark"),
        (0, "road"),
        (0, "monument"),
        (0, "bridge to home"),
    ];

    fn places(step: usize) -> crate::blocks::Frame {
        let count = PLACES.len() as u8;
        let mut packet = vec![count + 1, 0, 40, 0, 0, 0, 0, 255, 0, 0, count, 0];
        for (i, &(id, _)) in PLACES.iter().enumerate() {
            for n in [1f32, 0., 0., 1., i as f32, 0., 1., 1.] {
                packet.extend(n.to_le_bytes());
            }
            packet.extend([id, 0, 0, 1, 255, 255, 255, 255]);
        }
        packet.extend(b"\0\0K\x01\x01\x04mossT");
        packet.extend([count, 0]);
        for &(_, text) in PLACES {
            packet.extend((text.len() as u16).to_le_bytes());
            packet.extend(text.as_bytes());
        }
        for id in 1..=count {
            packet.extend([id, 0, 0, 0]);
        }
        let hex = packet
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect::<String>();
        crate::blocks::Frame::read(&hex)
            .unwrap()
            .for_pane((PLACES.len() + 1) * step, 40 * step)
            .unwrap()
    }

    #[test]
    fn a_held_frame_and_its_hits_stay_bottom_centred_on_whole_pixels() {
        for step in [1, 2, 3] {
            let frame = places(step);
            let width = (frame.width * step) as i32;
            let height = (frame.height * step) as i32;
            let trim = step as i32 - 1;
            assert_eq!(
                placement(&frame, [width - trim, height - trim]),
                [0, 0, width, height]
            );
            assert_eq!(
                placement(&frame, [width - 8, height - 7]),
                [-4, -7, width, height]
            );
            let pane = Canvas {
                dc: 0,
                dpi: 96,
                w: width + 21,
                h: height + 16,
            };
            assert_eq!(placement(&frame, [pane.w, pane.h]), [10, 16, width, height]);
            assert_eq!(picture_point(&frame, &pane, 9, 16), None);
            assert_eq!(picture_point(&frame, &pane, 10, 15), None);
            assert_eq!(picture_point(&frame, &pane, 10, pane.h - 1), None);
            let (x, y) = picture_point(&frame, &pane, 10 + 2 * step as i32, 16).unwrap();
            assert_eq!(hit_at(&frame, x as usize, y as usize), Some(Hit::House));
            assert_eq!(
                frame.line_at(x as usize / step, y as usize / step),
                Some("the house")
            );
        }
    }

    #[test]
    fn cursor_and_press_use_the_target_under_the_caption_not_its_words() {
        for step in [1, 2, 3] {
            let frame = places(step);
            let press = |i| hit_at(&frame, i * step, step - 1);
            assert_eq!(press(0), Some(Hit::Resident("moss".into())));
            assert_eq!(press(1), press(0));
            assert_eq!(press(2), Some(Hit::House));
            assert_eq!(press(3), Some(Hit::Storehouse));
            for i in 4..=PLACES.len() {
                assert_eq!(press(i), None);
            }
        }
    }

    #[test]
    fn keyboard_places_wrap_with_the_pointer_caption_and_action() {
        let frame = places(2);
        let expected = frame
            .places()
            .into_iter()
            .map(|(id, line)| Place {
                line: line.to_owned(),
                hit: target(&frame, id),
            })
            .collect::<Vec<_>>();
        assert_eq!(expected.len(), PLACES.len());
        STAGE.with_borrow_mut(|stage| stage.frame = Some(frame));
        let mut current = None;
        for place in &expected {
            current = step_place(current.as_ref(), true);
            assert_eq!(current.as_ref(), Some(place));
        }
        assert_eq!(
            step_place(current.as_ref(), true).as_ref(),
            expected.first()
        );
        assert_eq!(
            step_place(expected.first(), false).as_ref(),
            expected.last()
        );
        assert_eq!(step_place(None, false).as_ref(), expected.last());
        STAGE.with_borrow_mut(|stage| stage.frame = None);
    }

    #[test]
    fn the_foot_reads_the_visible_place_and_the_same_figure_by_key() {
        for step in [1, 2, 3] {
            let frame = places(step);
            let [_, Some(moss), _] = frame.figures([None, Some("moss"), None]) else {
                panic!("missing creature")
            };
            assert_eq!(moss.line, PLACES[0].1);
            STAGE.with_borrow_mut(|m| m.frame = Some(frame));
            for (i, &(_, line)) in PLACES.iter().enumerate() {
                let xy = (((i + 1) * step - 1) as i32, 0);
                assert!(place_line(Some(xy), None));
                STAGE.with_borrow(|m| assert_eq!(m.line, line));
                assert!(!place_line(Some(xy), None));
            }
            assert!(place_line(None, Some(&moss.line)));
            STAGE.with_borrow(|m| assert_eq!(m.line, PLACES[0].1));
            for empty in [Some((0, step as i32)), Some((-1, 0)), None] {
                place_line(Some((0, 0)), None);
                assert!(place_line(empty, None));
                STAGE.with_borrow(|m| assert!(m.line.is_empty()));
            }
        }
        clear_frames();
    }

    #[test]
    fn shuffled_names_and_presses_follow_the_keys_of_the_painted_figures() {
        let mut packet = vec![200, 0, 120, 0, 0, 0, 0, 255, 0, 0, 3, 0];
        for (id, x, y) in [(103, 10., 76.), (101, 61., 73.), (102, 159., 79.)] {
            for n in [1f32, 0., 0., 1., x, y, 21., 30.] {
                packet.extend(n.to_le_bytes());
            }
            packet.extend([id, 0, 0, 1, 255, 255, 255, 255]);
        }
        packet.extend(b"\0\0K\x03\x02\x03osk\x01\x04moss\x03\x03pip");
        let hex = |data: &[u8]| data.iter().map(|b| format!("{b:02x}")).collect::<String>();
        let picture = hex(&packet);
        let mut duplicate = packet.clone();
        duplicate.truncate(duplicate.len() - 3);
        duplicate.extend(b"osk");
        assert!(crate::blocks::Frame::read(&hex(&duplicate)).is_none());
        packet.pop();
        assert!(crate::blocks::Frame::read(&hex(&packet)).is_none());
        let roster = [("osk", 169, 79), ("pip", 20, 76), ("moss", 71, 73)];
        for step in [1, 2, 3] {
            let frame = crate::blocks::Frame::read(&picture)
                .unwrap()
                .for_pane(200 * step, 120 * step)
                .unwrap();
            STAGE.with_borrow_mut(|stage| {
                stage.offset = 3;
                stage.people = roster
                    .map(|(key, _, _)| Resident {
                        key: key.into(),
                        name: key.into(),
                        state: "At home".into(),
                        title: String::new(),
                        row: None,
                        skin: 0,
                        coat: 0,
                    })
                    .into();
                stage.frame = Some(frame);
            });
            let anchors =
                figures([(200 * step) as i32, (120 * step) as i32]).map(|f| f.map(|f| f.anchor));
            let wider = figures([(200 * step) as i32 + 40, (120 * step) as i32 + 16]);
            for (slot, (key, x, y)) in roster.into_iter().enumerate() {
                let (mid, head) = anchors[slot].unwrap();
                assert_eq!(wider[slot].as_ref().unwrap().anchor, (mid + 20, head + 16));
                assert_eq!((mid, head), ((x * step) as i32, (y * step) as i32));
                assert_eq!(resident_key(slot).as_deref(), Some(key));
                STAGE.with_borrow(|stage| {
                    let frame = stage.frame.as_ref().unwrap();
                    let press = |y| hit_at(frame, mid as usize, y);
                    assert_eq!(press(head as usize - 1), None);
                    assert_eq!(
                        press(head as usize + 5 * step),
                        Some(Hit::Resident(key.into()))
                    );
                });
            }
        }
        clear_frames();
    }

    #[test]
    fn town_headline_and_spoken_caption_use_the_same_delivery_sentence() {
        let person = Resident {
            key: "a".into(),
            name: "Pip".into(),
            state: "Delivered".into(),
            title: "Garden invitation".into(),
            row: Some(0),
            skin: 7,
            coat: 7,
        };
        assert_eq!(caption(&person), "Pip delivered Garden invitation.");
    }

    #[test]
    fn repeated_pictures_and_repeated_failures_need_no_repaint() {
        let submit = |colour: &str| {
            let frame =
                crate::blocks::Frame::read(&format!("01000100{colour}ff000000000000")).unwrap();
            set_frame(Some(frame), 1, false, 0)
        };
        clear_frames();
        assert!(submit("123456"));
        assert!(!submit("123456"));
        assert!(submit("123457"));
        assert!(set_frame(None, 1, false, 0));
        assert!(!set_frame(None, 1, false, 0));
        clear_frames();
    }

    #[test]
    fn only_a_matching_roster_can_keep_the_previous_picture() {
        let frame = crate::blocks::Frame::read("01000100000000ff000000000000").unwrap();
        let mut camera = camera::Camera::default();
        set_frame(Some(frame), 1, false, 0);
        camera.new_revision(true);
        assert!(STAGE.with_borrow(|s| s.frame.is_some()));
        camera.new_revision(false);
        assert!(STAGE.with_borrow(|s| s.frame.is_none()));
    }

    #[test]
    fn whole_portrait_pixels_and_face_crops_keep_the_glasses() {
        for (w, h) in [
            (52, 29),
            (45, 34),
            (44, 41),
            (50, 44),
            (44, 44),
            (50, 55),
            (58, 57),
            (53, 57),
            (56, 47),
        ] {
            for slot in [29, 44, 58, 87, 116] {
                let [x, y, size] = portrait_placement(w, h, slot);
                let unit = size / w.max(h);
                assert!(unit >= 1 && size % w.max(h) == 0);
                let left = x - w * unit / 2;
                let top = y + size / 2 - h * unit;
                for (origin, length) in [(left, w * unit), (top, h * unit)] {
                    assert!(origin.max(0) + length.min(slot) <= slot);
                    if length <= slot {
                        assert!(origin >= 0 && origin + length <= slot);
                    } else {
                        assert!(origin <= 0 && origin + length >= slot);
                    }
                }
                if slot == 58 {
                    assert_eq!(unit, 1);
                    assert!(left >= 0 && top >= 0);
                }
                if (w, h) == (53, 57) {
                    assert!(left + 29 * unit >= 0 && left + 49 * unit <= slot);
                }
            }
        }
    }
}
