use std::io::{Cursor, Read};

pub struct Frame {
    pub width: usize,
    pub height: usize,
    pub pixels: Vec<u32>,
    targets: Vec<u8>,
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

    pub fn target(&self, x: usize, y: usize) -> u8 {
        if x >= self.width || y >= self.height {
            return 0;
        }
        self.targets[y * self.width + x]
    }

    pub fn marker(&self, index: usize) -> Option<(usize, usize)> {
        let building = u8::try_from(index + 1).ok()?;
        let figure = building.checked_add(100)?;
        let n = self
            .targets
            .iter()
            .position(|&id| id == figure)
            .or_else(|| self.targets.iter().position(|&id| id == building))?;
        let row = n / self.width;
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
        if width == 0 || height == 0 || width > 4096 || height > 4096 || width * height > 3_000_000
        {
            return None;
        }
        let background = input.color()?;
        let mut frame = Self {
            width,
            height,
            pixels: vec![background & 0xffffff; width * height],
            targets: vec![0; width * height],
        };
        let mut budget = 64_000_000usize;
        frame.patches(&mut input, &mut budget)?;
        let mut textures = Vec::new();
        for _ in 0..input.short()? {
            let [a, b, c, d, e, f, w, h] = input.geometry()?;
            let hit = input.byte()?;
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
                    }
                }
            }
        }
        frame.patches(&mut input, &mut budget)?;
        (input.0.position() == bytes.len() as u64).then_some(frame)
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
