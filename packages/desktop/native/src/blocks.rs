use std::collections::BTreeMap;
use std::io::{Cursor, Read};
use std::sync::Arc;

#[derive(PartialEq)]
pub struct Frame {
    pub width: usize,
    pub height: usize,
    pub step: usize,
    pub pixels: Vec<u32>,
    pub cadence: Option<u32>,
    arrival: Option<Arrival>,
    targets: Vec<u8>,
    keys: BTreeMap<usize, String>,
    owners: Vec<u16>,
    captions: Vec<Option<Caption>>,
    centres: Box<[Option<usize>; 100]>,
}

pub struct Figure {
    pub anchor: (i32, i32),
    pub line: String,
}

#[derive(Clone, PartialEq)]
struct Caption {
    target: Option<u8>,
    line: Arc<str>,
    face: [f32; 8],
    areas: Arc<[Area]>,
}

#[derive(PartialEq)]
struct Area {
    bounds: [f32; 4],
    line: Arc<str>,
}

#[derive(PartialEq)]
struct Arrival {
    id: u32,
    scale: usize,
    glow: u32,
    alpha: [u8; 2],
    runs: Vec<u8>,
}

impl Frame {
    pub fn read(text: &str) -> Option<Self> {
        if text.len() > 6 * 1024 * 1024 || !text.len().is_multiple_of(2) {
            return None;
        }
        let mut bytes = Vec::with_capacity(text.len() / 2);
        for pair in text.as_bytes().as_chunks::<2>().0 {
            bytes.push(nibble(pair[0])? * 16 + nibble(pair[1])?);
        }
        Self::paint(&bytes)
    }

    pub fn for_pane(mut self, width: usize, height: usize) -> Option<Self> {
        let step = width.div_ceil(self.width).max(height.div_ceil(self.height));
        if step == 0 || width.div_ceil(step) != self.width || height.div_ceil(step) != self.height {
            return None;
        }
        self.step = step;
        Some(self)
    }

    pub fn target(&self, x: usize, y: usize) -> u8 {
        if x >= self.width || y >= self.height {
            return 0;
        }
        self.targets[y * self.width + x]
    }

    pub fn line_at(&self, x: usize, y: usize) -> Option<&str> {
        if x >= self.width || y >= self.height {
            return None;
        }
        let owner = usize::from(self.owners[y * self.width + x]).checked_sub(1)?;
        let caption = self.captions.get(owner)?.as_ref()?;
        let [a, b, c, d, e, f, _, _] = caption.face;
        let dx = x as f32 + 0.5 - e;
        let dy = y as f32 + 0.5 - f;
        let det = a * d - b * c;
        let u = (d * dx - c * dy) / det;
        let v = (a * dy - b * dx) / det;
        for area in caption.areas.iter().rev() {
            let [left, top, right, bottom] = area.bounds;
            if u >= left && u < right && v >= top && v < bottom {
                return Some(&area.line);
            }
        }
        Some(&caption.line)
    }

    pub fn places(&self) -> Vec<(u8, &str)> {
        let mut seen = std::collections::HashSet::new();
        let mut places = Vec::new();
        for caption in self.captions.iter().flatten() {
            let Some(target) = caption.target else {
                continue;
            };
            let target = if (101..=200).contains(&target) {
                target - 100
            } else {
                target
            };
            for line in
                std::iter::once(&caption.line).chain(caption.areas.iter().map(|area| &area.line))
            {
                if seen.insert((target, line.as_ref())) {
                    places.push((target, line.as_ref()));
                }
            }
        }
        places.sort_by_key(|&(id, _)| if id == 0 { 255 } else { id });
        places
    }

    pub fn resident_key(&self, hit: u8) -> Option<&str> {
        if !(1..=200).contains(&hit) {
            return None;
        }
        self.keys
            .get(&usize::from((hit - 1) % 100))
            .map(String::as_str)
    }

    fn resident_index(&self, key: &str) -> Option<usize> {
        self.keys
            .iter()
            .find_map(|(&index, k)| (k == key).then_some(index))
    }

    pub fn figures(&self, keys: [Option<&str>; 3]) -> [Option<Figure>; 3] {
        let mut slots = [usize::MAX; 203];
        for (slot, key) in keys.into_iter().enumerate() {
            if let Some(index) = key.and_then(|k| self.resident_index(k)) {
                slots[101 + index] = slot;
            }
        }
        let mut bounds = [(self.width, 0, self.targets.len()); 3];
        let mut ink = vec![[false; 3]; self.width];
        for (pos, &hit) in self.targets.iter().enumerate() {
            let slot = slots[usize::from(hit)];
            if let Some(b) = bounds.get_mut(slot) {
                let x = pos % self.width;
                ink[x][slot] = true;
                b.0 = b.0.min(x);
                b.1 = b.1.max(x + 1);
                b.2 = b.2.min(pos);
            }
        }
        std::array::from_fn(|slot| {
            let (left, right, first) = bounds[slot];
            let mid = (left + right) / 2;
            let x = (left..right)
                .filter(|&x| ink[x][slot])
                .min_by_key(|x| x.abs_diff(mid))?;
            let top = first / self.width;
            Some(Figure {
                anchor: ((x * self.step) as i32, (top * self.step) as i32),
                line: self
                    .line_at(first % self.width, top)
                    .unwrap_or_default()
                    .to_owned(),
            })
        })
    }

    pub fn marker_for(&self, key: &str) -> Option<(usize, usize)> {
        self.marker(self.resident_index(key)?)
    }

    // Also read by the parity study's harness (study.rs), which compiles this file as its own module.
    pub(crate) fn marker(&self, index: usize) -> Option<(usize, usize)> {
        let building = u8::try_from(index + 1).ok()?;
        let figure = building.checked_add(100)?;
        let n = self
            .targets
            .iter()
            .position(|&id| id == figure)
            .or_else(|| self.targets.iter().position(|&id| id == building))?;
        let row = n / self.width;
        if self.targets[n] == figure
            && let Some(&Some(centre)) = self.centres.get(index)
        {
            return Some((centre, row));
        }
        let x = n % self.width;
        let span = self.targets[n..(row + 1) * self.width]
            .iter()
            .take_while(|&&id| id == self.targets[n])
            .count();
        Some((x + span / 2, row))
    }

    fn paint(bytes: &[u8]) -> Option<Self> {
        let mut input = Packet(Cursor::new(bytes));
        let width = input.short()?;
        let height = input.short()?;
        if width == 0 || height == 0 || width > 8192 || height > 8192 || width * height > 16_000_000
        {
            return None;
        }
        let background = input.color()?;
        let mut frame = Self {
            width,
            height,
            step: 1,
            pixels: vec![background & 0xffffff; width * height],
            cadence: None,
            arrival: None,
            targets: vec![0; width * height],
            keys: BTreeMap::new(),
            owners: vec![0; width * height],
            captions: Vec::new(),
            centres: Box::new([None; 100]),
        };
        let mut budget = 64_000_000usize;
        frame.patches(&mut input, &mut budget)?;
        let mut textures = Vec::new();
        let mut faces = Vec::new();
        let count = input.short()?;
        let mut residents = [false; 100];
        for owner in 1..=count {
            let face = input.geometry()?;
            let [a, b, c, d, e, f, w, h] = face;
            let hit = input.byte()?;
            faces.push((face, hit));
            if (1..=200).contains(&hit) {
                residents[usize::from((hit - 1) % 100)] = true;
            }
            if hit > 202 || w <= 0.0 || h <= 0.0 {
                return None;
            }
            let texture = match input.short()? {
                0 => None,
                1 => {
                    let tw = input.short()?;
                    let th = input.short()?;
                    if tw == 0 || th == 0 {
                        return None;
                    }
                    let data = input.take(tw * th)?;
                    textures.push((tw, th, data));
                    Some((tw, th, data))
                }
                n => Some(*textures.get(n - 2)?),
            };
            let count = input.byte()? as usize;
            let mut palette = [0u32; 256];
            for colour in palette.iter_mut().skip(1).take(count) {
                *colour = input.color()?;
            }
            let det = a * d - b * c;
            if det.abs() < 1e-9 {
                continue;
            }
            let (left, right) = bounds(e, a * w, c * h, width);
            let (top, bottom) = bounds(f, b * w, d * h, height);
            budget = budget.checked_sub((right - left) * (bottom - top))?;
            if let Some((tw, th, mask)) = texture
                && a == d
                && a >= 1.
                && b == 0.
                && c == 0.
                && a.fract() == 0.
                && e.fract() == 0.
                && f.fract() == 0.
                && w == tw as f32
                && h == th as f32
            {
                if (101..=200).contains(&hit) {
                    let centre = (e + a * w / 2.) as usize;
                    frame.centres[usize::from(hit - 101)].get_or_insert(centre.min(width - 1));
                }
                let pixel = a as usize;
                for y in top..bottom {
                    let row = (y as i32 - f as i32) as usize / pixel;
                    for x in left..right {
                        let col = (x as i32 - e as i32) as usize / pixel;
                        let color = palette[mask[row * tw + col] as usize];
                        if color != 0 {
                            let pos = y * width + x;
                            frame.pixels[pos] = color;
                            frame.targets[pos] = hit;
                            frame.owners[pos] = owner as u16;
                        }
                    }
                }
                continue;
            }
            // Keep nearest-neighbour texels. Only the projected boundary of a face
            // gets partial coverage, just as in Canvas with smoothing disabled.
            let horizontal = Footprint::new(d, c, det);
            let vertical = Footprint::new(a, b, det);
            for y in top..bottom {
                let dy = y as f32 + 0.5 - f;
                for x in left..right {
                    let dx = x as f32 + 0.5 - e;
                    let u = (d * dx - c * dy) / det;
                    let v = (a * dy - b * dx) / det;
                    let inside = u >= 0. && v >= 0. && u < w && v < h;
                    let du = u.min(w - u);
                    let dv = v.min(h - v);
                    if du <= -horizontal.radius
                        || dv <= -vertical.radius
                        || (!inside && background == 0)
                    {
                        continue;
                    }
                    let index = if let Some((tw, th, mask)) = texture {
                        let col = (u as usize).min(tw - 1);
                        let row = (v as usize).min(th - 1);
                        mask[row * tw + col] as usize
                    } else {
                        1
                    };
                    let color = palette[index];
                    if color == 0 {
                        continue;
                    }
                    let pos = y * width + x;
                    if background != 0 && (du < horizontal.radius || dv < vertical.radius) {
                        let alpha = (255. * horizontal.coverage(du, w) * vertical.coverage(dv, h))
                            .round() as u32;
                        frame.pixels[pos] = blend(frame.pixels[pos], color, alpha) | 0xff000000;
                    } else {
                        frame.pixels[pos] = color;
                    }
                    // Painted fringes outside the face do not steal a neighbour's click.
                    if inside {
                        frame.targets[pos] = hit;
                        frame.owners[pos] = owner as u16;
                    }
                }
            }
        }
        frame.patches(&mut input, &mut budget)?;
        if bytes.get(input.0.position() as usize) == Some(&0x4b) {
            input.byte()?;
            let count = usize::from(input.byte()?);
            if count == 0 || count != residents.iter().filter(|&&seen| seen).count() {
                return None;
            }
            for _ in 0..count {
                let index = usize::from(input.byte()?).checked_sub(1)?;
                if !std::mem::take(residents.get_mut(index)?) {
                    return None;
                }
                let len = usize::from(input.byte()?);
                if !(1..=64).contains(&len) {
                    return None;
                }
                let key = std::str::from_utf8(input.take(len)?).ok()?;
                if key.trim().is_empty()
                    || key.chars().any(char::is_control)
                    || frame.resident_index(key).is_some()
                {
                    return None;
                }
                frame.keys.insert(index, key.to_owned());
            }
        }
        if bytes.get(input.0.position() as usize) == Some(&0x54) {
            input.byte()?;
            frame.captions = input.captions(faces)?;
        }
        if input.0.position() < bytes.len() as u64 {
            if input.byte()? != 0x4d {
                return None;
            }
            let cadence = input.byte()?;
            if !matches!(cadence, 50 | 125) {
                return None;
            }
            frame.cadence = Some(u32::from(cadence));
            if input.0.position() < bytes.len() as u64 {
                let id = input.color()?;
                let scale = input.short()?;
                if scale == 0 {
                    return None;
                }
                let glow = input.color()?;
                let alpha = [input.byte()?, input.byte()?];
                let mut remaining = width.div_ceil(scale) * height.div_ceil(scale);
                let mut runs = Vec::new();
                while remaining > 0 {
                    let run = input.byte()?;
                    remaining = remaining.checked_sub(usize::from(run & 63) + 1)?;
                    runs.push(run);
                }
                frame.arrival = Some(Arrival {
                    id,
                    scale,
                    glow,
                    alpha,
                    runs,
                });
            }
        }
        (input.0.position() == bytes.len() as u64).then_some(frame)
    }

    pub fn arrival_id(&self) -> Option<u32> {
        self.arrival.as_ref().map(|arrival| arrival.id)
    }

    pub fn reveal(&mut self, before: &Frame) {
        let Some(arrival) = self.arrival.take() else {
            return;
        };
        let offset = self.captions.len();
        let ratio = before.step as f32 / self.step as f32;
        self.captions.extend(before.captions.iter().map(|caption| {
            let mut caption = caption.clone()?;
            caption.target = None;
            for value in &mut caption.face[..6] {
                *value *= ratio;
            }
            Some(caption)
        }));
        let scale = arrival.scale;
        let across = self.width.div_ceil(scale);
        let hits: [u8; 203] = std::array::from_fn(|id| {
            let hit = id as u8;
            if !(1..=200).contains(&hit) || (before.keys.is_empty() && self.keys.is_empty()) {
                return hit;
            }
            before
                .resident_key(hit)
                .and_then(|key| self.resident_index(key))
                .map_or(0, |index| index as u8 + if hit > 100 { 101 } else { 1 })
        });
        let mut at = 0;
        for run in arrival.runs {
            let mark = run >> 6;
            let end = at + usize::from(run & 63) + 1;
            if mark == 0 {
                at = end;
                continue;
            }
            for i in at..end {
                let left = i % across * scale;
                let top = i / across * scale;
                for y in top..(top + scale).min(self.height) {
                    for x in left..(left + scale).min(self.width) {
                        let pos = y * self.width + x;
                        if mark == 1 {
                            let u = x * self.step / before.step;
                            let v = y * self.step / before.step;
                            if u < before.width && v < before.height {
                                let old = v * before.width + u;
                                self.pixels[pos] = before.pixels[old];
                                self.targets[pos] = hits[usize::from(before.targets[old])];
                                let owner = usize::from(before.owners[old]);
                                self.owners[pos] = if owner == 0 {
                                    0
                                } else {
                                    u16::try_from(offset + owner).unwrap_or(0)
                                };
                            }
                        } else {
                            let alpha = arrival.alpha[usize::from(mark - 2)];
                            self.pixels[pos] = 0xff000000
                                | blend(self.pixels[pos], arrival.glow, u32::from(alpha));
                        }
                    }
                }
            }
            at = end;
        }
    }

    fn patches(&mut self, input: &mut Packet<'_>, budget: &mut usize) -> Option<()> {
        for _ in 0..input.short()? {
            let x = input.short()? as i16 as i32;
            let y = input.short()? as i16 as i32;
            let w = input.short()? as i32;
            let h = input.short()? as i32;
            let color = input.color()?;
            let alpha = u32::from(input.byte()?);
            let dither = input.byte()? as usize;
            if color == 0 {
                continue;
            }
            let x1 = x.max(0) as usize;
            let x2 = ((x + w).max(0) as usize).min(self.width);
            let y1 = y.max(0) as usize;
            let y2 = ((y + h).max(0) as usize).min(self.height);
            *budget = budget.checked_sub(x2.saturating_sub(x1) * y2.saturating_sub(y1))?;
            for row in y1..y2 {
                for col in x1..x2 {
                    if dither != 0 && (col / dither) % 2 != (row / dither) % 2 {
                        continue;
                    }
                    let pixel = &mut self.pixels[row * self.width + col];
                    // Win32 displays BGRX. Reserve the high byte to distinguish the
                    // solid town from sky when the shell softens the edge of the pane.
                    *pixel = blend(*pixel, color, alpha) | (*pixel & 0xff000000);
                }
            }
        }
        Some(())
    }
}

fn blend(under: u32, over: u32, alpha: u32) -> u32 {
    let channel = |s: u32| {
        ((((under >> s) & 255) * (255 - alpha) + ((over >> s) & 255) * alpha + 127) / 255) << s
    };
    channel(0) | channel(8) | channel(16)
}

// Project a unit screen pixel onto a local axis of a face. The overlap with a
// half-plane is linear in the middle with triangular tips at either end.
struct Footprint {
    long: f32,
    short: f32,
    radius: f32,
}

impl Footprint {
    fn new(x: f32, y: f32, determinant: f32) -> Self {
        let x = (x / determinant).abs();
        let y = (y / determinant).abs();
        Self {
            long: x.max(y),
            short: x.min(y),
            radius: (x + y) * 0.5,
        }
    }
    fn outside(&self, distance: f32) -> f32 {
        let tip = self.radius - distance.abs();
        let cap = if tip <= 0. {
            0.
        } else if tip < self.short {
            tip * tip / (2. * self.long * self.short)
        } else {
            0.5 - distance.abs() / self.long
        };
        if distance < 0. { 1. - cap } else { cap }
    }
    fn coverage(&self, distance: f32, length: f32) -> f32 {
        if distance >= self.radius {
            return 1.;
        }
        (1. - self.outside(distance) - self.outside(length - distance)).clamp(0., 1.)
    }
}

fn bounds(start: f32, across: f32, down: f32, limit: usize) -> (usize, usize) {
    let low = start + across.min(0.) + down.min(0.);
    let high = start + across.max(0.) + down.max(0.);
    (
        (low.floor() as usize).min(limit),
        (high.ceil() as usize).min(limit),
    )
}
fn nibble(c: u8) -> Option<u8> {
    match c {
        b'0'..=b'9' => Some(c - b'0'),
        b'a'..=b'f' => Some(c - b'a' + 10),
        _ => None,
    }
}
struct Packet<'a>(Cursor<&'a [u8]>);
impl<'a> Packet<'a> {
    fn take(&mut self, len: usize) -> Option<&'a [u8]> {
        let start = self.0.position() as usize;
        let end = start.checked_add(len)?;
        self.0.set_position(end as u64);
        self.0.get_ref().get(start..end)
    }
    fn byte(&mut self) -> Option<u8> {
        Some(self.take(1)?[0])
    }
    fn short(&mut self) -> Option<usize> {
        Some(u16::from_le_bytes(self.take(2)?.try_into().ok()?) as usize)
    }
    fn color(&mut self) -> Option<u32> {
        Some(u32::from_le_bytes(self.take(4)?.try_into().ok()?))
    }
    fn captions(&mut self, faces: Vec<([f32; 8], u8)>) -> Option<Vec<Option<Caption>>> {
        let mut lines = Vec::new();
        for _ in 0..self.short()? {
            let len = self.short()?;
            let line = std::str::from_utf8(self.take(len)?).ok()?;
            if line.trim().is_empty() || line.chars().any(char::is_control) {
                return None;
            }
            lines.push(Arc::<str>::from(line));
        }
        let lookup = |id: usize| lines.get(id.checked_sub(1)?).cloned();
        let mut captions = Vec::with_capacity(faces.len());
        for (face, target) in faces {
            let id = self.short()?;
            if id == 0 {
                captions.push(None);
                continue;
            }
            let line = lookup(id)?;
            let mut areas = Vec::new();
            for _ in 0..self.short()? {
                let x = self.short()? as f32;
                let y = self.short()? as f32;
                let w = self.short()? as f32;
                let h = self.short()? as f32;
                if w == 0. || h == 0. || x + w > face[6] || y + h > face[7] {
                    return None;
                }
                areas.push(Area {
                    bounds: [x, y, x + w, y + h],
                    line: lookup(self.short()?)?,
                });
            }
            captions.push(Some(Caption {
                target: Some(target),
                line,
                face,
                areas: areas.into(),
            }));
        }
        Some(captions)
    }

    fn geometry(&mut self) -> Option<[f32; 8]> {
        let mut values = [0.; 8];
        for n in &mut values {
            let mut raw = [0; 4];
            self.0.read_exact(&mut raw).ok()?;
            *n = f32::from_le_bytes(raw);
            if !n.is_finite() || n.abs() > 1_000_000. {
                return None;
            }
        }
        Some(values)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_ring_reveals_whole_art_pixels_and_keeps_clicks_on_the_visible_frame() {
        let mut packet = vec![7, 0, 1, 0, 0, 0, 0, 255, 0, 0, 0, 0, 0, 0];
        let mut before = Frame::paint(&packet).unwrap();
        before.pixels.fill(0xff112233);
        before.targets.fill(101);
        assert_eq!(before.cadence, None);
        packet.extend([
            0x4d, 50, 9, 0, 0, 0, 2, 0, 255, 255, 255, 255, 235, 110, 64, 128, 192, 0,
        ]);
        let mut next = Frame::paint(&packet).unwrap();
        assert_eq!(next.arrival_id(), Some(9));
        assert_eq!(next.cadence, Some(50));
        next.reveal(&before);
        assert_eq!(
            next.pixels,
            [
                0xff112233, 0xff112233, 0xffebebeb, 0xffebebeb, 0xff6e6e6e, 0xff6e6e6e, 0
            ]
        );
        assert_eq!(next.targets, [101, 101, 0, 0, 0, 0, 0]);
        packet.pop();
        assert!(Frame::paint(&packet).is_none());
        packet.push(1);
        assert!(Frame::paint(&packet).is_none());
    }

    #[test]
    fn a_reveal_keeps_the_visible_residents_when_hit_numbers_change() {
        let blank = || Frame::paint(&[4, 0, 1, 0, 0, 0, 0, 255, 0, 0, 0, 0, 0, 0]).unwrap();
        let mut before = blank();
        before.keys = BTreeMap::from([(0, "moss".into()), (1, "pip".into()), (2, "osk".into())]);
        before.targets = vec![1, 102, 103, 201];
        let mut next = blank();
        next.keys = BTreeMap::from([(0, "pip".into()), (1, "moss".into())]);
        next.arrival = Some(Arrival {
            id: 1,
            scale: 1,
            glow: 0,
            alpha: [0, 0],
            runs: vec![0x43],
        });
        next.reveal(&before);
        assert_eq!(next.targets, [2, 101, 0, 201]);
        assert_eq!(next.resident_key(next.target(1, 0)), Some("pip"));
    }

    #[test]
    fn a_pane_can_clip_the_last_copy_but_cannot_stretch_a_frame() {
        let packet = [4, 0, 3, 0, 0, 0, 0, 255, 0, 0, 0, 0, 0, 0];
        let fit = |w, h| Frame::paint(&packet).unwrap().for_pane(w, h);
        assert_eq!(fit(4, 3).unwrap().step, 1);
        assert_eq!(fit(12, 8).unwrap().step, 3);
        assert_eq!(fit(11, 9).unwrap().step, 3);
        assert!(fit(11, 6).is_none());
        assert!(fit(6, 4).is_none());
    }

    #[test]
    fn caption_areas_follow_the_visible_face_and_keep_the_original_press() {
        let mut packet = vec![4, 0, 2, 0, 0, 0, 0, 255, 0, 0, 1, 0];
        for n in [-2f32, 0., 0., 2., 4., 0., 2., 1.] {
            packet.extend(n.to_le_bytes());
        }
        packet.extend([1, 0, 0, 1, 255, 255, 255, 255, 0, 0, 0x54, 2, 0]);
        for text in ["Moss · workshop", "lit window · working now"] {
            packet.extend((text.len() as u16).to_le_bytes());
            packet.extend(text.as_bytes());
        }
        packet.extend([1, 0, 1, 0, 0, 0, 0, 0, 1, 0, 1, 0, 2, 0]);
        let mut malformed = packet.clone();
        malformed.pop();
        assert!(Frame::paint(&malformed).is_none());
        malformed.pop();
        malformed.extend([3, 0]);
        assert!(Frame::paint(&malformed).is_none());
        packet.extend([0x4d, 125]);
        let frame = Frame::paint(&packet).unwrap();
        assert_eq!(frame.cadence, Some(125));
        assert_eq!(frame.line_at(0, 0), Some("Moss · workshop"));
        assert_eq!(frame.line_at(2, 1), Some("lit window · working now"));
        assert_eq!(frame.line_at(4, 0), None);
        assert!(
            frame
                .places()
                .iter()
                .any(|(_, line)| *line == "lit window · working now")
        );
        assert_eq!(frame.target(2, 1), 1);
        let mut next = Frame::paint(&[4, 0, 2, 0, 0, 0, 0, 255, 0, 0, 0, 0, 0, 0]).unwrap();
        next.arrival = Some(Arrival {
            id: 1,
            scale: 1,
            glow: 0,
            alpha: [0, 0],
            runs: vec![0x43, 3],
        });
        next.reveal(&frame);
        assert_eq!(next.line_at(2, 0), frame.line_at(2, 0));
        assert_eq!(next.line_at(2, 1), None);
    }

    #[test]
    fn face_edges_blend_with_the_sky_but_only_centres_own_clicks() {
        let mut packet = vec![3, 0, 1, 0, 0, 0, 0, 255, 0, 0, 1, 0];
        for n in [1f32, 0., 0., 1., 0.75, 0., 1., 1.] {
            packet.extend(n.to_le_bytes());
        }
        packet.extend([101, 0, 0, 1, 255, 255, 255, 255, 0, 0]);
        let frame = Frame::paint(&packet).unwrap();
        assert_eq!(frame.pixels, [0xff404040, 0xffbfbfbf, 0x00000000]);
        assert_eq!(frame.targets, [0, 101, 0]);
        let slant = Footprint::new(1., 1., 1.);
        assert_eq!(slant.coverage(0., 8.), 0.5);
        assert_eq!(slant.coverage(-0.5, 8.), 0.125);
        assert_eq!(slant.coverage(0.5, 8.), 0.875);
    }

    #[test]
    fn whole_coat_pixels_keep_their_hits_and_centre_even_at_the_clip_edge() {
        let mut packet = vec![6, 0, 3, 0, 0, 0, 0, 255, 0, 0, 1, 0];
        for n in [2f32, 0., 0., 2., -1., -1., 3., 2.] {
            packet.extend(n.to_le_bytes());
        }
        packet.extend([101, 1, 0, 3, 0, 2, 0, 1, 0, 1, 0, 2, 0]);
        packet.extend([2, 33, 0, 0, 255, 66, 0, 0, 255, 0, 0]);
        let frame = Frame::paint(&packet).unwrap();
        assert_eq!(frame.marker(0), Some((2, 0)));
        assert_eq!(&frame.targets[..6], &[101, 0, 0, 101, 101, 0]);
        for y in 1..3 {
            assert_eq!(&frame.targets[y * 6..y * 6 + 6], &[0, 101, 101, 0, 0, 0]);
            assert_eq!(&frame.pixels[y * 6 + 1..y * 6 + 3], &[0xff000042; 2]);
        }
    }

    #[test]
    fn rotated_transparent_texels_preserve_the_workshop_under_the_resident() {
        let mut packet = vec![2, 0, 2, 0, 0, 0, 0, 255, 0, 0, 2, 0];
        for (id, transform) in [
            (1, [1f32, 0., 0., 1., 0., 0., 2., 2.]),
            (101, [0., 1., -1., 0., 2., 0., 2., 2.]),
        ] {
            for n in transform {
                packet.extend(n.to_le_bytes());
            }
            packet.push(id);
            if id == 1 {
                packet.extend([0, 0]);
            } else {
                packet.extend([1, 0, 2, 0, 2, 0, 1, 0, 0, 0]);
            }
            packet.extend([1, id, 0, 0, 255]);
        }
        packet.extend([0, 0]);
        let frame = Frame::paint(&packet).unwrap();
        assert_eq!(frame.targets, [1, 101, 1, 1]);
        assert_eq!(frame.target(1, 0), 101);
        assert_eq!(frame.marker(0), Some((1, 0)));
        assert_eq!(frame.pixels[1] & 255, 101);
        assert!(Frame::paint(&packet[..packet.len() - 1]).is_none());
        packet[0..4].fill(255);
        assert!(Frame::paint(&packet).is_none());
        assert!(Frame::read("zz").is_none());
    }
}
