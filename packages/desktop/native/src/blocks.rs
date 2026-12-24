use std::collections::BTreeMap;
use std::io::{Cursor, Read};
use std::sync::Arc;

#[derive(PartialEq)]
pub struct Frame {
    pub width: usize,
    pub height: usize,
    pub step: usize,
    pub pixels: Vec<u32>,
    /// Milliseconds after this frame's time when the reader says the next one is due.
    pub due: Option<u32>,
    arrival: Option<Arrival>,
    figure: Option<Portrait>,
    /// Device pixels a figure pixel for each resident's painted body, for its outline.
    figure_px: Box<[u8; 100]>,
    targets: Vec<u8>,
    keys: BTreeMap<usize, String>,
    owners: Vec<u16>,
    captions: Vec<Option<Caption>>,
    centres: Box<[Option<usize>; 100]>,
    /// How wide the sky's smallest star is: none in a sky without stars.
    speck: usize,
    /// The part of the picture these pixels cover: left, top, width and height. A whole frame's
    /// is all of it; a part of a picture (`Part`) covers one changed area.
    clip: [usize; 4],
}

/// What a press can take, at most: the creatures' lots and bodies, the two houses, and the stalls.
const LAST_HIT: u8 = 205;

/// A picture as the reader sends it: whole, or the areas that changed since one the window holds.
pub enum Picture {
    Whole(Box<Frame>),
    Part(Part),
}

/// The areas of a picture that changed since the one sent for `base`, each drawn whole, with the
/// picture's own facts (its keys, captions, figure and when it is next due).
pub struct Part {
    pub base: u32,
    pub step: usize,
    pieces: Vec<Frame>,
}

impl Picture {
    pub fn read(text: &str) -> Option<Self> {
        Self::unpack(&bytes_of(text)?)
    }

    /// Reads a picture from its bytes (`bytes_of`).
    pub fn unpack(bytes: &[u8]) -> Option<Self> {
        if bytes.get(..2) != Some(&[0, 0]) {
            return Frame::paint(bytes).map(|frame| Self::Whole(Box::new(frame)));
        }
        let mut input = Packet(Cursor::new(bytes));
        input.short()?;
        let base = input.long()?;
        let count = input.short()?;
        if count > 64 {
            return None;
        }
        let mut areas = Vec::with_capacity(count);
        for _ in 0..count {
            let area = [
                input.short()?,
                input.short()?,
                input.short()?,
                input.short()?,
            ];
            if area[2] == 0 || area[3] == 0 {
                return None;
            }
            areas.push(area);
        }
        let rest = &bytes[input.0.position() as usize..];
        if areas.is_empty() {
            // Nothing drawn changed: the picture's facts alone.
            areas.push([0, 0, 0, 0]);
        }
        let pieces = areas
            .into_iter()
            .map(|area| Frame::decode(rest, Some(area)))
            .collect::<Option<Vec<_>>>()?;
        Some(Self::Part(Part {
            base,
            step: 1,
            pieces,
        }))
    }
}

impl Part {
    /// Fitted to a pane as `Frame::for_pane` fits a whole one.
    pub fn for_pane(mut self, width: usize, height: usize) -> Option<Self> {
        let first = self.pieces.first()?;
        let step = width
            .div_ceil(first.width)
            .max(height.div_ceil(first.height));
        if step == 0 || width.div_ceil(step) != first.width || height.div_ceil(step) != first.height
        {
            return None;
        }
        self.step = step;
        Some(self)
    }

    /// The changed areas, in the picture's pixels: left, top, width and height.
    pub fn areas(&self) -> Vec<[usize; 4]> {
        self.pieces
            .iter()
            .map(|piece| piece.clip)
            .filter(|area| area[2] > 0 && area[3] > 0)
            .collect()
    }
}

/// A picture's bytes from the reader's hex, read only when it is shown.
pub fn bytes_of(text: &str) -> Option<Vec<u8>> {
    if text.len() > 6 * 1024 * 1024 || !text.len().is_multiple_of(2) {
        return None;
    }
    let mut bytes = Vec::with_capacity(text.len() / 2);
    for pair in text.as_bytes().as_chunks::<2>().0 {
        bytes.push(nibble(pair[0])? * 16 + nibble(pair[1])?);
    }
    Some(bytes)
}

pub struct Figure {
    pub anchor: (i32, i32),
    pub line: String,
}

/// The open conversation's creature as the town draws it this frame: one entry a figure pixel,
/// with its foot, for the creature block to paint at its own whole scale.
#[derive(Clone, PartialEq)]
pub struct Portrait {
    resident: usize,
    /// Where the foot is in `pixels`, in figure pixels from its top left.
    pub foot: (i32, i32),
    /// How far the figure ever reaches either side of its foot: the column it stands in.
    pub reach: i32,
    pub width: usize,
    pub height: usize,
    pub pixels: Vec<u32>,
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
    /// A whole frame from its packet; read by the parity study's harness (study.rs).
    #[allow(dead_code)]
    pub fn read(text: &str) -> Option<Self> {
        Self::paint(&bytes_of(text)?)
    }

    /// Draws a part over this whole frame: its areas' pixels, and the picture's facts. None, and
    /// the frame unchanged, unless the part is of a picture this size at this step.
    pub fn apply(&mut self, part: Part) -> Option<()> {
        let first = part.pieces.first()?;
        if first.width != self.width
            || first.height != self.height
            || part.step != self.step
            || self.clip != [0, 0, self.width, self.height]
        {
            return None;
        }
        for piece in &part.pieces {
            let [x, y, w, h] = piece.clip;
            for row in 0..h {
                let to = (y + row) * self.width + x;
                let from = row * w;
                self.pixels[to..to + w].copy_from_slice(&piece.pixels[from..from + w]);
                self.targets[to..to + w].copy_from_slice(&piece.targets[from..from + w]);
                self.owners[to..to + w].copy_from_slice(&piece.owners[from..from + w]);
            }
        }
        let facts = part.pieces.into_iter().next()?;
        self.due = facts.due;
        self.arrival = None;
        self.figure = facts.figure;
        self.figure_px = facts.figure_px;
        self.keys = facts.keys;
        self.captions = facts.captions;
        self.centres = facts.centres;
        Some(())
    }

    pub fn for_pane(mut self, width: usize, height: usize) -> Option<Self> {
        let step = width.div_ceil(self.width).max(height.div_ceil(self.height));
        if step == 0 || width.div_ceil(step) != self.width || height.div_ceil(step) != self.height {
            return None;
        }
        self.step = step;
        Some(self)
    }

    /// The longest a star's row is. The smallest star is half of one of the sky's own pixels,
    /// rounded down, and the rays of a large one reach over three whole ones.
    pub fn longest_star(&self) -> usize {
        match self.speck {
            0 => 0,
            half => 3 * (2 * half + 1),
        }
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

    /// The keys of the creatures it shows.
    pub fn keys(&self) -> impl Iterator<Item = &str> {
        self.keys.values().map(String::as_str)
    }

    fn resident_index(&self, key: &str) -> Option<usize> {
        self.keys
            .iter()
            .find_map(|(&index, k)| (k == key).then_some(index))
    }

    pub fn figures(&self, keys: [Option<&str>; 3]) -> [Option<Figure>; 3] {
        let mut slots = [usize::MAX; LAST_HIT as usize + 1];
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

    /// How far each creature's lot reaches across the picture, by the creature's key: its first
    /// and last column. A lot out of sight takes its creature's own.
    pub fn lots(&self) -> BTreeMap<&str, [usize; 2]> {
        let mut reach = [[usize::MAX, 0]; 201];
        for (at, &hit) in self.targets.iter().enumerate() {
            if let Some(span) = reach.get_mut(usize::from(hit)).filter(|_| hit != 0) {
                let x = at % self.width;
                *span = [span[0].min(x), span[1].max(x)];
            }
        }
        self.keys
            .iter()
            .filter_map(|(&index, key)| {
                let span = [reach[index + 1], reach[index + 101]]
                    .into_iter()
                    .find(|span| span[0] <= span[1])?;
                Some((key.as_str(), span))
            })
            .collect()
    }

    /// Whether something the test names shows in an area (left, top, right, bottom) of the
    /// picture, by its hit.
    pub fn shows(&self, [left, top, right, bottom]: [usize; 4], test: impl Fn(u8) -> bool) -> bool {
        (top..bottom.min(self.height)).any(|y| {
            let row = &self.targets[y * self.width..(y + 1) * self.width];
            row[left.min(self.width)..right.min(self.width)]
                .iter()
                .any(|&hit| test(hit))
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
        Self::decode(bytes, None)
    }

    /// Draws a packet, all of it or only the pixels inside `clip` (left, top, width, height); the
    /// picture's facts are read whole either way. A face sent without its pixels may lie only
    /// outside the clip.
    fn decode(bytes: &[u8], clip: Option<[usize; 4]>) -> Option<Self> {
        let mut input = Packet(Cursor::new(bytes));
        let width = input.short()?;
        let height = input.short()?;
        if width == 0 || height == 0 || width > 8192 || height > 8192 || width * height > 16_000_000
        {
            return None;
        }
        let whole = clip.is_none();
        let clip = clip.unwrap_or([0, 0, width, height]);
        let [cx, cy, cw, ch] = clip;
        if cx + cw > width || cy + ch > height {
            return None;
        }
        let background = input.color()?;
        let mut frame = Self {
            width,
            height,
            step: 1,
            pixels: vec![background & 0xffffff; cw * ch],
            due: None,
            arrival: None,
            figure: None,
            figure_px: Box::new([0; 100]),
            targets: vec![0; cw * ch],
            keys: BTreeMap::new(),
            owners: vec![0; cw * ch],
            captions: Vec::new(),
            centres: Box::new([None; 100]),
            speck: 0,
            clip,
        };
        let mut budget = 64_000_000usize;
        frame.patches(&mut input, &mut budget, false)?;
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
            if hit > LAST_HIT || w <= 0.0 || h <= 0.0 {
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
                    Some((tw, th, Some((0, data))))
                }
                // The rows of a face that the changed areas reach, from which on: only in a part.
                0xfffe if !whole => {
                    let tw = input.short()?;
                    let th = input.short()?;
                    let from = input.short()?;
                    let rows = input.short()?;
                    if tw == 0 || rows == 0 || from + rows > th {
                        return None;
                    }
                    Some((tw, th, Some((from, input.take(tw * rows)?))))
                }
                // A face outside every changed area: its size without its pixels.
                0xffff => {
                    let tw = input.short()?;
                    let th = input.short()?;
                    if tw == 0 || th == 0 {
                        return None;
                    }
                    Some((tw, th, None))
                }
                n => {
                    let (tw, th, data) = *textures.get(n - 2)?;
                    Some((tw, th, Some((0, data))))
                }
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
            let (left, right) = (left.max(cx), right.min(cx + cw));
            let (top, bottom) = (top.max(cy), bottom.min(cy + ch));
            let empty = left >= right || top >= bottom;
            let (right, bottom) = if empty { (left, top) } else { (right, bottom) };
            budget = budget.checked_sub((right - left) * (bottom - top))?;
            if !empty && texture.is_some_and(|(_, _, mask)| mask.is_none()) {
                return None;
            }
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
                    frame.figure_px[usize::from(hit - 101)] = a.min(255.) as u8;
                }
                let Some((from, mask)) = mask else {
                    continue;
                };
                let pixel = a as usize;
                for y in top..bottom {
                    let row = ((y as i32 - f as i32) as usize / pixel).checked_sub(from)?;
                    if (row + 1) * tw > mask.len() {
                        return None;
                    }
                    for x in left..right {
                        let col = (x as i32 - e as i32) as usize / pixel;
                        let color = palette[mask[row * tw + col] as usize];
                        if color != 0 {
                            let pos = (y - cy) * cw + x - cx;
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
                    let index = if let Some((tw, th, Some((from, mask)))) = texture {
                        let col = (u as usize).min(tw - 1);
                        let row = (v as usize).min(th - 1).checked_sub(from)?;
                        *mask.get(row * tw + col)? as usize
                    } else {
                        1
                    };
                    let color = palette[index];
                    if color == 0 {
                        continue;
                    }
                    let pos = (y - cy) * cw + x - cx;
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
        frame.patches(&mut input, &mut budget, false)?;
        // Marks for creatures past the pane's edge, drawn whole over the softened sky.
        if bytes.get(input.0.position() as usize) == Some(&0x45) {
            input.byte()?;
            frame.patches(&mut input, &mut budget, true)?;
        }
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
        if bytes.get(input.0.position() as usize) == Some(&0x46) {
            input.byte()?;
            frame.figure = Some(input.portrait()?);
        }
        if input.0.position() < bytes.len() as u64 {
            if input.byte()? != 0x4d {
                return None;
            }
            let due = input.long()?;
            if !(1..=600_000).contains(&due) {
                return None;
            }
            frame.due = Some(due);
            if input.0.position() < bytes.len() as u64 {
                // An arrival's ring reveals the whole picture: never sent as a part.
                if frame.clip != [0, 0, width, height] {
                    return None;
                }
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

    /// The block's creature as this frame draws it, if the frame carries the one keyed `key`.
    pub fn portrait_of(&self, key: &str) -> Option<&Portrait> {
        let figure = self.figure.as_ref()?;
        (self.keys.get(&figure.resident).map(String::as_str) == Some(key)).then_some(figure)
    }

    /// A ring one creature pixel wide around the painted body of the resident keyed `key`, in
    /// `colour`: the area it covers in frame pixels and that area's pixels with the ring drawn.
    /// The hit a creature's body takes, by its key.
    pub fn body_of(&self, key: &str) -> Option<u8> {
        u8::try_from(101 + self.resident_index(key)?).ok()
    }

    /// The bounds of all that takes this hit (left, top, width, height).
    pub fn area_of(&self, hit: u8) -> Option<[usize; 4]> {
        let (mut left, mut top, mut right, mut bottom) = (usize::MAX, usize::MAX, 0, 0);
        for (pos, &id) in self.targets.iter().enumerate() {
            if id == hit {
                let (x, y) = (pos % self.width, pos / self.width);
                left = left.min(x);
                top = top.min(y);
                right = right.max(x + 1);
                bottom = bottom.max(y + 1);
            }
        }
        (left != usize::MAX).then(|| [left, top, right - left, bottom - top])
    }

    pub fn outline(&self, hit: u8, colour: u32, thick: bool) -> Option<([usize; 4], Vec<u32>)> {
        // A stall is drawn at the town's own pixel, twice a creature's.
        let pixel = match hit {
            101..=200 => usize::from(self.figure_px[usize::from(hit - 101)]),
            _ => 2 * usize::from(self.figure_px.iter().copied().max().unwrap_or(1)),
        };
        let unit = (pixel.max(1) / self.step).max(1);
        let ring = if thick { 2 * unit } else { unit };
        let [left, top, w, h] = self.area_of(hit)?;
        let (right, bottom) = (left + w, top + h);
        let left = left.saturating_sub(ring);
        let top = top.saturating_sub(ring);
        let right = (right + ring).min(self.width);
        let bottom = (bottom + ring).min(self.height);
        let (w, h) = (right - left, bottom - top);
        let inside = |x: usize, y: usize| self.targets[(top + y) * self.width + left + x] == hit;
        // Grown across, then down: every pixel within `ring` of the body either way.
        let mut across = vec![false; w * h];
        for y in 0..h {
            let mut last = None;
            for x in 0..w {
                if inside(x, y) {
                    last = Some(x);
                }
                across[y * w + x] = last.is_some_and(|at| x - at <= ring);
            }
            let mut next = None;
            for x in (0..w).rev() {
                if inside(x, y) {
                    next = Some(x);
                }
                across[y * w + x] |= next.is_some_and(|at| at - x <= ring);
            }
        }
        let mut pixels = Vec::with_capacity(w * h);
        for y in 0..h {
            for x in 0..w {
                let near =
                    (y.saturating_sub(ring)..(y + ring + 1).min(h)).any(|j| across[j * w + x]);
                let own = self.pixels[(top + y) * self.width + left + x];
                pixels.push(if near && !inside(x, y) { colour } else { own });
            }
        }
        Some(([left, top, w, h], pixels))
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
        let hits: [u8; LAST_HIT as usize + 1] = std::array::from_fn(|id| {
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

    /// Flat patches: the sky and its lights, which the shell softens at the pane's edge, or with
    /// `solid` the marks at that edge, which it keeps whole like the town's art.
    fn patches(&mut self, input: &mut Packet<'_>, budget: &mut usize, solid: bool) -> Option<()> {
        for _ in 0..input.short()? {
            let x = input.short()? as i16 as i32;
            let y = input.short()? as i16 as i32;
            let w = input.short()? as i32;
            let h = input.short()? as i32;
            let color = input.color()?;
            let alpha = u32::from(input.byte()?);
            // A checker: the sky pixel's size, and in the top bit whether the patch's first cell
            // is left out. Its cells are counted from the patch's own corner, which lies on the
            // sky's lattice, so every cell is painted whole or not at all.
            let dither = input.byte()?;
            let (cell, odd) = (i32::from(dither & 0x7f), i32::from(dither >> 7));
            if color == 0 {
                continue;
            }
            if w == h && w > 0 && !solid && dither == 0 {
                let known = if self.speck == 0 {
                    w as usize
                } else {
                    self.speck
                };
                self.speck = known.min(w as usize);
            }
            let [cx, cy, cw, ch] = self.clip;
            let x1 = (x.max(0) as usize).max(cx);
            let x2 = ((x + w).max(0) as usize).min(cx + cw);
            let y1 = (y.max(0) as usize).max(cy);
            let y2 = ((y + h).max(0) as usize).min(cy + ch);
            *budget = budget.checked_sub(x2.saturating_sub(x1) * y2.saturating_sub(y1))?;
            for row in y1..y2 {
                for col in x1..x2 {
                    if cell != 0
                        && ((col as i32 - x) / cell + (row as i32 - y) / cell + odd) % 2 != 0
                    {
                        continue;
                    }
                    let pixel = &mut self.pixels[(row - cy) * cw + col - cx];
                    // Win32 displays BGRX. Reserve the high byte to distinguish the
                    // solid town from sky when the shell softens the edge of the pane.
                    let kind = if solid {
                        0xff000000
                    } else {
                        *pixel & 0xff000000
                    };
                    *pixel = blend(*pixel, color, alpha) | kind;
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
    fn long(&mut self) -> Option<u32> {
        let mut raw = [0; 4];
        self.0.read_exact(&mut raw).ok()?;
        Some(u32::from_le_bytes(raw))
    }

    fn portrait(&mut self) -> Option<Portrait> {
        let resident = usize::from(self.byte()?).checked_sub(1)?;
        let mut signed = || -> Option<i32> {
            let mut raw = [0; 2];
            self.0.read_exact(&mut raw).ok()?;
            Some(i32::from(i16::from_le_bytes(raw)))
        };
        let foot = (signed()?, signed()?);
        let width = self.short()?;
        let height = self.short()?;
        let reach = i32::from(self.byte()?);
        if resident >= 100
            || !(1..=256).contains(&width)
            || !(1..=256).contains(&height)
            || reach == 0
        {
            return None;
        }
        let count = usize::from(self.byte()?);
        let mut palette = [0u32; 256];
        for colour in palette.iter_mut().skip(1).take(count) {
            *colour = self.long()?;
        }
        let pixels = self
            .take(width * height)?
            .iter()
            .map(|&index| {
                if usize::from(index) > count {
                    None
                } else {
                    Some(palette[usize::from(index)])
                }
            })
            .collect::<Option<Vec<u32>>>()?;
        Some(Portrait {
            resident,
            foot,
            reach,
            width,
            height,
            pixels,
        })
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
        assert_eq!(before.due, None);
        packet.extend([
            0x4d, 50, 0, 0, 0, 9, 0, 0, 0, 2, 0, 255, 255, 255, 255, 235, 110, 64, 128, 192, 0,
        ]);
        let mut next = Frame::paint(&packet).unwrap();
        assert_eq!(next.arrival_id(), Some(9));
        assert_eq!(next.due, Some(50));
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
    fn the_block_figure_arrives_whole_with_its_foot_and_its_column() {
        let mut packet = vec![2, 0, 1, 0, 0, 0, 0, 255, 0, 0, 0, 0, 0, 0];
        // Resident 1, foot at (1, 2), two by two, reaching three either side, two colours.
        packet.extend([0x46, 1, 1, 0, 2, 0, 2, 0, 2, 0, 3, 2]);
        packet.extend(0xff102030u32.to_le_bytes());
        packet.extend(0xff405060u32.to_le_bytes());
        packet.extend([0, 1, 2, 1]);
        packet.extend([0x4d, 125, 0, 0, 0]);
        let mut frame = Frame::paint(&packet).unwrap();
        assert_eq!(frame.due, Some(125));
        let figure = frame.figure.as_ref().unwrap();
        assert_eq!((figure.foot, figure.reach), ((1, 2), 3));
        assert_eq!((figure.width, figure.height), (2, 2));
        assert_eq!(figure.pixels, [0, 0xff102030, 0xff405060, 0xff102030]);
        // It belongs to the resident its number names, and to no other.
        assert!(frame.portrait_of("pip").is_none());
        frame.keys = BTreeMap::from([(0, "pip".into()), (1, "moss".into())]);
        assert!(frame.portrait_of("pip").is_some());
        assert!(frame.portrait_of("moss").is_none());
        // A colour past the palette, or a figure without a column, is not a frame.
        let at = packet.len() - 9;
        let mut wrong = packet.clone();
        wrong[at] = 3;
        assert!(Frame::paint(&wrong).is_none());
        let mut narrow = packet.clone();
        narrow[24] = 0;
        assert_eq!(packet[24], 3);
        assert!(Frame::paint(&narrow).is_none());
        packet.truncate(packet.len() - 6);
        assert!(Frame::paint(&packet).is_none());
    }

    #[test]
    fn the_hover_ring_is_one_creature_pixel_round_the_body_and_two_when_pressed() {
        let mut frame = Frame::paint(&[5, 0, 5, 0, 0, 0, 0, 255, 0, 0, 0, 0, 0, 0]).unwrap();
        frame.keys = BTreeMap::from([(0, "pip".into())]);
        frame.pixels.fill(0xff000001);
        frame.targets[2 * 5 + 2] = 101;
        frame.figure_px[0] = 1;
        let (area, pixels) = frame.outline(101, 0xffabcdef, false).unwrap();
        assert_eq!(area, [1, 1, 3, 3]);
        let ring = 0xffabcdef;
        let own = 0xff000001;
        assert_eq!(
            pixels,
            [ring, ring, ring, ring, own, ring, ring, ring, ring]
        );
        let (area, pixels) = frame.outline(101, ring, true).unwrap();
        assert_eq!(area, [0, 0, 5, 5]);
        assert_eq!(pixels.iter().filter(|&&p| p == ring).count(), 24);
        assert!(frame.outline(102, ring, false).is_none());
    }

    #[test]
    fn edge_marks_stay_whole_where_the_sky_and_its_lights_soften() {
        let mut packet = vec![4, 0, 1, 0, 0, 0, 0, 255, 0, 0, 0, 0];
        // One light over the first two pixels, then one edge mark over the last two.
        packet.extend([1, 0, 0, 0, 0, 0, 2, 0, 1, 0, 0x30, 0x20, 0x10, 0xff, 255, 0]);
        packet.extend([
            0x45, 1, 0, 2, 0, 0, 0, 2, 0, 1, 0, 0x68, 0xaf, 0xe0, 0xff, 255, 0,
        ]);
        let frame = Frame::paint(&packet).unwrap();
        assert_eq!(frame.pixels, [0x102030, 0x102030, 0xffe0af68, 0xffe0af68]);
        packet.truncate(packet.len() - 1);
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
        // The next frame is due whenever the reader says, within ten minutes, never at once.
        for due in [0u32, 600_001] {
            let mut late = packet.clone();
            late.push(0x4d);
            late.extend(due.to_le_bytes());
            assert!(Frame::paint(&late).is_none());
        }
        packet.push(0x4d);
        packet.extend(4_217u32.to_le_bytes());
        let frame = Frame::paint(&packet).unwrap();
        assert_eq!(frame.due, Some(4_217));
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

    // A picture of flat faces the full height of the picture: (left, width, colour or None to
    // leave the face's colours out, as a part does outside its areas).
    fn flat_faces(width: u8, height: u8, faces: &[(f32, f32, Option<u32>)]) -> Vec<u8> {
        let mut packet = vec![
            width,
            0,
            height,
            0,
            0,
            0,
            0,
            255,
            0,
            0,
            faces.len() as u8,
            0,
        ];
        for &(left, across, colour) in faces {
            for n in [1f32, 0., 0., 1., left, 0., across, f32::from(height)] {
                packet.extend(n.to_le_bytes());
            }
            packet.extend([1, 0, 0]);
            match colour {
                Some(colour) => {
                    packet.push(1);
                    packet.extend(colour.to_le_bytes());
                }
                None => packet.push(0),
            }
        }
        packet.extend([0, 0]);
        packet
    }

    fn part_of(base: u32, areas: &[[u16; 4]], picture: &[u8]) -> Vec<u8> {
        let mut packet = vec![0, 0];
        packet.extend(base.to_le_bytes());
        packet.extend((areas.len() as u16).to_le_bytes());
        for area in areas {
            for n in area {
                packet.extend(n.to_le_bytes());
            }
        }
        packet.extend(picture);
        packet
    }

    #[test]
    fn the_skys_smallest_star_says_how_long_its_largest_is() {
        let sky = |patches: &[[i16; 4]]| {
            let mut packet = vec![60, 0, 40, 0, 0, 0, 0, 255, patches.len() as u8, 0];
            for patch in patches {
                packet.extend(patch.iter().flat_map(|n| n.to_le_bytes()));
                packet.extend(0xff_e6_e6_f5u32.to_le_bytes());
                packet.extend([255, 0]);
            }
            packet.extend([0, 0, 0, 0]);
            Frame::paint(&packet).unwrap().longest_star()
        };
        // A row of the sky, a large star's rays under its bright middle, and a small star.
        let night = [[0, 0, 60, 3], [9, 12, 27, 9], [18, 12, 9, 9], [30, 3, 4, 4]];
        assert_eq!(sky(&night), 27);
        assert_eq!(sky(&night[..2]), 0, "a day without stars");
    }

    #[test]
    fn a_checker_paints_whole_cells_of_the_skys_lattice_from_its_first() {
        // A sky two device pixels a pixel, its lattice shifted one each way: the patch's corner
        // (1, 3) is on it, and its first cell (column 0, row 1) is odd, so it is left out.
        let mut packet = vec![12, 0, 9, 0, 0, 0, 0, 255, 1, 0];
        for n in [1i16, 3, 8, 4] {
            packet.extend(n.to_le_bytes());
        }
        packet.extend(0xff_20_30_40u32.to_le_bytes());
        packet.extend([255, 2 | 0x80]);
        packet.extend([0, 0, 0, 0]);
        let frame = Frame::paint(&packet).unwrap();
        for y in 0..9 {
            for x in 0..12 {
                let inside = (1..9).contains(&x) && (3..7).contains(&y);
                let cell = (x as i32 - 1).div_euclid(2) + (y as i32 - 1).div_euclid(2);
                let painted = frame.pixels[y * 12 + x] & 0xffffff != 0;
                assert_eq!(painted, inside && cell % 2 == 0, "pixel {x}, {y}");
            }
        }
        // Without the top bit the first cell is painted, the checker the other way about.
        let even = packet.len() - 5;
        packet[even] = 2;
        let frame = Frame::paint(&packet).unwrap();
        assert!(frame.pixels[3 * 12 + 1] & 0xffffff != 0);
        assert!(frame.pixels[3 * 12 + 3] & 0xffffff == 0);
    }

    #[test]
    fn a_part_redraws_only_its_areas_and_the_held_picture_becomes_the_new_one() {
        let (red, blue, green) = (0xff0000ffu32, 0xffff0000u32, 0xff00ff00u32);
        let before = flat_faces(6, 2, &[(0., 2., Some(red)), (4., 2., Some(blue))]);
        let after = flat_faces(6, 2, &[(0., 2., Some(red)), (4., 2., Some(green))]);
        let Some(Picture::Whole(mut held)) = Picture::unpack(&before) else {
            panic!("a whole picture")
        };
        let whole = Frame::paint(&after).unwrap();
        // The red face lies outside the area and comes without its colours.
        let sent = flat_faces(6, 2, &[(0., 2., None), (4., 2., Some(green))]);
        let Some(Picture::Part(part)) = Picture::unpack(&part_of(5, &[[3, 0, 3, 2]], &sent)) else {
            panic!("a part")
        };
        assert_eq!(part.base, 5);
        assert_eq!(part.areas(), [[3, 0, 3, 2]]);
        held.apply(part).unwrap();
        assert!(*held == whole);
        assert_eq!(held.pixels[0], red);
        assert_eq!(held.pixels[5], green);
    }

    #[test]
    fn a_part_that_does_not_fit_the_held_picture_leaves_it_alone() {
        let before = flat_faces(6, 2, &[(0., 2., Some(0xff0000ff))]);
        let mut held = Frame::paint(&before).unwrap();
        let wider = flat_faces(7, 2, &[(0., 2., Some(0xff00ff00))]);
        let Some(Picture::Part(part)) = Picture::unpack(&part_of(1, &[[0, 0, 2, 2]], &wider))
        else {
            panic!("a part")
        };
        assert!(held.apply(part).is_none());
        assert!(held == Frame::paint(&before).unwrap());
        // At another step it does not fit either.
        let same = flat_faces(6, 2, &[(0., 2., Some(0xff00ff00))]);
        let Some(Picture::Part(part)) = Picture::unpack(&part_of(1, &[[0, 0, 2, 2]], &same)) else {
            panic!("a part")
        };
        let part = part.for_pane(12, 4).unwrap();
        assert!(held.apply(part).is_none());
    }

    #[test]
    fn a_face_sent_without_its_pixels_may_not_lie_in_an_area() {
        // A textured face 2 by 2 at the left, sent by its size alone.
        let mut packet = vec![4, 0, 2, 0, 0, 0, 0, 255, 0, 0, 1, 0];
        for n in [1f32, 0., 0., 1., 0., 0., 2., 2.] {
            packet.extend(n.to_le_bytes());
        }
        packet.extend([1, 255, 255, 2, 0, 2, 0, 0]);
        packet.extend([0, 0]);
        assert!(matches!(
            Picture::unpack(&part_of(1, &[[2, 0, 2, 2]], &packet)),
            Some(Picture::Part(_))
        ));
        assert!(Picture::unpack(&part_of(1, &[[1, 0, 2, 2]], &packet)).is_none());
        // A whole picture never leaves a face's pixels out.
        assert!(Frame::paint(&packet).is_none());
    }

    #[test]
    fn a_face_may_bring_only_the_rows_that_its_area_reaches() {
        // One face over the whole picture, a row of each colour, its last two rows redrawn.
        let colours = [0xff0000ffu32, 0xffff0000, 0xff00ff00, 0xffffffff];
        let picture = |rows: &[u16], texels: &[u8]| {
            let mut packet = vec![2, 0, 4, 0, 0, 0, 0, 255, 0, 0, 1, 0];
            for n in [1f32, 0., 0., 1., 0., 0., 2., 4.] {
                packet.extend(n.to_le_bytes());
            }
            packet.push(0);
            for n in rows {
                packet.extend(n.to_le_bytes());
            }
            packet.extend(texels);
            packet.push(4);
            for colour in colours {
                packet.extend(colour.to_le_bytes());
            }
            packet.extend([0, 0]);
            packet
        };
        let before = picture(&[1, 2, 4], &[1, 1, 2, 2, 1, 1, 1, 1]);
        let after = picture(&[1, 2, 4], &[1, 1, 2, 2, 3, 3, 4, 4]);
        let part = |from, texels: &[u8]| {
            let rows = [0xfffe, 2, 4, from, texels.len() as u16 / 2];
            Picture::unpack(&part_of(5, &[[0, 2, 2, 2]], &picture(&rows, texels)))
        };
        let Some(Picture::Part(sent)) = part(2, &[3, 3, 4, 4]) else {
            panic!("a part")
        };
        let mut held = Frame::paint(&before).unwrap();
        held.apply(sent).unwrap();
        assert!(held == Frame::paint(&after).unwrap());
        // Rows that do not reach all of the area, or run past the face, and a whole picture of some.
        assert!(part(3, &[4, 4]).is_none() && part(2, &[3, 3]).is_none());
        assert!(part(3, &[3, 3, 4, 4]).is_none() && part(0, &[]).is_none());
        assert!(Frame::paint(&picture(&[0xfffe, 2, 4, 0, 4], &[1; 8])).is_none());
    }
}
