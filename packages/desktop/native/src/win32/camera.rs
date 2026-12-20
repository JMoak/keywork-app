use super::*;
use crate::blocks::Frame;

pub(super) const BAND: i32 = 30;
pub(super) const FLAT: i32 = 144;
pub(super) const ISO: i32 = 145;
pub(super) const MAP: i32 = 146;
pub(super) const LEFT: i32 = 147;
pub(super) const RIGHT: i32 = 148;
pub(super) const STYLE: i32 = 149;
pub(super) const LIGHT: i32 = 150;
pub(super) const EYE: i32 = 151;
pub(super) const ANGLE: i32 = 152;
pub(super) const VIEW: i32 = 153;
pub(super) const CONTROLS: &[i32] = &[LEFT, RIGHT, VIEW, STYLE, LIGHT, MAP];
const KITS: [&str; 5] = ["Deco Silver", "Deco Rose", "Neon", "Lantern", "Terrace"];

pub(super) fn controls(t: &mut Template) {
    for (id, label) in [
        (LEFT, "Turn left"),
        (RIGHT, "Turn right"),
        (VIEW, "Straight"),
        (STYLE, KITS[0]),
        (LIGHT, "Night"),
        (MAP, "Map"),
    ] {
        t.add(id, 0x80, label, 0x10000, false);
    }
}
#[derive(Clone, Copy, PartialEq, Eq)]
enum Light {
    Night,
    Day,
    Clock,
    App,
}

impl Light {
    fn next(self) -> Self {
        match self {
            Self::Night => Self::Day,
            Self::Day => Self::Clock,
            Self::Clock => Self::App,
            Self::App => Self::Night,
        }
    }
    fn label(self) -> &'static str {
        match self {
            Self::Night => "Night",
            Self::Day => "Day",
            Self::Clock => "Clock",
            Self::App => "With the app",
        }
    }
    fn daylight(self) -> bool {
        match self {
            Self::Night => false,
            Self::Day => true,
            Self::Clock => (5..18).contains(&local_time()[4]),
            Self::App => apps_use_light_theme(),
        }
    }
}

fn local_time() -> [u16; 8] {
    let mut local = [0; 8];
    unsafe {
        GetLocalTime(local.as_mut_ptr());
    }
    local
}

fn until_light_change([_, _, _, _, hour, minute, second, ms]: [u16; 8]) -> u32 {
    let next = match hour {
        0..5 => 5,
        5..18 => 18,
        _ => 24 + 5,
    };
    u32::from(next - hour) * 3_600_000
        - u32::from(minute) * 60_000
        - u32::from(second) * 1_000
        - u32::from(ms)
}

#[link(name = "kernel32")]
unsafe extern "system" {
    fn GetLocalTime(time: *mut u16);
}
#[link(name = "advapi32")]
unsafe extern "system" {
    fn RegGetValueW(
        key: Handle,
        path: *const u16,
        name: *const u16,
        flags: u32,
        kind: *mut u32,
        value: *mut u32,
        bytes: *mut u32,
    ) -> i32;
}
fn apps_use_light_theme() -> bool {
    const CURRENT_USER: Handle = 0x80000001u32 as i32 as Handle;
    const DWORD: u32 = 0x10;
    let path = wide(r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize");
    let mut light = 0;
    let mut bytes = 4;
    let status = unsafe {
        RegGetValueW(
            CURRENT_USER,
            path.as_ptr(),
            wide("AppsUseLightTheme").as_ptr(),
            DWORD,
            std::ptr::null_mut(),
            &mut light,
            &mut bytes,
        )
    };
    status == 0 && light != 0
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
    down: Option<scene::Hit>,
    revision: u64,
    delta: Option<f32>,
}
struct Glide {
    start: Instant,
    from: [f32; 2],
}
#[derive(Clone, Copy, PartialEq, Eq, Default)]
struct View {
    width: i32,
    height: i32,
    room: i32,
    fade: usize,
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
    chosen: usize,
    animate: bool,
    forced: Option<[u32; 4]>,
}

impl View {
    fn packet(self, revision: u64, serial: u64) -> String {
        let mut packet = format!(
            "blocks {} {} {} {} {} {} {} {} {} {} {} {} {} {} {} {} {} {} {}",
            revision,
            serial,
            self.width,
            self.height,
            self.turn,
            self.lift,
            self.mode,
            self.style,
            u8::from(self.day),
            self.time,
            self.room,
            self.sky_width,
            self.sky_height,
            self.facing,
            self.eye,
            u8::from(self.animate),
            self.greeting.0,
            self.greeting.1,
            self.chosen
        );
        if let Some([canvas, text, highlight, gray]) = self.forced {
            use std::fmt::Write;
            write!(packet, " 1 {canvas} {text} {highlight} {gray}").unwrap();
        }
        packet
    }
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
    light: Light,
    day: bool,
    glide: Option<Glide>,
    drag: Option<Drag>,
    origin: Instant,
    greeted: Option<(usize, Instant)>,
    animate: bool,
    cadence: Option<u32>,
    last: Option<View>,
    serial: u64,
    pending: Option<(u64, View)>,
}

impl Default for Camera {
    fn default() -> Self {
        Self {
            pose: Pose {
                quarter: 0,
                corner: false,
                raised: false,
            },
            before_iso: Pose {
                quarter: 0,
                corner: false,
                raised: false,
            },
            map: false,
            style: 0,
            light: Light::Night,
            day: false,
            glide: None,
            drag: None,
            origin: Instant::now(),
            greeted: None,
            animate: paint::motion(),
            cadence: None,
            last: None,
            serial: 0,
            pending: None,
        }
    }
}

impl Camera {
    pub(super) fn discard_pending(&mut self) {
        self.pending = None;
    }

    pub(super) fn set_motion(&mut self, animate: bool) {
        if self.animate != animate {
            self.animate = animate;
            self.cadence = None;
            self.glide = None;
            self.greeted = None;
            self.pending = None;
            self.last = None;
        }
    }
    fn needs_frame(&self, mut view: View, moving: bool) -> bool {
        if self.pending.is_some() {
            return false;
        }
        let Some(last) = self.last else { return true };
        if moving && self.cadence.is_none() && view.greeting.1 == 0 {
            view.time = last.time;
        }
        last != view
    }
    fn timer_delay(&self) -> Option<u32> {
        if self.pending.is_some() {
            return None;
        }
        if self.animate {
            if self.drag.is_none()
                && self
                    .last
                    .is_some_and(|v| v.mode == 0 && (v.turn != v.facing || v.lift != v.eye))
            {
                return Some(32);
            }
            let greeting = self.greeting().1 != 0 || self.last.is_some_and(|v| v.greeting.1 != 0);
            if let Some(step) = if greeting { Some(50) } else { self.cadence } {
                let elapsed = self.origin.elapsed().as_millis() as u32;
                return Some(step - elapsed % step);
            }
        }
        (self.light == Light::Clock).then(|| until_light_change(local_time()))
    }
    pub(super) fn description(&self) -> String {
        if self.map {
            return "the map of your machines".to_owned();
        }
        let side = if self.pose.corner {
            "corner"
        } else {
            ["front", "right", "back", "left"][self.pose.quarter.rem_euclid(4) as usize]
        };
        format!("the stead seen from the {side}; left and right arrows turn it")
    }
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
    pub(super) fn new_revision(&mut self, same_roster: bool) {
        self.last = None;
        self.pending = None;
        self.cadence = None;
        if !same_roster {
            self.greeted = None;
            scene::change_roster();
        }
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
            VIEW => {
                self.map = false;
                if !self.pose.isometric() {
                    self.before_iso = self.pose;
                }
                (self.pose.corner, self.pose.raised) = match (self.pose.corner, self.pose.raised) {
                    (false, false) => (true, false),
                    (true, false) => (false, true),
                    (false, true) => (true, true),
                    (true, true) => (false, false),
                };
            }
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
            LIGHT => {
                self.light = self.light.next();
                self.day = self.light.daylight();
            }
            _ => return,
        }
        if old != self.pose && self.animate {
            self.glide = Some(Glide {
                start: Instant::now(),
                from,
            });
        }
    }
    pub(super) fn refresh_light(&mut self, window: &Window) {
        let day = self.light.daylight();
        if self.day != day {
            self.day = day;
            self.sync(window);
        }
    }
    fn view_names(&self) -> (&'static str, &'static str) {
        match (self.pose.corner, self.pose.raised) {
            (false, false) => ("Straight", "Corner"),
            (true, false) => ("Corner", "Raised"),
            (false, true) => ("Raised", "Isometric"),
            (true, true) => ("Isometric", "Straight"),
        }
    }

    pub(super) fn name_controls(&self, names: &access::Names) -> Outcome {
        let (view, next) = self.view_names();
        names.label(VIEW, &format!("{view} town view, switch to {next}"))?;
        names.label(
            STYLE,
            &format!("building style {}, press for the next", KITS[self.style]),
        )?;
        names.label(
            LIGHT,
            &format!(
                "{} lighting, switch to {}",
                self.light.label(),
                self.light.next().label()
            ),
        )?;
        names.label(
            MAP,
            if self.map {
                "the map of your machines: press to step into the town"
            } else {
                "the town: press to step back to the map of your machines"
            },
        )
    }

    pub(super) fn sync(&self, window: &Window) {
        paint::lighting(window.0, self.day, self.style);
        scene::highlight(if self.map { MAP } else { 0 });
        window.text(VIEW, self.view_names().0);
        window.text(STYLE, KITS[self.style]);
        window.text(LIGHT, self.light.label());
        if room::tools() {
            layout(window.0);
        }
        window.repaint(CONTROLS);
    }
    fn view(&self, window: &Window) -> Option<View> {
        let mut r = Rect::default();
        if unsafe { GetClientRect(window.child(SKY), &mut r) } == 0 || r.right < 1 || r.bottom < 1 {
            return None;
        }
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
        let dimension = |n: i32| n.clamp(1, 8192);
        let [facing, eye] = self.pose.point();
        let cadence = self.cadence.unwrap_or(125);
        Some(View {
            width: dimension(r.right),
            height: dimension(r.bottom),
            room: dimension(r.bottom - (room::PLACE_LINE * dpi + 48) / 96),
            fade: if stacked {
                0
            } else {
                dimension(120 * dpi / 96) as usize
            },
            sky_width: dimension(client.right.max(r.right)),
            sky_height: if stacked {
                dimension(r.bottom)
            } else {
                dimension(client.bottom.max(r.bottom))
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
            chosen: scene::chosen_resident(),
            animate: self.animate,
            forced: paint::forced_colors(),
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
    pub(super) fn town_ready(&self) -> bool {
        self.town.open
            && !self.reviewing()
            && self.connected
            && !self.loading
            && self.town.revision == self.feed.revision
            && self.town.camera.last.is_some()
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
        let ready = self.town_ready();
        let camera = &mut self.town.camera;
        if msg.kind == 0x201 {
            self.window.focus(SKY);
            unsafe {
                SetCapture(sky);
            }
            camera.drag = Some(Drag {
                x,
                y,
                down: if ready { scene::hit(sky, x, y) } else { None },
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
            let click = drag.down.take();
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
            if moved {
                self.name_town();
            }
            if !moved
                && ready
                && revision == self.town.revision
                && let Some(click) = click
                && scene::hit(sky, x, y).as_ref() == Some(&click)
            {
                self.scene_press(click)?;
            }
        }
        self.draw_blocks()?;
        Ok(true)
    }
    fn town_visible(&self) -> bool {
        self.town.open
            && (self.check
                || unsafe {
                    paint::IsIconic(self.window.0) == 0
                        && IsWindowVisible(self.window.child(SKY)) != 0
                })
    }
    pub(super) fn schedule_town(&self) {
        if self.check || moving() {
            return;
        }
        unsafe {
            if self.town_visible()
                && let Some(delay) = self.town.camera.timer_delay()
            {
                SetTimer(self.window.0, town::CLOCK, delay, 0);
            } else {
                KillTimer(self.window.0, town::CLOCK);
            }
        }
    }
    pub(super) fn town_tick(&mut self) -> Outcome {
        self.draw_blocks()?;
        self.schedule_town();
        Ok(())
    }
    pub(super) fn move_camera(&mut self, id: i32) -> Outcome {
        let camera = &mut self.town.camera;
        camera.adjust(id);
        camera.sync(&self.window);
        self.name_town();
        if id == LIGHT {
            self.schedule_town();
        }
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
        self.name_town();
        self.draw_blocks()
    }
    pub(super) fn draw_blocks(&mut self) -> Outcome {
        if moving() {
            return Ok(());
        }
        self.request_frame()
    }
    pub(super) fn request_frame(&mut self) -> Outcome {
        if !self.town_visible()
            || !self.connected
            || self.loading
            || self.town.revision != self.feed.revision
        {
            return Ok(());
        }
        let camera = &mut self.town.camera;
        if camera.light == Light::Clock {
            camera.refresh_light(&self.window);
        }
        let Some(v) = camera.view(&self.window) else {
            return Ok(());
        };
        if !camera.needs_frame(v, moving()) {
            return Ok(());
        }
        camera.serial += 1;
        camera.pending = Some((camera.serial, v));
        self.reader
            .send(v.packet(self.town.revision, camera.serial))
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
        if view.forced != paint::forced_colors()
            || view.style != camera.style
            || view.day != camera.day
            || view.mode != u8::from(camera.map)
        {
            self.draw_blocks()?;
            return Ok(false);
        }
        let data = data.and_then(|f| f.for_pane(view.width as usize, view.height as usize));
        if self.check
            && scene::resident_key(0)
                .and_then(|key| data.as_ref()?.marker_for(&key))
                .is_none()
        {
            return Err("Habitat did not draw Pip or the workshop.");
        }
        let sky_changed = camera
            .last
            .is_none_or(|old| old.sky() != view.sky() || old.forced != view.forced);
        if sky_changed && let Some(frame) = &data {
            paint::sky(self.window.0, scene::sky_top(frame));
        }
        camera.cadence = data.as_ref().and_then(|f| f.cadence);
        camera.last = Some(view);
        if scene::set_frame(data, view.room as usize, view.day, view.fade) {
            if self.town.tools {
                room::track_names();
                self.window.repaint(CONTROLS);
            }
            self.window.repaint(&[SKY]);
        }
        // A timer tick during rasterization is coalesced. Queue the next turn immediately
        // while the camera is moving, keeping at most one outstanding frame.
        if self.town.open
            && !moving()
            && camera.view(&self.window).is_some_and(|next| {
                View {
                    time: view.time,
                    ..next
                } != view
            })
        {
            self.draw_blocks()?;
        }
        self.schedule_town();
        if self.check && self.sample && revision == 1 {
            return self.check_feed();
        }
        Ok(false)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn contrast_changes_redraw_even_a_still_town_and_preserve_the_normal_packet() {
        let normal = View::default();
        let forced = View {
            forced: Some([0x0f, 0xffffff, 0x123456, 0x202020]),
            ..normal
        };
        let mut camera = Camera {
            last: Some(normal),
            ..Camera::default()
        };
        assert_eq!(normal.packet(1, 2).split_whitespace().count(), 20);
        assert_eq!(
            forced.packet(1, 2),
            format!("{} 1 15 16777215 1193046 2105376", normal.packet(1, 2))
        );
        assert!(camera.needs_frame(forced, false));
        camera.last = Some(forced);
        assert!(!camera.needs_frame(forced, false));
        assert!(camera.needs_frame(
            View {
                forced: Some([0, 1, 2, 3]),
                ..forced
            },
            false
        ));
        assert!(camera.needs_frame(normal, false));
    }

    #[test]
    fn a_move_advances_animation_and_a_resize_coalesces_to_the_latest_pane() {
        let first = View {
            width: 800,
            height: 500,
            room: 480,
            ..View::default()
        };
        let tick = View { time: 125, ..first };
        let mut camera = Camera {
            last: Some(first),
            ..Camera::default()
        };
        assert!(!camera.needs_frame(tick, true));
        camera.cadence = Some(125);
        assert!(camera.needs_frame(tick, true));
        camera.pending = Some((1, tick));
        let latest = View {
            width: 920,
            height: 550,
            room: 530,
            ..tick
        };
        assert!(!camera.needs_frame(latest, true));
        camera.last = camera.pending.take().map(|(_, view)| view);
        camera.cadence = None;
        assert!(camera.needs_frame(latest, true));
        camera.last = Some(latest);
        assert!(!camera.needs_frame(latest, false));
        assert!(camera.needs_frame(
            View {
                width: 921,
                ..latest
            },
            false
        ));
    }

    #[test]
    fn spoken_next_view_matches_each_turn_of_the_view_button() {
        let mut camera = Camera::default();
        for _ in 0..4 {
            let next = camera.view_names().1;
            camera.adjust(VIEW);
            assert_eq!(camera.view_names().0, next);
        }
    }

    #[test]
    fn still_town_sleeps_until_the_next_local_light_change() {
        let camera = Camera {
            animate: false,
            ..Camera::default()
        };
        assert_eq!(camera.timer_delay(), None);
        let delay = |h, m, s, ms| until_light_change([0, 0, 0, 0, h, m, s, ms]);
        assert_eq!(delay(4, 59, 59, 999), 1);
        assert_eq!(delay(5, 0, 0, 0), 13 * 3_600_000);
        assert_eq!(delay(17, 59, 59, 999), 1);
        assert_eq!(delay(18, 0, 0, 0), 11 * 3_600_000);
    }

    #[test]
    fn still_towns_stop_ticking_even_when_motion_is_allowed() {
        let mut camera = Camera {
            animate: true,
            ..Camera::default()
        };
        assert_eq!(camera.timer_delay(), None);
        for cadence in [50, 125] {
            camera.cadence = Some(cadence);
            assert!(
                camera
                    .timer_delay()
                    .is_some_and(|delay| (1..=cadence).contains(&delay))
            );
        }
        camera.new_revision(true);
        assert_eq!(camera.timer_delay(), None);
        camera.greet(0);
        assert!(camera.timer_delay().is_some());
        camera.set_motion(false);
        assert_eq!(camera.timer_delay(), None);
    }

    #[test]
    fn switching_off_motion_finishes_the_turn_and_cancels_the_greeting() {
        let mut camera = Camera {
            animate: true,
            ..Camera::default()
        };
        camera.adjust(RIGHT);
        camera.greet(0);
        assert!(camera.glide.is_some() && camera.greeted.is_some());
        camera.set_motion(false);
        assert_eq!(camera.point(), [1., 0.]);
        assert!(camera.glide.is_none() && camera.greeted.is_none());
    }
}
