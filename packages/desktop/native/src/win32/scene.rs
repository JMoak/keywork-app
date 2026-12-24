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
    /// Every creature's portrait by its key, whether or not its name shows.
    portraits: HashMap<String, usize>,
    /// The creatures he may pick one from, while a card asks who should work with him.
    candidates: HashMap<String, usize>,
    /// The open job's creature: its key and its place in the roster.
    chosen: Option<(String, usize)>,
    line: String,
    hint: &'static str,
    active: i32,
    failed: bool,
    frame: Option<crate::blocks::Frame>,
    before: Option<crate::blocks::Frame>,
    arrival: Option<u32>,
    /// The creature under the pointer, and whether a button is down on it.
    hover: Option<(Hit, bool)>,
    /// The block's creature changed with the last frame.
    portrait_changed: bool,
    /// Each resident's figure column (how far it reaches from its foot), once a frame has said.
    columns: HashMap<String, i32>,
    /// The open job's creature as the town last drew it, for while the map has the sky.
    kept: Option<(String, crate::blocks::Portrait)>,
    /// How the held frame's sky was softened (room, day, edge), for drawing parts over it alike.
    settled: Option<(usize, bool, usize)>,
    /// Where a strip cuts the held frame.
    cut: Cut,
    /// How many device pixels the held frame gives each of a creature's own, once it was asked.
    pixel: Option<Option<i32>>,
}

/// Where the strip cuts the picture. With a job open the town shows a band of its picture: the
/// pavement the open job's creature stands on near the band's foot, and what is over it as far as
/// the band reaches.
#[derive(Default)]
struct Cut {
    /// The creature the cut follows: the open job's, and that one still on the way home.
    focus: Option<String>,
    /// Where its feet stood when the cut was last set, in device pixels down the picture; none
    /// before the first.
    feet: Option<i32>,
    /// How much of the picture lies under the cut, in device pixels; and while the cut moves to
    /// another street, where it came from.
    under: i32,
    from: i32,
    pan: Option<motion::Tween>,
    /// The height of the picture the cut was set for.
    tall: i32,
    /// The rows of that picture its creatures stand in, street by street: where the tallest on a
    /// street begins and where their feet are, in device pixels; and how much pavement lies
    /// under their feet.
    streets: Vec<[i32; 2]>,
    pavement: i32,
    /// How far across the picture the creature it follows stands, in device pixels: its body's
    /// left edge and its right.
    stand: Option<[i32; 2]>,
}
impl Cut {
    fn now(&self) -> i32 {
        match self.pan {
            Some(pan) if !pan.done() => {
                self.from + ((self.under - self.from) as f32 * pan.eased()).round() as i32
            }
            _ => self.under,
        }
    }
}
impl Stage {
    /// How far the held frame's foot stands under the foot of a pane `height` high: nothing
    /// unless the town is a strip, or on its way to or from one.
    fn sunk(&self, frame: &crate::blocks::Frame, height: i32) -> i32 {
        if !seam::cuts() {
            return 0;
        }
        // While the seam moves the picture never jumps: the streets further down are only kept
        // whole by a town that rests.
        let streets: &[[i32; 2]] = if seam::moving() {
            &[]
        } else {
            &self.cut.streets
        };
        let tall = (frame.height * frame.step) as i32;
        tall - foot_of(self.cut.now(), tall, height, streets, self.cut.pavement)
    }
}

/// The row of a picture `tall` high that lies at the foot of a pane `height` high, with `under`
/// of the picture under the street it is cut at. That street's pavement lies at the pane's foot
/// while the pane is lower than what is over the street; from there on the picture's top stays at
/// the pane's own and more of its foot shows, until the pane holds all of it. But a pane never
/// cuts through the creatures of a street further down (`streets`: where the tallest begins and
/// where their feet are): it takes that street's `pavement` for its foot, and the picture's sky
/// goes that much further up past its top.
fn foot_of(under: i32, tall: i32, height: i32, streets: &[[i32; 2]], pavement: i32) -> i32 {
    let street = tall - under.clamp(0, tall);
    let foot = street.max(height).min(tall);
    streets
        .iter()
        .find(|[top, feet]| *top >= street && *top < foot && foot < feet + pavement)
        .map_or(foot, |[_, feet]| (feet + pavement).min(tall))
}

/// The rows of a picture its creatures stand in, street by street, from the top: where the
/// tallest on a street begins and where their feet are, in device pixels.
fn streets_of(frame: &crate::blocks::Frame) -> Vec<[i32; 2]> {
    let step = frame.step as i32;
    let mut streets: Vec<[i32; 2]> = Vec::new();
    for row in 0..frame.height {
        let stood = frame.shows([0, row, frame.width, row + 1], |hit| {
            (101..=200).contains(&hit)
        });
        if !stood {
            continue;
        }
        let (top, feet) = (row as i32 * step, (row as i32 + 1) * step);
        match streets.last_mut() {
            // One creature a little over another's head is on the same street.
            Some(last) if top - last[1] <= APART => last[1] = feet,
            _ => streets.push([top, feet]),
        }
    }
    streets
}
/// Creatures whose rows are no further apart than this, in device pixels, stand on one street.
const APART: i32 = 8;

/// How much of a picture `tall` high lies under the street a creature stands on, its feet `feet`
/// down the picture: all that is under its pavement, in whole pixels of the picture.
fn under_of(tall: i32, feet: i32, pavement: i32, step: i32) -> i32 {
    (tall - feet - pavement).max(0) / step * step
}

/// Whether a creature whose feet were `stood` down the picture and are now `feet` down it is
/// still where it was: it bobs and breathes by less than an eighth of its height.
fn stays(feet: i32, stood: i32, high: i32, step: i32) -> bool {
    (feet - stood).abs() <= (high / 8).max(2 * step)
}

/// How many device pixels a picture gives each of a creature's own: the ring it draws round a
/// creature under the pointer is that wide.
pub(super) fn pixel_of(frame: &crate::blocks::Frame) -> Option<i32> {
    frame.keys().find_map(|key| {
        let hit = frame.body_of(key)?;
        let [left, top, wide, high] = frame.area_of(hit)?;
        let ([x, y, w, h], _) = frame.outline(hit, 0, false)?;
        let ring = (left - x)
            .max(top - y)
            .max((x + w).saturating_sub(left + wide))
            .max((y + h).saturating_sub(top + high));
        (ring > 0).then_some((ring * frame.step) as i32)
    })
}

/// Sets the cut by the creature it follows, as the held frame draws it. A creature that only
/// bobs or breathes where it stands does not move the cut; one that comes to another street
/// brings it along over a long travel's time. True when the cut changed.
fn follow(m: &mut Stage, whole: bool) -> bool {
    let Stage {
        frame,
        cut,
        chosen,
        pixel,
        ..
    } = m;
    if let Some((key, _)) = chosen
        && cut.focus.as_ref() != Some(key)
    {
        cut.focus = Some(key.clone());
    }
    let Some(frame) = frame else {
        return false;
    };
    let step = frame.step as i32;
    let tall = frame.height as i32 * step;
    let same = cut.tall == tall;
    cut.tall = tall;
    if whole || !same {
        cut.streets = streets_of(frame);
        cut.pavement =
            seam::PAVEMENT * pixel.get_or_insert_with(|| pixel_of(frame)).unwrap_or(step);
    }
    let Some(focus) = &cut.focus else {
        return false;
    };
    let area = frame.body_of(focus).and_then(|hit| frame.area_of(hit));
    cut.stand = area.map(|[left, _, wide, _]| [left as i32 * step, (left + wide) as i32 * step]);
    let body = area.map(|[_, top, _, high]| [(top + high) as i32 * step, high as i32 * step]);
    // One the picture leaves out stands past its edge: the lowest street any creature is on.
    let body = body.or_else(|| {
        let street = (0..frame.height)
            .rev()
            .find(|&y| frame.shows([0, y, frame.width, y + 1], |hit| (101..=200).contains(&hit)))?;
        Some([(street as i32 + 1) * step, 0])
    });
    let Some([feet, high]) = body else {
        let changed = cut.under != 0;
        (cut.under, cut.from, cut.pan, cut.feet) = (0, 0, None, None);
        return changed;
    };
    if same && cut.feet.is_some_and(|stood| stays(feet, stood, high, step)) {
        return false;
    }
    let under = under_of(tall, feet, cut.pavement, step);
    let glide = same && cut.feet.is_some() && under != cut.under && paint::motion() && seam::cuts();
    cut.from = if glide { cut.now() } else { under };
    cut.pan = glide.then(|| motion::Tween::new(motion::LONG));
    let changed = cut.under != under;
    (cut.under, cut.feet) = (under, Some(feet));
    changed
}

/// The mark of the open job's creature, in the picture's device pixels: a line on the foot of its
/// pavement, as wide as it stands and two of its own pixels more either side, `thick` thick. The
/// same coat line marks its job in the list.
fn mark_of([left, right]: [i32; 2], street: i32, pixel: i32, thick: i32) -> [i32; 4] {
    [
        left - 2 * pixel,
        street - thick,
        right - left + 4 * pixel,
        thick,
    ]
}
/// How thick the mark is, in logical pixels.
const MARK: i32 = 3;

impl Stage {
    /// The open job's creature and where its mark lies in the picture; none at home, or while
    /// the picture does not show it.
    fn mark(&self, frame: &crate::blocks::Frame, dpi: i32) -> Option<(usize, [i32; 4])> {
        let (key, _) = self.chosen.as_ref()?;
        let coat = *self.portraits.get(key)?;
        let stand = self
            .cut
            .stand
            .filter(|_| self.cut.focus.as_ref() == Some(key))?;
        let tall = (frame.height * frame.step) as i32;
        let pixel = self.pixel.flatten().unwrap_or(frame.step as i32);
        let thick = (MARK * dpi + 48) / 96;
        Some((coat, mark_of(stand, tall - self.cut.under, pixel, thick)))
    }
    /// The same in a pane's own pixels.
    fn mark_in(&self, pane: [i32; 2], dpi: i32) -> Option<[i32; 4]> {
        let frame = self.frame.as_ref()?;
        let (_, [x, y, wide, tall]) = self.mark(frame, dpi)?;
        let [left, top, _, _] = placement(frame, pane, self.sunk(frame, pane[1]));
        Some([left + x, top + y, wide, tall])
    }
}

/// Whether the cut is on its way to another street.
pub(super) fn panning() -> bool {
    STAGE.with_borrow(|m| m.cut.pan.is_some())
}
/// A frame of that way: true while it moves, its last frame included.
pub(super) fn pan_frame() -> bool {
    STAGE.with_borrow_mut(|m| match m.cut.pan {
        Some(pan) => {
            if pan.done() {
                m.cut.pan = None;
            }
            true
        }
        None => false,
    })
}
/// Where the held picture's top stands in a pane this high: above the pane's own where the pane
/// shows less than all of it, and the pane's height where there is no picture.
pub(super) fn picture_top(height: i32) -> i32 {
    STAGE.with_borrow(|m| {
        m.frame.as_ref().map_or(height, |frame| {
            placement(frame, [0, height], m.sunk(frame, height))[1]
        })
    })
}
/// How many creatures live in the town.
pub(super) fn roster() -> usize {
    STAGE.with_borrow(|m| m.portraits.len())
}

/// How many device pixels the held picture gives each of a creature's own; none for a picture
/// with no creature in it.
pub(super) fn creature_pixel() -> Option<i32> {
    STAGE.with_borrow_mut(|m| {
        let frame = m.frame.as_ref()?;
        *m.pixel.get_or_insert_with(|| pixel_of(frame))
    })
}

/// Whether a pane this high shows the held picture cut at a street: its foot, and the room for
/// the signs under the street, are then out of sight.
pub(super) fn cut_at_street(height: i32) -> bool {
    STAGE.with_borrow(|m| {
        m.frame
            .as_ref()
            .is_some_and(|frame| m.sunk(frame, height) > 0)
    })
}
thread_local! {
    static SPRITES:Vec<Sprite>=strips();
    static STAGE:RefCell<Stage>=RefCell::new(Stage{
        people:vec![],portraits:HashMap::new(),candidates:HashMap::new(),chosen:None,hint:"Finding your creatures…",
        line:String::new(),active:0,failed:false,frame:None,before:None,arrival:None,
        hover:None,portrait_changed:false,columns:HashMap::new(),kept:None,settled:None,
        cut:Cut{focus:None,feet:None,under:0,from:0,pan:None,tall:0,streets:Vec::new(),pavement:0,
            stand:None},
        pixel:None,
    });
}

/// The creatures whose names may show, every creature's portrait, and the open job's creature.
pub(super) fn set(
    w: Handle,
    people: &[Resident],
    everyone: &[Resident],
    chosen: Option<usize>,
    hint: &'static str,
) {
    let previous = chosen_resident();
    let changed = STAGE.with_borrow_mut(|m| {
        let changed = m
            .people
            .iter()
            .map(|p| (&p.key, &p.name))
            .ne(people.iter().map(|p| (&p.key, &p.name)));
        m.people = people.to_vec();
        m.portraits = everyone
            .iter()
            .map(|p| (p.key.clone(), p.portrait()))
            .collect();
        m.chosen = chosen.and_then(|i| Some((everyone.get(i)?.key.clone(), i)));
        m.hint = hint;
        // Another job's creature: the strip goes to its street.
        let moved = follow(m, false);
        if m.cut.pan.is_some() {
            motion::running(w);
        }
        changed || moved
    });
    if changed {
        room::track_names();
    }
    if previous != chosen_resident() {
        unsafe {
            PostMessageW(w, VIEW_CHANGED, 0, 0);
        }
    }
}
/// The creatures that stand in the town to be picked from, by key and coat.
pub(super) fn candidates(all: Vec<(String, usize)>) {
    STAGE.with_borrow_mut(|m| m.candidates = all.into_iter().collect());
}
/// The coat a creature's name is written in; the quiet ink for one the town does not hold.
pub(super) fn coat_of(key: &str) -> Color {
    STAGE
        .with_borrow(|m| m.portraits.get(key).copied())
        .map_or_else(|| kit().label, coat)
}
/// A creature's portrait as an icon of Windows', at the largest whole step of its pixels that
/// fits; 0 for a creature the town does not hold. Whoever takes it destroys it.
pub(super) fn face_icon(key: &str) -> Handle {
    let Some(id) = STAGE.with_borrow(|m| m.portraits.get(key).copied()) else {
        return 0;
    };
    SPRITES.with(|sprites| {
        sprites.get(id / 8).map_or(0, |sprite| {
            icon(&face_pixels(sprite, |slot| shade(id, slot)))
        })
    })
}
/// The side of the picture a notice shows, in pixels.
const FACE: usize = 128;
fn face_pixels(sprite: &Sprite, shade: impl Fn(usize) -> Color) -> Vec<u32> {
    let step = (FACE / sprite.width.max(sprite.height)).max(1);
    let [w, h] = [sprite.width, sprite.height].map(|n| (n * step).min(FACE));
    let [left, top] = [(FACE - w) / 2, FACE - h];
    let mut pixels = vec![0u32; FACE * FACE];
    for y in 0..h {
        for x in 0..w {
            let at = (y / step * sprite.width + x / step) * 4;
            let [r, g, b, a] = sprite.data[at..at + 4] else {
                continue;
            };
            pixels[(top + y) * FACE + left + x] = match a {
                0 => continue,
                255 => u32::from_be_bytes([255, r, g, b]),
                slot => 0xff00_0000 | shade(slot as usize - 1).swap_bytes() >> 8,
            };
        }
    }
    pixels
}
pub(super) fn highlight(active: i32) {
    STAGE.with_borrow_mut(|m| {
        m.portrait_changed |= m.active != active;
        m.active = active;
    });
}
pub(super) fn selected(id: i32) -> bool {
    STAGE.with_borrow(|m| m.active == id)
}
/// The open job's creature by its place in the roster, from 1; 0 with none.
pub(super) fn chosen_resident() -> usize {
    STAGE.with_borrow(|m| m.chosen.as_ref().map_or(0, |(_, at)| at + 1))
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
        let [x, y, _, _] = placement(frame, pane, stage.sunk(frame, pane[1]));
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
        let area = [0, 0, image.width, image.height];
        settle_sky(
            image,
            room.div_ceil(image.step),
            day,
            edge.div_ceil(image.step),
            area,
        );
    }
    STAGE.with_borrow_mut(|m| {
        m.settled = frame.as_ref().map(|_| (room, day, edge));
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
        let portrait = |f: &Option<crate::blocks::Frame>| {
            f.as_ref().and_then(|f| {
                let key = m.chosen.as_ref()?.0.clone();
                f.portrait_of(&key).cloned().map(|p| (key, p))
            })
        };
        let next = portrait(&frame);
        if let Some((key, p)) = &next {
            m.columns.insert(key.clone(), p.reach);
            m.kept = next.clone();
        }
        m.portrait_changed |= portrait(&m.frame) != next || m.failed != frame.is_none();
        m.failed = frame.is_none();
        m.frame = frame;
        m.pixel = None;
        follow(m, true);
        true
    })
}

/// Draws the changed areas of a picture over the held frame, softening their sky as the frame's
/// was. The areas to repaint in the town's client pixels, or None when the part does not fit the
/// held frame (another size, an arrival playing, a sky softened otherwise): ask for it whole.
pub(super) fn apply_part(
    part: crate::blocks::Part,
    room: usize,
    day: bool,
    edge: usize,
    pane: [i32; 2],
    dpi: i32,
) -> Option<Vec<[i32; 4]>> {
    STAGE.with_borrow_mut(|m| {
        let marked = m.mark_in(pane, dpi);
        if m.failed
            || m.before.is_some()
            || m.arrival.is_some()
            || m.settled != Some((room, day, edge))
        {
            return None;
        }
        let areas = part.areas();
        let key = m.chosen.as_ref().map(|(key, _)| key.clone());
        let hovered = m.hover.is_some();
        let frame = m.frame.as_mut()?;
        let portrait_before = key.as_ref().and_then(|k| frame.portrait_of(k).cloned());
        frame.apply(part)?;
        let step = frame.step;
        for &[x, y, w, h] in &areas {
            settle_sky(
                frame,
                room.div_ceil(step),
                day,
                edge.div_ceil(step),
                [x, y, x + w, y + h],
            );
        }
        let portrait_after = key.as_ref().and_then(|k| frame.portrait_of(k).cloned());
        if let (Some(k), Some(p)) = (&key, &portrait_after) {
            m.columns.insert(k.clone(), p.reach);
            m.kept = Some((k.clone(), p.clone()));
        }
        m.portrait_changed |= portrait_before != portrait_after;
        // The creature the strip follows came to another street: all of it moves.
        let moved = follow(m, false);
        let frame = m.frame.as_ref()?;
        let [left, top, _, _] = placement(frame, pane, m.sunk(frame, pane[1]));
        let step = step as i32;
        // The ring round a creature under the pointer reaches past its face: repaint it all.
        if hovered || moved || m.cut.pan.is_some() {
            return Some(vec![[0, 0, pane[0], pane[1]]]);
        }
        let mut dirty: Vec<[i32; 4]> = areas
            .iter()
            .map(|&[x, y, w, h]| {
                [
                    left + x as i32 * step,
                    top + y as i32 * step,
                    w as i32 * step,
                    h as i32 * step,
                ]
            })
            .collect();
        // The open job's creature walked on: its mark leaves where it lay and comes after it.
        let now = m.mark_in(pane, dpi);
        if now != marked {
            dirty.extend(marked.into_iter().chain(now));
        }
        Some(dirty)
    })
}

/// Where the town marks the resident keyed `key` in the held frame.
pub(super) fn marker_of(key: &str) -> Option<(usize, usize)> {
    STAGE.with_borrow(|m| m.frame.as_ref()?.marker_for(key))
}

/// Whether the held picture shows a creature whose key is one of these.
pub(super) fn shows(test: impl Fn(&str) -> bool) -> bool {
    STAGE.with_borrow(|m| m.frame.as_ref().is_some_and(|f| f.keys().any(test)))
}

/// When the held frame says the next one is due.
pub(super) fn due() -> Option<u32> {
    STAGE.with_borrow(|m| m.frame.as_ref()?.due)
}

/// True once after a frame changed how the block's creature looks.
pub(super) fn take_portrait_change() -> bool {
    STAGE.with_borrow_mut(|m| std::mem::take(&mut m.portrait_changed))
}

/// Marks the creature or the stall under the pointer, `pressed` while a button is down on it. True
/// when the outline changed and the town needs painting.
pub(super) fn hover(hit: Option<Hit>, pressed: bool) -> bool {
    STAGE.with_borrow_mut(|m| {
        let next = hit.map(|hit| (hit, pressed));
        if m.hover == next {
            return false;
        }
        m.hover = next;
        true
    })
}

/// The large creature at the message box: the open job's as the town draws it this frame, its
/// foot on the box's edge in the middle of its column, two logical pixels to each of its own.
/// While the frame lacks it, it stands as it was last drawn. Its portrait, of another size and
/// shade, stands only beside a town that cannot be drawn.
pub(super) fn draw_figure(c: &Canvas) {
    c.fill(0, 0, c.w, c.h, kit().ground);
    let foot = c.h - c.px(1);
    STAGE.with_borrow(|m| {
        let Some((key, _)) = &m.chosen else {
            return;
        };
        let kept = || {
            let (whose, portrait) = m.kept.as_ref()?;
            (whose == key).then_some(portrait)
        };
        let portrait = m.frame.as_ref().and_then(|f| f.portrait_of(key));
        let portrait = portrait.or_else(kept);
        let Some(portrait) = portrait else {
            if m.failed
                && let Some(&id) = m.portraits.get(key)
            {
                figure(c, id, foot);
            }
            return;
        };
        let reach = m.columns.get(key).copied().unwrap_or(portrait.reach);
        let scale = figure_scale([2 * reach, portrait.foot.1], [c.w, foot], c.px(2));
        let left = c.w / 2 - portrait.foot.0 * scale;
        let top = foot - portrait.foot.1 * scale;
        for y in 0..portrait.height {
            let row = &portrait.pixels[y * portrait.width..(y + 1) * portrait.width];
            let mut i = 0;
            while i < row.len() {
                let mut end = i + 1;
                while end < row.len() && row[end] == row[i] {
                    end += 1;
                }
                if row[i] >> 24 != 0 {
                    c.fill(
                        left + i as i32 * scale,
                        top + y as i32 * scale,
                        (end - i) as i32 * scale,
                        scale,
                        swap_red_blue(row[i]),
                    );
                }
                i = end;
            }
        }
    });
}
/// Softens the sky toward the pane's edge and foot, inside `area` (left, top, right, bottom). At
/// the top it runs whole to the window's edge.
fn settle_sky(
    frame: &mut crate::blocks::Frame,
    room: usize,
    day: bool,
    edge: usize,
    [x0, y0, x1, y1]: [usize; 4],
) {
    let edge = edge.min(frame.width);
    let ramp: Vec<_> = (0..edge)
        .map(|x| {
            let t = 1. - x as f32 / edge as f32;
            (100. * t * t * (3. - 2. * t)).round() as usize
        })
        .collect();
    let foot = frame.height - room;
    let fade = foot + room / if day { 6 } else { 9 };
    let background = kit().ground.swap_bytes() >> 8;
    let width = frame.width;
    for (y, row) in frame
        .pixels
        .chunks_exact_mut(width)
        .enumerate()
        .take(y1)
        .skip(y0)
    {
        let bottom = (y + 1).saturating_sub(frame.height - fade) * 100 / fade.max(1);
        let count = if bottom == 0 { edge } else { width };
        // Counted from the right edge, as the ramp is.
        let near = width - x1.min(width);
        let far = (width - x0.min(width)).min(count);
        for (x, pixel) in row.iter_mut().rev().enumerate().take(far).skip(near) {
            if *pixel >> 24 != 0 {
                continue;
            }
            let right = ramp.get(x).copied().unwrap_or(0);
            let amount = 100 - (100 - right) * (100 - bottom) / 100;
            *pixel = mix(*pixel, background, amount as u32);
        }
    }
}
/// The town as it lies under a control that stands over it, and the window's own ground under
/// what of the control lies below the town.
pub(super) fn sky_under_control(w: Handle, child: Handle, c: &Canvas) {
    let id = unsafe { GetDlgCtrlID(child) };
    let at = frame::area_of(w, id);
    let town = town_from(w, &at);
    if town[1] + town[3] < c.h {
        c.moved([-at.left, -at.top], room::paint_surface);
    }
    let parts = frame::parts(w);
    c.clipped(town, || {
        STAGE.with_borrow(|m| match &m.frame {
            Some(frame) => show_town(c, m, frame, town, &parts),
            None => c.fill(0, 0, c.w, c.h, kit().ground),
        });
    });
}
/// Where the town stands, seen from a control over it.
fn town_from(w: Handle, at: &Rect) -> [i32; 4] {
    let sky = frame::area_of(w, SKY);
    [
        sky.left - at.left,
        sky.top - at.top,
        sky.right - sky.left,
        sky.bottom - sky.top,
    ]
}

/// The veil under the title bar's parts, in logical pixels: down to the first the town is wholly
/// its own sky there, from the second on wholly itself; a part keeps that much clear beside it,
/// and the veil thins out over that much more.
const VEIL: [i32; 2] = [24, 36];
const VEIL_BESIDE: i32 = 8;
const VEIL_THINS: i32 = 28;

/// How much of the veil lies over a point, of 256: `down` the pane times `beside` a part of the
/// title bar, each from all of it to none. Smooth both ways, and never past its ends.
fn veil_of(down: f32, beside: f32) -> u32 {
    (256. * down * beside).round() as u32
}
/// The same for a point `at` down the pane and `beside` a part (nothing for a point under it).
#[cfg(test)]
fn veiled(at: i32, beside: i32, [whole, clear, keeps, thins]: [i32; 4]) -> u32 {
    veil_of(
        veil_down(at, whole, clear),
        veil_beside(beside, keeps, thins),
    )
}
/// How much of the veil is left `left` of `of` before its end: all of it at first, none at last.
fn thinned(left: i32, of: i32) -> f32 {
    let t = (left as f32 / of.max(1) as f32).clamp(0., 1.);
    t * t * (3. - 2. * t)
}
fn veil_down(at: i32, whole: i32, clear: i32) -> f32 {
    if at < whole {
        1.
    } else {
        thinned(clear - at, clear - whole)
    }
}
fn veil_beside(beside: i32, keeps: i32, thins: i32) -> f32 {
    if beside <= keeps {
        1.
    } else {
        thinned(keeps + thins - beside, thins)
    }
}

/// A row's own sky: the colour most of its sky has, whatever stars, clouds or a moon lie in it.
/// None for a row the town fills.
fn sky_of(row: &[u32]) -> Option<u32> {
    let mut sky = None;
    let mut votes = 0;
    for &pixel in row.iter().filter(|&&pixel| pixel >> 24 == 0) {
        if votes == 0 {
            sky = Some(pixel);
        }
        votes += if sky == Some(pixel) { 1 } else { -1 };
    }
    sky
}

fn veil_over(pixel: u32, sky: u32, veil: u32) -> u32 {
    let channel = |shift: u32| {
        ((((pixel >> shift) & 255) * (256 - veil) + ((sky >> shift) & 255) * veil + 128) >> 8)
            << shift
    };
    channel(0) | channel(8) | channel(16)
}

/// Nothing of the town brighter than its sky stands behind the window's name, a gauge or a
/// button: under those parts of the title bar the picture gives way to the sky of its own rows,
/// wholly behind them and thinning out beside and below them. `at` is where the picture stands in
/// the canvas, and `parts` the parts' spans across the pane.
fn veil(
    c: &Canvas,
    frame: &crate::blocks::Frame,
    [left, top, width, height]: [i32; 4],
    at: [i32; 2],
    parts: &[[i32; 2]],
) {
    let step = frame.step as i32;
    let [whole, clear] = VEIL.map(|n| c.px(n));
    let [keeps, thins] = [c.px(VEIL_BESIDE), c.px(VEIL_THINS)];
    let mut clip = Rect::default();
    if parts.is_empty()
        || unsafe { GetClipBox(c.dc, &mut clip) } <= 1
        || clip.top >= top + clear.min(height)
    {
        return;
    }
    // The picture's rows that lie in the veil, and each one's own sky.
    let first = ((top - at[1]) / step).max(0);
    let last = ((top + clear.min(height) - at[1] + step - 1) / step).min(frame.height as i32);
    if first >= last {
        return;
    }
    let mut sky = sky_top(frame).swap_bytes() >> 8;
    let skies: Vec<u32> = (first..last)
        .map(|row| {
            let from = row as usize * frame.width;
            sky = sky_of(&frame.pixels[from..from + frame.width]).unwrap_or(sky);
            sky
        })
        .collect();
    let most = frame.width as i32 - 1;
    let star = frame.longest_star();
    for &[from, to] in parts {
        // In the picture's own pixels, as far beside the part as the veil reaches; past the
        // picture's edge its last column goes on, as it is drawn.
        let reach = keeps + thins;
        let begin = (left + (from - reach).max(0) - at[0]).div_euclid(step);
        let end = (left + (to + reach).min(width) - at[0] + step - 1).div_euclid(step);
        // Only a part that is being painted needs its veil.
        if begin >= end || at[0] + begin * step >= clip.right || at[0] + end * step <= clip.left {
            continue;
        }
        let wide = (end - begin) as usize;
        let mut pixels = Vec::with_capacity(wide * (last - first) as usize);
        for row in first..last {
            let from_row = row as usize * frame.width;
            let line = &frame.pixels[from_row..from_row + frame.width];
            pixels.extend((begin..end).map(|column| line[column.clamp(0, most) as usize]));
        }
        // A star half behind the veil spoils it: where the veil lies its stars go whole, but one
        // that goes on past its end, which stays whole.
        if star > 0 {
            let lines = || pixels.chunks_exact(wide);
            let begins = lines().any(|line| starts_in_a_star(line.iter(), star));
            let ends = lines().any(|line| starts_in_a_star(line.iter().rev(), star));
            for line in pixels.chunks_exact_mut(wide) {
                for (start, long, ground) in specks(line, star) {
                    if begins && start < star || ends && start + long + star > wide {
                        continue;
                    }
                    line[start..start + long].fill(ground);
                }
            }
        }
        let across: Vec<f32> = (begin..end)
            .map(|column| {
                let x = at[0] + column * step + step / 2 - left;
                veil_beside((from - x).max(x - to + 1).max(0), keeps, thins)
            })
            .collect();
        for (row, line) in (first..last).zip(pixels.chunks_exact_mut(wide)) {
            let down = veil_down(at[1] + row * step + step / 2 - top, whole, clear);
            let sky = skies[(row - first) as usize];
            for (pixel, &beside) in line.iter_mut().zip(&across) {
                *pixel = veil_over(*pixel, sky, veil_of(down, beside));
            }
        }
        let info = [
            40,
            wide as u32,
            (-(last - first)) as u32,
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
                at[0] + begin * step,
                at[1] + first * step,
                wide as i32 * step,
                (last - first) * step,
                0,
                0,
                wide as i32,
                last - first,
                pixels.as_ptr(),
                info.as_ptr(),
                0,
                0x00cc0020,
            );
            if previous != 0 {
                SetStretchBltMode(c.dc, previous);
            }
        }
    }
}
/// Whether a row begins inside a star.
fn starts_in_a_star<'a>(mut line: impl Iterator<Item = &'a u32>, most: usize) -> bool {
    line.next().is_some_and(|&first| {
        line.take(most)
            .any(|&pixel| pixel != first && outshines(first, pixel))
    })
}
/// The short bright runs in a row of the picture that have one same colour on either side of them:
/// where each begins, how long it is and that colour. The sky's own steps are never so far apart.
fn specks(line: &[u32], most: usize) -> Vec<(usize, usize, u32)> {
    let mut found = Vec::new();
    let mut at = 1;
    while at < line.len() {
        let ground = line[at - 1];
        let long = line[at..]
            .iter()
            .take(most + 1)
            .position(|&pixel| pixel == ground);
        if let Some(long @ 1..) = long {
            if line[at..at + long]
                .iter()
                .all(|&pixel| outshines(pixel, ground))
            {
                found.push((at, long, ground));
            }
            at += long;
        }
        at += 1;
    }
    found
}
fn outshines(pixel: u32, ground: u32) -> bool {
    let light = |rgb: u32| {
        rgb.to_le_bytes()[..3]
            .iter()
            .map(|&n| n as i32)
            .sum::<i32>()
    };
    light(pixel) > light(ground) + 90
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

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum Hit {
    Resident(String),
    House,
    Storehouse,
    /// A stall in the market, by its plan's place among the gauges.
    Plan(usize),
}
const FIRST_PLAN: u8 = 203;

/// Where a frame stands in a pane: in its middle, its foot on the pane's foot, or `sunk` under it
/// where a strip is cut from it.
fn placement(frame: &crate::blocks::Frame, [width, height]: [i32; 2], sunk: i32) -> [i32; 4] {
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
    let top = if sunk > 0 {
        height - h + sunk
    } else {
        gap(height - h)
    };
    [gap(width - w) / 2, top, w, h]
}

fn picture_point(
    frame: &crate::blocks::Frame,
    c: &Canvas,
    sunk: i32,
    x: i32,
    y: i32,
) -> Option<(i32, i32)> {
    let [left, top, width, height] = placement(frame, [c.w, c.h], sunk);
    if x < 0 || y < 0 || x >= c.w || y >= c.h {
        return None;
    }
    let (x, y) = (x - left, y - top);
    ((0..width).contains(&x) && (0..height).contains(&y)).then_some((x, y))
}

pub(super) fn point(child: Handle, (x, y): (i32, i32)) -> Option<(i32, i32)> {
    let c = size_of_stage(child);
    STAGE.with_borrow(|m| {
        let frame = m.frame.as_ref()?;
        picture_point(frame, &c, m.sunk(frame, c.h), x, y)
    })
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
        FIRST_PLAN.. => Some(Hit::Plan(usize::from(id - FIRST_PLAN))),
        id => Some(Hit::Resident(frame.resident_key(id)?.to_owned())),
    }
}

/// Draws a creature whole from its own sprite, its feet on `foot` in the canvas's middle.
fn figure(c: &Canvas, id: usize, foot: i32) {
    SPRITES.with(|all| {
        let Some(sprite) = all.get(id / 8) else {
            return;
        };
        let size = [sprite.width as i32, sprite.height as i32];
        let scale = figure_scale(size, [c.w, foot], c.px(2));
        let left = (c.w - scale * size[0]) / 2;
        let top = foot - scale * size[1];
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
                    c.fill(
                        left + i as i32 * scale,
                        top + y as i32 * scale,
                        (end - i) as i32 * scale,
                        scale,
                        col,
                    );
                }
                i = end;
            }
        }
    });
}

/// Whole device pixels to each of a creature's own: `usual`, or the most that keeps it within
/// `bounds` both ways. Never fractional, never below one.
fn figure_scale([width, height]: [i32; 2], [wide, tall]: [i32; 2], usual: i32) -> i32 {
    usual
        .min(wide / width.max(1))
        .min(tall / height.max(1))
        .max(1)
}

#[link(name = "gdi32")]
unsafe extern "system" {
    fn GetClipBox(dc: Handle, rect: *mut Rect) -> i32;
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

/// The town's picture in its pane (`rect`, in the canvas), and on it the line of its own coat the
/// open job's creature stands on. Whatever draws the town under itself draws both.
fn show_town(
    c: &Canvas,
    m: &Stage,
    frame: &crate::blocks::Frame,
    rect: [i32; 4],
    parts: &[[i32; 2]],
) {
    // A town that a request has left only its title bar is sky: a few rows of its street there
    // would be its creatures' feet.
    if rect[3] <= (frame::BAR * c.dpi + 48) / 96 + 1 {
        c.fill(rect[0], rect[1], rect[2], rect[3], sky_top(frame));
        return;
    }
    let sunk = m.sunk(frame, rect[3]);
    show_frame(c, frame, rect, sunk, parts);
    if let Some((coat, [x, y, wide, tall])) = m.mark(frame, c.dpi) {
        let [left, top, _, _] = placement(frame, [rect[2], rect[3]], sunk);
        let ink = paint::coat_on_sky(coat);
        c.fill(rect[0] + left + x, rect[1] + top + y, wide, tall, ink);
    }
}

/// Draws a frame in a pane (`rect`, in the canvas): whole, or the band of it a strip shows, with
/// `sunk` of it under the pane's foot; and the veil under the title bar's `parts`.
fn show_frame(
    c: &Canvas,
    frame: &crate::blocks::Frame,
    rect: [i32; 4],
    sunk: i32,
    parts: &[[i32; 2]],
) {
    let [left, top, width, height] = rect;
    let [x, y, w, h] = placement(frame, [width, height], sunk);
    // A picture held while the town changes its size stands on the seam: the sky above it goes on
    // in its own top colour, and beside it in the picture's own last columns.
    if y > 0 {
        c.fill(left, top, width, y, sky_top(frame));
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
        if w < width {
            for (column, from, wide) in [
                (0, left, x),
                (frame.width as i32 - 1, left + x + w, width - x - w),
            ] {
                StretchDIBits(
                    c.dc,
                    from,
                    top + y,
                    wide,
                    h,
                    column,
                    0,
                    1,
                    frame.height as i32,
                    frame.pixels.as_ptr(),
                    info.as_ptr(),
                    0,
                    0x00cc0020,
                );
            }
        }
        if previous != 0 {
            SetStretchBltMode(c.dc, previous);
        }
    }
    veil(c, frame, rect, [left + x, top + y], parts);
}

/// A frame's 0xRRGGBB and a GDI colour's 0xBBGGRR, either way.
fn swap_red_blue(colour: u32) -> u32 {
    ((colour & 0xff) << 16) | (colour & 0xff00) | ((colour >> 16) & 0xff)
}

fn show_patch(
    c: &Canvas,
    frame: &crate::blocks::Frame,
    sunk: i32,
    [x0, y0, w, h]: [usize; 4],
    pixels: &[u32],
) {
    let [x, y, _, _] = placement(frame, [c.w, c.h], sunk);
    let step = frame.step as i32;
    let info = [
        40,
        w as u32,
        (-(h as i32)) as u32,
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
            x + x0 as i32 * step,
            y + y0 as i32 * step,
            w as i32 * step,
            h as i32 * step,
            0,
            0,
            w as i32,
            h as i32,
            pixels.as_ptr(),
            info.as_ptr(),
            0,
            0x00cc0020,
        );
        if previous != 0 {
            SetStretchBltMode(c.dc, previous);
        }
    }
}

/// The town in its pane, under the title bar's `parts` (their spans across the pane).
pub(super) fn draw(c: &Canvas, parts: &[[i32; 2]]) {
    STAGE.with_borrow(|m| {
        let Some(frame) = &m.frame else {
            c.fill(0, 0, c.w, c.h, kit().ground);
            let hint = if m.failed {
                "The town could not be drawn   ·   F5 tries again"
            } else if m.portraits.is_empty() {
                m.hint
            } else {
                "Drawing the town…"
            };
            c.write(c.full(), hint, CARD_WORDS, kit().label, Align::Centre);
            return;
        };
        let sunk = m.sunk(frame, c.h);
        show_town(c, m, frame, c.full(), parts);
        // What the pointer is on, ringed one of its own pixels wide: a creature in its coat, a
        // stall in the window's own quiet white.
        let ringed = m.hover.as_ref().and_then(|(hit, pressed)| {
            let (id, ink) = match hit {
                Hit::Resident(key) => {
                    let coat = m.portraits.get(key).or_else(|| m.candidates.get(key))?;
                    (frame.body_of(key)?, paint::coat_on_sky(*coat))
                }
                Hit::Plan(plan) => (FIRST_PLAN + *plan as u8, kit().glyph),
                _ => return None,
            };
            frame.outline(id, 0xff00_0000 | swap_red_blue(ink), *pressed)
        });
        if let Some((area, pixels)) = ringed {
            show_patch(c, frame, sunk, area, &pixels);
        }
        // What the pointer or the keys are on, on a plate under the tools.
        if !m.line.is_empty() && room::tools() {
            let k = kit();
            let wide = (c.width(&m.line, WHERE) + c.px(20)).min(c.w - c.px(16));
            let area = [
                (c.w - wide) / 2,
                c.px(room::PLACE_TOP),
                wide,
                c.px(room::PLATE),
            ];
            let ground = mix(k.ground, k.well, 60);
            c.boxed(area, ground, ground);
            c.write(
                [area[0] + c.px(8), area[1], wide - c.px(16), area[3]],
                &m.line,
                WHERE,
                k.glyph,
                Align::Centre,
            );
        }
    });
}

/// Where a plan's stall stands in the town's pane (left, top, width, height in logical pixels).
pub(super) fn stall(sky: Handle, plan: usize) -> Option<[i32; 4]> {
    let c = size_of_stage(sky);
    STAGE.with_borrow(|m| {
        let frame = m.frame.as_ref()?;
        let [x, y, w, h] = frame.area_of(FIRST_PLAN + plan as u8)?;
        let [left, top, _, _] = placement(frame, [c.w, c.h], m.sunk(frame, c.h));
        let step = frame.step;
        let logical = |n: i32| n * 96 / c.dpi;
        Some([
            logical(left + (x * step) as i32),
            logical(top + (y * step) as i32),
            logical((w * step) as i32),
            logical((h * step) as i32),
        ])
    })
}

/// How far each creature's lot reaches across the town's pane, in device pixels.
pub(super) fn lots(pane: [i32; 2]) -> HashMap<String, [i32; 2]> {
    STAGE.with_borrow(|m| {
        let Some(frame) = &m.frame else {
            return HashMap::new();
        };
        let left = placement(frame, pane, 0)[0];
        let step = frame.step as i32;
        frame
            .lots()
            .into_iter()
            .map(|(key, [from, to])| {
                let span = [left + from as i32 * step, left + (to as i32 + 1) * step];
                (key.to_owned(), span)
            })
            .collect()
    })
}

/// Whether the town draws a creature, or with `any` anything he can press, inside an area of its
/// pane (left, top, width, height in device pixels).
pub(super) fn stands_in(pane: [i32; 2], [x, y, w, h]: [i32; 4], any: bool) -> bool {
    STAGE.with_borrow(|m| {
        let Some(frame) = &m.frame else {
            return false;
        };
        let [left, top, _, _] = placement(frame, pane, m.sunk(frame, pane[1]));
        let step = frame.step as i32;
        let cell = |n: i32| (n.max(0) / step) as usize;
        let area = [
            cell(x - left),
            cell(y - top),
            cell(x + w - left + step - 1),
            cell(y + h - top + step - 1),
        ];
        frame.shows(area, |hit| (101..=200).contains(&hit) || any && hit != 0)
    })
}

pub(super) fn chip(c: &Canvas, i: usize) {
    STAGE.with_borrow(|m| {
        let Some(resident) = m.people.get(i) else {
            return;
        };
        let height = c.h - c.px(6);
        let ink = paint::coat_on_sky(resident.portrait());
        // A dark plate under the name, edged beneath in the creature's coat, so the name reads
        // over any wall or cornice by night and by day. The short name: the plate is small.
        let name = plate_name(resident);
        let text = c.measure(name, 13, 700);
        let (plate, line) = name_plate(text, c.w, height, c.px(4), c.px(1));
        c.fill(plate[0], plate[1], plate[2], plate[3], paint::plate());
        c.fill(line[0], line[1], line[2], line[3], ink);
        c.text(plate, name, 13, 700, ink, true);
    });
}
/// The name a town plate shows: the short one the reader sends.
fn plate_name(resident: &Resident) -> &str {
    if resident.short.trim().is_empty() {
        &resident.name
    } else {
        &resident.short
    }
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

/// The plate a creature's name sits on over the town, and the coat line beneath it: the plate
/// holds the text with `pad` either side within the label, and the line runs its full width.
fn name_plate(text: i32, width: i32, height: i32, pad: i32, unit: i32) -> ([i32; 4], [i32; 4]) {
    let wide = (text + 2 * pad).min(width);
    let left = (width - wide) / 2;
    let unit = unit.max(1);
    let tall = (height - unit).max(1);
    ([left, 0, wide, tall], [left, tall, wide, unit])
}

#[cfg(test)]
mod figure_tests {
    use super::{MARK, figure_scale, mark_of, name_plate, specks, starts_in_a_star};

    #[test]
    fn the_open_jobs_creature_stands_on_a_line_of_its_coat_at_the_pavements_foot() {
        // A creature that stands from 400 to 512 in a strip whose street ends at 200, drawn at
        // two screen pixels to one of its own, on a screen at twice the density.
        let thick = MARK * 2;
        let [x, y, wide, tall] = mark_of([400, 512], 200, 2, thick);
        // It lies on the last rows of the pavement, under the feet and never over them,
        assert_eq!([y, y + tall], [200 - thick, 200]);
        // as wide as the creature and two of its pixels more to either side, about its middle.
        assert_eq!([x, x + wide], [396, 516]);
        assert_eq!(2 * x + wide, 400 + 512);
        // In the taller strip of a maximised window its creature's pixels are three, and the
        // line grows with them; its thickness is the screen's, not the creature's.
        let [x, y, wide, tall] = mark_of([600, 768], 264, 3, thick);
        assert_eq!([x, y, wide, tall], [594, 264 - thick, 180, thick]);
    }

    #[test]
    fn only_a_star_is_taken_from_behind_the_windows_name() {
        const SKY: u32 = 0xff1d1f33;
        const NEXT: u32 = 0xff1e2035;
        const RAY: u32 = 0xff6c6d80;
        const STAR: u32 = 0xffe6e6f5;
        let row = [SKY, RAY, STAR, RAY, SKY, SKY, STAR, SKY];
        assert_eq!(specks(&row, 3), [(1, 3, SKY), (6, 1, SKY)]);
        // A roof or a cloud is longer than a star, one at the edge may go on past it, and the
        // sky's own steps are too near one another to be one.
        assert_eq!(specks(&[SKY, STAR, STAR, STAR, STAR, SKY], 3), []);
        assert_eq!(specks(&[STAR, STAR, SKY, SKY, STAR], 3), []);
        assert_eq!(specks(&[SKY, NEXT, SKY, NEXT, SKY], 3), []);
        assert_eq!(specks(&[], 3), []);
        assert!(starts_in_a_star([STAR, RAY, SKY].iter(), 3));
        assert!(!starts_in_a_star([NEXT, SKY, STAR, SKY].iter(), 3));
        assert!(!starts_in_a_star([STAR, STAR, STAR, STAR, SKY].iter(), 3));
    }

    #[test]
    fn a_name_over_the_town_sits_on_a_plate_with_its_coat_beneath() {
        for (text, width, height, pad, unit) in
            [(27, 90, 38, 8, 2), (40, 45, 19, 4, 1), (120, 100, 28, 6, 1)]
        {
            let (plate, line) = name_plate(text, width, height, pad, unit);
            // The plate holds the text and stays inside the label, centred.
            assert!(plate[2] >= text.min(width) && plate[0] >= 0 && plate[0] + plate[2] <= width);
            assert!((plate[0] - (width - plate[0] - plate[2])).abs() <= 1);
            // One unit of coat directly beneath, exactly as wide as the plate.
            assert_eq!(line, [plate[0], plate[1] + plate[3], plate[2], unit]);
            assert_eq!(line[1] + line[3], height);
        }
    }

    #[test]
    fn a_figure_takes_its_usual_whole_scale_or_the_largest_that_holds_it_both_ways() {
        // The figure's box is 160 by 120 logical, two logical pixels to each of a creature's own.
        for dpi in [96, 120, 144, 168, 192] {
            let px = |n: i32| (n * dpi + 48) / 96;
            let bounds = [px(160), px(119)];
            for size in [
                [52, 29],
                [45, 34],
                [44, 41],
                [44, 44],
                [50, 44],
                [50, 55],
                [58, 57],
                [53, 57],
                [56, 47],
            ] {
                let k = figure_scale(size, bounds, px(2));
                // Whole, so its glasses and its feet are never cut, and never a part of a pixel.
                assert!(
                    k >= 1 && k * size[0] <= bounds[0] && k * size[1] <= bounds[1],
                    "{size:?} at {dpi}"
                );
                assert!(
                    k == px(2) || (k + 1) * size[0] > bounds[0] || (k + 1) * size[1] > bounds[1]
                );
                if matches!(dpi, 96 | 144 | 192) {
                    assert_eq!(k, px(2), "{size:?} at {dpi}");
                }
            }
            // A wide one is bound by its width.
            assert_eq!(figure_scale([100, 34], bounds, px(2)), bounds[0] / 100);
        }
        // Never below one, however small the box.
        assert_eq!(figure_scale([58, 57], [20, 20], 2), 1);
    }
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
        (204, "Codex · 9% left"),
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
                placement(&frame, [width - trim, height - trim], 0),
                [0, 0, width, height]
            );
            assert_eq!(
                placement(&frame, [width - 8, height - 7], 0),
                [-4, -7, width, height]
            );
            let pane = Canvas {
                dc: 0,
                dpi: 96,
                w: width + 21,
                h: height + 16,
            };
            assert_eq!(
                placement(&frame, [pane.w, pane.h], 0),
                [10, 16, width, height]
            );
            assert_eq!(picture_point(&frame, &pane, 0, 9, 16), None);
            assert_eq!(picture_point(&frame, &pane, 0, 10, 15), None);
            // The picture reaches the seam: its last row is the pane's, and the next is no one's.
            assert_eq!(
                picture_point(&frame, &pane, 0, 10, pane.h - 1),
                Some((0, height - 1))
            );
            assert_eq!(picture_point(&frame, &pane, 0, 10, pane.h), None);
            assert_eq!(picture_point(&frame, &pane, 0, 10 + width, 16), None);
            let (x, y) = picture_point(&frame, &pane, 0, 10 + 2 * step as i32, 16).unwrap();
            assert_eq!(hit_at(&frame, x as usize, y as usize), Some(Hit::House));
            assert_eq!(
                frame.line_at(x as usize / step, y as usize / step),
                Some("the house")
            );
        }
    }

    #[test]
    fn a_strip_shows_the_street_at_its_foot_and_a_taller_pane_more_of_one_picture() {
        for step in [1, 2, 3] {
            let frame = places(step);
            let (width, tall) = ((frame.width * step) as i32, (frame.height * step) as i32);
            // A creature's feet a quarter down the picture, on five pixels of pavement.
            let (feet, pavement) = (tall / 4, 5 * step as i32);
            let under = under_of(tall, feet, pavement, step as i32);
            assert_eq!(under, tall - feet - pavement);
            let street = tall - under;
            let top = |height: i32| {
                let sunk = tall - foot_of(under, tall, height, &[], pavement);
                placement(&frame, [width, height], sunk)[1]
            };
            // A strip: the pavement under its feet is the strip's foot, whatever is over it cut
            // by the strip's top; and the strip made taller shows more over the street.
            for height in [street / 4, street / 2, street] {
                assert_eq!(top(height) + street, height, "{height} of {tall}");
            }
            // Taller than that, the picture's top stays at the pane's and more of its foot shows;
            // holding all of it, the pane shows it as it always did, and a taller one stands it on
            // the seam.
            for height in [street, street + 4 * step as i32, tall] {
                assert_eq!(top(height), 0);
            }
            assert_eq!(top(tall + 7), 7);
            // Whatever the pane's height, a pane one row taller never moves the picture by more
            // than that row, and never upward: nothing jumps while the seam moves.
            for height in 1..tall + 20 {
                assert!(
                    (0..=1).contains(&(top(height + 1) - top(height))),
                    "{height}"
                );
            }
            // A town that is no strip stands on the pane's foot.
            assert_eq!(foot_of(0, tall, tall / 3, &[], pavement), tall);
            // A creature on the picture's last street: nothing under its pavement to cut.
            assert_eq!(under_of(tall, tall - 2, pavement, step as i32), 0);
        }
        // A town of two streets, the cut at the upper one: 400 of 744 over its pavement, and the
        // creatures of the lower street in rows 540 to 650, on 10 of pavement.
        let (tall, under, lower, pavement) = (744, 344, [[280, 390], [540, 650]], 10);
        let foot = |height: i32| foot_of(under, tall, height, &lower, pavement);
        // The strip, and every pane up to all that is over the upper street: its pavement.
        assert_eq!([200, 300, 400].map(foot), [400; 3]);
        // Taller: the wall under it and the lower street's roofs show, as far as the pane goes.
        assert_eq!([401, 480, 540].map(foot), [401, 480, 540]);
        // But never part of the lower street's creatures: from their heads on, the pane's foot is
        // their pavement, and the picture's sky goes further up past the pane's top.
        assert_eq!([541, 600, 659, 660].map(foot), [660; 4]);
        // Past it, what lies under that street; and a pane that holds the picture, all of it.
        assert_eq!([661, 700, 744, 900].map(foot), [661, 700, 744, 744]);
        for height in 1..800 {
            let at = foot(height);
            assert!(at >= height.min(tall) && at <= tall);
            assert!(
                !(540 < at && at < 660),
                "{height} cuts the lower street at {at}"
            );
        }
        // The cut at the lower street has nothing further down to keep whole.
        assert_eq!(foot_of(84, tall, 500, &lower, pavement), 660);
        assert_eq!(foot_of(84, tall, 700, &lower, pavement), 700);
        // Bobbing and breathing where it stands does not move the cut; coming to another street
        // does.
        assert!(stays(402, 400, 112, 1) && stays(388, 400, 112, 1));
        assert!(!stays(662, 400, 112, 1) && !stays(385, 400, 112, 1));
        assert!(stays(400, 396, 8, 2) && !stays(400, 394, 8, 2));
    }

    #[test]
    fn the_town_gives_way_to_its_own_sky_under_the_title_bars_parts() {
        // Twice the density: wholly sky down to 48, wholly town from 72; a part keeps 16 beside
        // it, and the veil thins out over 56 more.
        let bounds = [48, 72, 16, 56];
        // Behind a part and above the line, nothing of the town is left.
        for (down, beside) in [(0, 0), (47, 0), (20, 16)] {
            assert_eq!(veiled(down, beside, bounds), 256);
        }
        // Below the bar, and past the veil's reach beside a part, the town is whole.
        for (down, beside) in [(72, 0), (200, 0), (0, 72), (30, 500)] {
            assert_eq!(veiled(down, beside, bounds), 0);
        }
        // Between, it thins without a step, down and across.
        for beside in [0, 16, 30, 60] {
            let down: Vec<u32> = (0..90).map(|at| veiled(at, beside, bounds)).collect();
            assert!(
                down.windows(2)
                    .all(|pair| pair[1] <= pair[0] && pair[0] - pair[1] <= 24)
            );
        }
        for at in [0, 50, 60, 71] {
            let across: Vec<u32> = (0..90).map(|beside| veiled(at, beside, bounds)).collect();
            assert!(
                across
                    .windows(2)
                    .all(|pair| pair[1] <= pair[0] && pair[0] - pair[1] <= 12)
            );
        }
        // A row's sky is what most of its sky is: not its star, its cloud, or the town in it.
        const SKY: u32 = 0x001d1f33;
        const STAR: u32 = 0x00e6e6f5;
        const WALL: u32 = 0xff6c6d80;
        assert_eq!(
            sky_of(&[SKY, STAR, SKY, WALL, WALL, WALL, WALL, SKY]),
            Some(SKY)
        );
        assert_eq!(sky_of(&[WALL, WALL]), None);
        assert_eq!(sky_of(&[]), None);
        // The veil whole is the sky itself, none of it the town's own pixel, half of it between.
        assert_eq!(veil_over(WALL, SKY, 256), SKY);
        assert_eq!(veil_over(WALL, SKY, 0), WALL & 0xffffff);
        let half = veil_over(0x00ffffff, 0, 128);
        assert_eq!(half, 0x00808080);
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
            for i in 4..9 {
                assert_eq!(press(i), None);
            }
            assert_eq!([press(9), press(10)], [Some(Hit::Plan(1)), None]);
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
                stage.people = roster
                    .map(|(key, _, _)| Resident {
                        key: key.into(),
                        name: key.into(),
                        state: "At home".into(),
                        title: String::new(),
                        skin: 0,
                        coat: 0,
                        ..Default::default()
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
            skin: 7,
            coat: 7,
            ..Default::default()
        };
        assert_eq!(caption(&person), "Pip delivered Garden invitation.");
    }

    #[test]
    fn the_town_plates_show_the_short_name() {
        let person = Resident {
            key: "a".into(),
            name: "Wren of the Winter Garden".into(),
            short: "Wren".into(),
            ..Default::default()
        };
        assert_eq!(plate_name(&person), "Wren");
        let unnamed = Resident {
            short: String::new(),
            ..person
        };
        assert_eq!(plate_name(&unnamed), "Wren of the Winter Garden");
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
}
