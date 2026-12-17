use super::*;
use crate::blocks::Frame;

pub(super) const BAND: i32 = 58;
pub(super) const FLAT: i32 = 144;
pub(super) const ISO: i32 = 145;
pub(super) const MAP: i32 = 146;
pub(super) const LEFT: i32 = 147;
pub(super) const RIGHT: i32 = 148;
pub(super) const STYLE: i32 = 149;
pub(super) const LIGHT: i32 = 150;
pub(super) const EYE: i32 = 151;
pub(super) const ANGLE: i32 = 152;
pub(super) const CONTROLS: &[i32] = &[FLAT, ISO, LEFT, RIGHT, MAP, EYE, ANGLE, STYLE, LIGHT];
const KITS: [&str; 5] = ["Deco Silver", "Deco Rose", "Neon", "Lantern", "Terrace"];

pub(super) fn controls(t: &mut Template) {
    for (id, label) in [
        (FLAT, "2D"),
        (ISO, "Isometric"),
        (LEFT, "Rotate left"),
        (RIGHT, "Rotate right"),
        (MAP, "Map"),
        (EYE, "Raised"),
        (ANGLE, "Diagonal"),
        (STYLE, "Deco Silver"),
        (LIGHT, "Night"),
    ] {
        t.add(id, 0x80, label, 0x10000, false);
    }
}
pub(super) fn layout(width: i32, y: i32, place: &impl Fn(i32, i32, i32, i32, i32)) {
    let row = |ids: &[i32], widths: &[i32], top: i32| {
        let gap = if width < 465 { 2 } else { 8 };
        let mut x = (width - widths.iter().sum::<i32>() - gap * (widths.len() as i32 - 1)) / 2;
        for (&id, &size) in ids.iter().zip(widths) {
            place(id, x, top, size, 25);
            x += size + gap;
        }
    };
    row(&CONTROLS[..5], &[38, 122, 27, 27, 61], y + 2);
    row(&CONTROLS[5..], &[76, 90, 113, 70], y + 29);
}

#[derive(Clone, Copy, PartialEq, Eq)]
struct Pose {
    quarter: i32,
    corner: bool,
    raised: bool,
}
impl Pose {
    fn point(self) -> [f32; 2] {
        [
            self.quarter as f32 + if self.corner { 0.5 } else { 0. },
            if self.raised { 1. } else { 0. },
        ]
    }
    fn isometric(self) -> bool {
        self.corner && self.raised
    }
}
#[link(name = "user32")]
unsafe extern "system" {
    fn SetCapture(w: Handle) -> Handle;
    fn GetCapture() -> Handle;
    fn ReleaseCapture() -> i32;
}
struct Drag {
    x: i32,
    y: i32,
    turn: f32,
    down: u8,
    revision: u64,
    delta: Option<f32>,
}
struct Glide {
    start: Instant,
    from: [f32; 2],
}
#[derive(Clone, Copy, PartialEq, Eq)]
struct View {
    width: i32,
    height: i32,
    room: i32,
    sky_width: i32,
    sky_height: i32,
    facing: i32,
    eye: i32,
    turn: i32,
    lift: i32,
    mode: u8,
    style: usize,
    day: bool,
    time: u32,
    greeting: (usize, u8),
}

impl View {
    fn sky(&self) -> (i32, i32, i32, i32, i32, usize, bool, u8) {
        (
            self.width,
            self.height,
            self.room,
            self.sky_width,
            self.sky_height,
            self.style,
            self.day,
            self.mode,
        )
    }
}

pub(super) struct Camera {
    pose: Pose,
    before_iso: Pose,
    map: bool,
    style: usize,
    day: bool,
    glide: Option<Glide>,
    drag: Option<Drag>,
    origin: Instant,
    greeted: Option<(usize, Instant)>,
    animate: bool,
    last: Option<View>,
    serial: u64,
    pending: Option<(u64, View)>,
    mini: bool,
}

impl Default for Camera {
    fn default() -> Self {
        Self {
            pose: Pose {
                quarter: 0,
                corner: true,
                raised: true,
            },
            before_iso: Pose {
                quarter: 0,
                corner: false,
                raised: false,
            },
            map: false,
            style: 0,
            day: false,
            glide: None,
            drag: None,
            origin: Instant::now(),
            greeted: None,
            animate: paint::motion(),
            last: None,
            serial: 0,
            pending: None,
            mini: false,
        }
    }
}

impl Camera {
    pub(super) fn mapped(&self) -> bool {
        self.map
    }
    pub(super) fn greet(&mut self, index: usize) {
        self.greeted = self.animate.then(|| (index + 1, Instant::now()));
    }
    fn greeting(&self) -> (usize, u8) {
        let Some((resident, start)) = self.greeted else {
            return (0, 0);
        };
        let t = start.elapsed().as_millis();
        let steps = ((t / 80) + 1).min(4).min(1660u128.saturating_sub(t) / 80);
        if steps == 0 || self.map {
            (0, 0)
        } else {
            (resident, steps as u8)
        }
    }
    pub(super) fn reset(&mut self) {
        self.greeted = None;
        self.last = None;
        self.pending = None;
        self.mini = false;
        scene::clear_frames();
    }
    fn point(&self) -> [f32; 2] {
        let to = self.pose.point();
        if let Some(drag) = &self.drag
            && let Some(delta) = drag.delta
        {
            return [drag.turn + delta, to[1]];
        }
        let Some(glide) = &self.glide else { return to };
        let elapsed = glide.start.elapsed().as_secs_f32();
        let turn = if (glide.from[0] - to[0]).abs() > 0.5 {
            0.620
        } else {
            0.380
        };
        std::array::from_fn(|i| {
            let t = (elapsed / [turn, 0.420][i]).min(1.);
            let ease = if t < 0.5 {
                4. * t.powi(3)
            } else {
                1. - 4. * (1. - t).powi(3)
            };
            glide.from[i] + (to[i] - glide.from[i]) * ease
        })
    }
    fn adjust(&mut self, id: i32) {
        let from = self.point();
        let old = self.pose;
        match id {
            MAP => self.map = !self.map,
            FLAT => {
                self.map = false;
                self.pose.corner = false;
                self.pose.raised = false;
            }
            ISO => {
                self.map = false;
                if !self.pose.isometric() {
                    self.before_iso = self.pose;
                }
                self.pose.corner = true;
                self.pose.raised = true;
            }
            LEFT => self.pose.quarter -= 1,
            RIGHT => self.pose.quarter += 1,
            STYLE => self.style = (self.style + 1) % KITS.len(),
            LIGHT => self.day = !self.day,
            _ => return,
        }
        if old != self.pose && self.animate {
            self.glide = Some(Glide {
                start: Instant::now(),
                from,
            });
        }
        if matches!(id, STYLE | LIGHT) {
            self.mini = false;
            scene::drop_mini();
        }
    }
    pub(super) fn sync(&self, window: &Window) {
        paint::lighting(window.0, self.day);
        let active = if self.map {
            MAP
        } else if self.pose.isometric() {
            ISO
        } else if !self.pose.raised && !self.pose.corner {
            FLAT
        } else {
            0
        };
        scene::highlight(active);
        window.text(EYE, if self.pose.raised { "Raised" } else { "Level" });
        window.text(
            ANGLE,
            if self.pose.corner {
                "Diagonal"
            } else {
                "Straight"
            },
        );
        window.text(STYLE, KITS[self.style]);
        window.text(LIGHT, if self.day { "Day" } else { "Night" });
        window.repaint(CONTROLS);
    }
    fn view(&self, window: &Window) -> Option<View> {
        let mut r = Rect::default();
        if unsafe { GetClientRect(window.child(SKY), &mut r) } == 0 || r.right < 1 || r.bottom < 1 {
            return None;
        }
        let ratio = (3_000_000. / (r.right as f64 * r.bottom as f64))
            .sqrt()
            .min(1.)
            .min(4096. / r.right as f64)
            .min(4096. / r.bottom as f64);
        let [turn, lift] = self.point();
        let ms = if self.animate {
            self.origin.elapsed().as_millis() as u32
        } else {
            0
        };
        let mut client = Rect::default();
        unsafe {
            GetClientRect(window.0, &mut client);
        }
        let dpi = unsafe { GetDpiForWindow(window.0) }.max(96) as i32;
        let stacked = client.right * 96 / dpi < 760;
        let scale = |n: i32| ((n as f64 * ratio) as i32).clamp(1, 8192);
        let [facing, eye] = self.pose.point();
        let cadence = if self
            .glide
            .as_ref()
            .is_some_and(|g| g.start.elapsed().as_millis() < 2700)
        {
            50
        } else {
            125
        };
        Some(View {
            width: scale(r.right),
            height: scale(r.bottom),
            room: scale(r.bottom - BAND * dpi / 96),
            sky_width: scale(client.right.max(r.right)),
            sky_height: if stacked {
                scale(r.bottom)
            } else {
                scale(client.bottom.max(r.bottom))
            },
            facing: ((facing * 1000.).round() as i32).rem_euclid(4000),
            eye: (eye * 1000.) as i32,
            turn: ((turn * 1000.).round() as i32).rem_euclid(4000),
            lift: if self.map {
                1000
            } else {
                (lift * 1000.).round() as i32
            },
            mode: u8::from(self.map),
            style: self.style,
            day: self.day,
            time: ms / cadence * cadence,
            greeting: self.greeting(),
        })
    }
}

impl App {
    pub(super) fn release_pointer(&mut self) {
        self.town.camera.drag = None;
        if unsafe { GetCapture() } == self.window.child(SKY) {
            unsafe {
                ReleaseCapture();
            }
        }
    }
    pub(super) fn scene_input(&mut self, msg: &Message) -> Outcome<bool> {
        let sky = self.window.child(SKY);
        if self.town.camera.drag.is_some() && unsafe { GetCapture() } != sky {
            self.town.camera.drag = None;
        }
        if msg.hwnd != sky || !matches!(msg.kind, 0x200..=0x202) {
            return Ok(false);
        }
        let x = msg.l as i16 as i32;
        let y = (msg.l >> 16) as i16 as i32;
        let camera = &mut self.town.camera;
        if msg.kind == 0x201 {
            unsafe {
                SetCapture(sky);
            }
            camera.drag = Some(Drag {
                x,
                y,
                down: scene::hit(sky, x, y),
                turn: camera.point()[0],
                revision: self.town.revision,
                delta: None,
            });
            return Ok(true);
        }
        let Some(drag) = &mut camera.drag else {
            return Ok(false);
        };
        let dpi = unsafe { GetDpiForWindow(sky) }.max(96) as f32;
        if drag.delta.is_some() || (x - drag.x).abs().max((y - drag.y).abs()) as f32 > dpi / 20. {
            drag.delta = Some((drag.x - x) as f32 * 96. / (dpi * 200.));
        }
        if msg.kind == 0x202 {
            let click = drag.down;
            let revision = drag.revision;
            let moved = drag.delta.is_some();
            if moved {
                let from = camera.point();
                camera.pose.quarter =
                    (from[0] - if camera.pose.corner { 0.5 } else { 0. }).round() as i32;
                camera.glide = camera.animate.then(|| Glide {
                    start: Instant::now(),
                    from,
                });
            }
            self.release_pointer();
            if !moved && revision == self.town.revision && click == scene::hit(sky, x, y) {
                self.scene_press(click)?;
            }
        }
        self.draw_blocks()?;
        Ok(true)
    }
    pub(super) fn move_camera(&mut self, id: i32) -> Outcome {
        let camera = &mut self.town.camera;
        camera.adjust(id);
        if id == MAP {
            camera.mini = false;
            scene::drop_mini();
        }
        camera.sync(&self.window);
        self.draw_blocks()
    }
    pub(super) fn lens_key(&mut self, key: usize) -> Outcome {
        let camera = &mut self.town.camera;
        if key == 0x49 && (!camera.pose.isometric() || camera.map) {
            return self.move_camera(ISO);
        }
        let from = camera.point();
        camera.map = false;
        match key {
            0x49 => {
                camera.pose = Pose {
                    quarter: camera.pose.quarter,
                    ..camera.before_iso
                };
            }
            0x45 => camera.pose.raised = !camera.pose.raised,
            0x43 => camera.pose.corner = !camera.pose.corner,
            _ => return Ok(()),
        }
        if camera.animate {
            camera.glide = Some(Glide {
                start: Instant::now(),
                from,
            });
        }
        camera.sync(&self.window);
        self.draw_blocks()
    }
    pub(super) fn draw_blocks(&mut self) -> Outcome {
        if !self.town.open
            || !self.connected
            || self.loading
            || self.town.revision != self.feed.revision
            || unsafe { paint::IsIconic(self.window.0) } != 0
        {
            return Ok(());
        }
        let camera = &mut self.town.camera;
        if camera.pending.is_some() {
            return Ok(());
        }
        let Some(mut v) = camera.view(&self.window) else {
            return Ok(());
        };
        if camera.last == Some(v) {
            if camera.mini || camera.map || self.check || !scene::has_room(self.window.child(SKY)) {
                return Ok(());
            }
            v = View {
                width: 264,
                height: 178,
                room: 178,
                sky_width: 264,
                sky_height: 178,
                turn: 500,
                lift: 1000,
                mode: 2,
                time: 0,
                ..v
            };
        }
        camera.serial += 1;
        camera.pending = Some((camera.serial, v));
        self.reader.send(format!(
            "blocks {} {} {} {} {} {} {} {} {} {} {} {} {} {} {} {} {} {}",
            self.town.revision,
            camera.serial,
            v.width,
            v.height,
            v.turn,
            v.lift,
            v.mode,
            v.style,
            u8::from(v.day),
            v.time,
            v.room,
            v.sky_width,
            v.sky_height,
            v.facing,
            v.eye,
            u8::from(camera.animate),
            v.greeting.0,
            v.greeting.1
        ))
    }
    pub(super) fn blocks(
        &mut self,
        revision: u64,
        serial: u64,
        data: Option<Frame>,
    ) -> Outcome<bool> {
        let camera = &mut self.town.camera;
        let Some((id, view)) = camera.pending else {
            return Ok(false);
        };
        if revision != self.town.revision || serial != id {
            return Ok(false);
        }
        camera.pending = None;
        if revision != self.feed.revision || self.loading {
            return Ok(false);
        }
        if view.style != camera.style
            || view.day != camera.day
            || (view.mode != 2 && view.mode != u8::from(camera.map))
        {
            return Ok(false);
        }
        let data =
            data.filter(|f| f.width == view.width as usize && f.height == view.height as usize);
        if view.mode == 2 {
            camera.mini = true;
            scene::set_mini(data);
        } else {
            if self.check && !data.as_ref().is_some_and(|frame| frame.marker(0).is_some()) {
                return Err("Habitat did not draw Pip or the workshop.");
            }
            let repaint_band = camera.last.is_none_or(|old| old.sky() != view.sky());
            camera.last = Some(view);
            scene::set_frame(data, view.mode == 1, view.room as usize, view.day);
            if self.town.open && repaint_band {
                self.window.repaint(CONTROLS);
            }
        }
        if self.town.open {
            self.window.repaint(&[SKY]);
        }
        // A timer tick during rasterization is coalesced. Queue the next turn immediately
        // while the camera is moving, keeping at most one outstanding frame.
        if self.town.open
            && view.mode != 2
            && camera.drag.is_none()
            && (view.turn != view.facing || (view.mode == 0 && view.lift != view.eye))
        {
            self.draw_blocks()?;
        }
        if self.check && self.sample && revision == 1 {
            return self.check_feed();
        }
        Ok(false)
    }
}
