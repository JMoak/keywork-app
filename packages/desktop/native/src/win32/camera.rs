use super::*;
use crate::blocks::Picture;

pub(super) const BAND: i32 = 30;
/// The camera moves in whole steps this far apart.
/// How long a turn is told to the reader: past its last step the town stands at its new side.
const GLIDE_LIFE: u128 = 1_000;
/// How many pictures the reader may draw ahead of time for one request.
const AHEAD: u32 = 16;
/// Keys for one request's pictures: the request's serial times this, plus the picture's place.
/// The reader keys what it sent alike (blocks.ts, aheadLimit).
const AHEAD_KEYS: u32 = 64;
/// How far the pointer travels across the town before a drag turns it or lifts the eye, in
/// logical pixels.
const DRAG_STEP: i32 = 40;
/// While the window is covered the town only looks, this often, for being shown again.
const COVERED_POLL: u32 = 1_000;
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
        t.press(id, label, true);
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
    down: Option<scene::Hit>,
    revision: u64,
    /// Past a press's give: no longer a click.
    moved: bool,
    /// Past the turning step: this drag has turned the town or lifted the eye once.
    turned: bool,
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
    /// The window is in front: the town's ambient art runs at its quicker rate.
    active: bool,
    /// Milliseconds since a turn began, while it glides; `turn` and `lift` are then where it
    /// began, and the reader eases toward `facing` and `eye`.
    glide: Option<u32>,
    forced: Option<[u32; 4]>,
}

thread_local! {
    static ACTIVE: std::cell::Cell<bool> = const { std::cell::Cell::new(true) };
}

/// The window was brought forward or left behind.
pub(super) fn set_active(active: bool) {
    ACTIVE.set(active);
}

impl View {
    /// The same view, whatever the time and however far its turn has glided.
    fn same(self, other: View) -> bool {
        let plain = |view: View| View {
            time: 0,
            glide: view.glide.map(|_| 0),
            ..view
        };
        plain(self) == plain(other)
    }
    /// The request for this view's picture; `held` names the picture the window holds, so the
    /// reader can send only what changed since, and `ahead` how many pictures it may draw ahead.
    fn packet(self, revision: u64, serial: u64, held: u64, ahead: u32) -> String {
        let glide = self.glide.map_or("-".to_owned(), |since| since.to_string());
        let mut packet = format!(
            "blocks {} {} {} {} {} {} {} {} {} {} {} {} {} {} {} {} {} {} {} {} {} {}",
            revision,
            serial,
            held,
            ahead,
            glide,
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
            // Motion: 0 still, 1 in front, 2 behind (the ambient art slows).
            match (self.animate, self.active) {
                (false, _) => 0,
                (true, true) => 1,
                (true, false) => 2,
            },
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
    /// When the reader said the town next changes, in ms of `origin`; None while it is settled.
    due: Option<u32>,
    last: Option<View>,
    serial: u64,
    pending: Option<(u64, View)>,
    /// The picture the town shows, 0 for none: its request's serial times 64, plus its place
    /// among the pictures drawn ahead for it.
    held: u64,
    /// Pictures drawn ahead for the request `queued`, each shown at its time without asking.
    queue: std::collections::VecDeque<Ahead>,
    queued: u64,
    /// The place of the picture shown among its request's.
    played: u32,
    /// Where the turn under way stands in the picture shown, as the reader drew it.
    shown: Option<[f32; 2]>,
}

/// A picture the reader drew ahead: its place among the request's pictures, the town's time to
/// show it, and the turn and eye it shows.
struct Ahead {
    at: u32,
    k: u32,
    point: [f32; 2],
    /// Packed: a turn's whole pictures are large once drawn out.
    picture: Vec<u8>,
}

/// A turn and eye as the reader writes them (thousandths) as the camera holds them.
fn point_from([turn, eye]: [u32; 2]) -> [f32; 2] {
    [turn as f32 / 1000., eye as f32 / 1000.]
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
            due: None,
            last: None,
            serial: 0,
            pending: None,
            held: 0,
            queue: std::collections::VecDeque::new(),
            queued: 0,
            played: 0,
            shown: None,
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
            self.due = None;
            self.glide = None;
            self.greeted = None;
            self.pending = None;
            self.last = None;
            self.queue.clear();
        }
    }
    /// A new picture is needed when the view changed, or the town's next change is due.
    fn needs_frame(&self, view: View) -> bool {
        if self.pending.is_some() {
            return false;
        }
        let Some(last) = self.last else { return true };
        !last.same(view) || self.due.is_some_and(|due| view.time >= due)
    }
    /// Something the town plays changed between frames: the next frame is due now.
    pub(super) fn wake(&mut self) {
        if self.animate {
            self.due = Some(0);
            self.queue.clear();
        }
    }
    fn timer_delay(&self) -> Option<u32> {
        if self.pending.is_some() {
            return None;
        }
        let light = (self.light == Light::Clock).then(|| until_light_change(local_time()));
        if self.animate {
            let elapsed = self.origin.elapsed().as_millis() as u32;
            // The next picture drawn ahead is shown at its own time.
            if let Some(next) = self.queue.front() {
                return Some(next.at.saturating_sub(elapsed).max(1));
            }
            let greeting = self.greeting().1 != 0 || self.last.is_some_and(|v| v.greeting.1 != 0);
            let due = if greeting {
                Some(50 - elapsed % 50)
            } else {
                self.due.map(|due| due.saturating_sub(elapsed).max(1))
            };
            if let Some(due) = due {
                return Some(light.map_or(due, |light| light.min(due)));
            }
        }
        light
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
    /// How the town is seen in a pane this wide, and how many live in it, as one number that
    /// changes with any of them: never 0. Whatever the town's pictures showed of its creatures'
    /// size holds while it stays the same.
    fn stands(&self, width: i32) -> u64 {
        let pose = self.pose;
        let quarter = pose.quarter.rem_euclid(4) as u64;
        1 | quarter << 1
            | u64::from(pose.corner) << 3
            | u64::from(pose.raised) << 4
            | u64::from(self.map) << 5
            | (self.style as u64) << 6
            | (width as u64) << 12
            | (scene::roster() as u64) << 32
    }
    /// Whether the town is seen in a way no street cuts across: as the map of his machines, or
    /// from above, where the streets lie behind one another; and on the way to or from above. A
    /// strip then shows the whole of it, fitted, as a low town always did.
    fn seen_whole(&self) -> bool {
        self.map || self.pose.raised || self.gliding().is_some_and(|(from, _)| from[1] > 0.)
    }
    /// The town has been drawn as it is now seen.
    pub(super) fn drawn(&self) -> bool {
        self.last.is_some() && self.pending.is_none()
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
        self.due = None;
        self.queue.clear();
        if !same_roster {
            self.greeted = None;
            scene::change_roster();
        }
    }
    /// Where the view is going: a turn begun mid-glide starts from here. The glide's steps are
    /// the reader's (glide.ts), drawn ahead.
    fn point(&self) -> [f32; 2] {
        self.pose.point()
    }
    /// Where the view stands now: mid-turn, the step on screen.
    fn now_point(&self) -> [f32; 2] {
        self.gliding()
            .map_or(self.pose.point(), |(from, _)| self.shown.unwrap_or(from))
    }
    /// The turn under way, if any: where it began and how long ago.
    fn gliding(&self) -> Option<([f32; 2], u32)> {
        let glide = self.glide.as_ref()?;
        let since = glide.start.elapsed().as_millis();
        (self.animate && since < GLIDE_LIFE).then_some((glide.from, since as u32))
    }
    fn adjust(&mut self, id: i32) {
        let from = self.now_point();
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
        let glide = self.gliding();
        let [turn, lift] = glide.map_or(self.point(), |(from, _)| from);
        let ms = if self.animate {
            self.origin.elapsed().as_millis() as u32
        } else {
            0
        };
        let dpi = unsafe { GetDpiForWindow(window.0) }.max(96) as i32;
        // The picture is the pane's own, but: while the seam moves it is drawn for where it
        // stops, or held as it was; and a strip over a job is cut from a taller one.
        seam::seen(self.stands(r.right), self.seen_whole());
        let town = r.bottom * 96 / dpi;
        let pictured = seam::picture(town);
        let height = if pictured == town && !seam::moving() {
            r.bottom
        } else {
            (pictured * dpi + 48) / 96
        };
        let inset = (seam::INSET * dpi + 48) / 96;
        let dimension = |n: i32| n.clamp(1, 8192);
        let [facing, eye] = self.pose.point();
        Some(View {
            width: dimension(r.right),
            height: dimension(height),
            room: dimension(height - inset),
            fade: 0,
            sky_width: dimension(r.right),
            sky_height: dimension(height),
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
            time: ms,
            greeting: self.greeting(),
            // While he picks who should work with him, that is the creature that steps forward.
            chosen: match gate::picked() {
                0 => scene::chosen_resident(),
                picked => picked,
            },
            animate: self.animate,
            active: ACTIVE.get(),
            glide: glide.map(|(_, since)| since),
            forced: paint::forced_colors(),
        })
    }
}

#[derive(Debug, PartialEq)]
enum DragStep {
    /// The town turns a quarter: LEFT or RIGHT.
    Turn(i32),
    /// The eye rises (true) or lowers.
    Eye(bool),
}

/// What a drag past its step does: the town follows the hand sideways (a drag to the left brings
/// its right side round), and a drag up lifts the eye.
fn drag_step(dx: i32, dy: i32) -> DragStep {
    if dx.abs() >= dy.abs() {
        DragStep::Turn(if dx < 0 { RIGHT } else { LEFT })
    } else {
        DragStep::Eye(dy < 0)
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
            && self.town.revision == self.jobs.revision
            && self.town.camera.last.is_some()
    }

    pub(super) fn scene_input(&mut self, msg: &Message) -> Outcome<bool> {
        let sky = self.window.child(SKY);
        if self.town.camera.drag.is_some() && unsafe { GetCapture() } != sky {
            self.town.camera.drag = None;
        }
        if msg.hwnd != sky || !matches!(msg.kind, 0x200..=0x202) {
            if msg.kind == 0x200 && scene::hover(None, false) {
                self.window.repaint(&[SKY]);
            }
            return Ok(false);
        }
        let x = msg.l as i16 as i32;
        let y = (msg.l >> 16) as i16 as i32;
        let ready = self.town_ready();
        // The hand is answered at once: the creature under it is ringed in its coat, and the
        // ring thickens while a button is down on it.
        let under = if ready { scene::hit(sky, x, y) } else { None };
        let held = msg.kind == 0x201 || (msg.kind == 0x200 && msg.w & 0x13 != 0);
        let lit = under.filter(|hit| matches!(hit, scene::Hit::Resident(_) | scene::Hit::Plan(_)));
        if scene::hover(lit, held && msg.kind != 0x202) {
            self.window.repaint(&[SKY]);
        }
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
                revision: self.town.revision,
                moved: false,
                turned: false,
            });
            return Ok(true);
        }
        let Some(drag) = &mut camera.drag else {
            return Ok(false);
        };
        let dpi = unsafe { GetDpiForWindow(sky) }.max(96) as i32;
        let (dx, dy) = (x - drag.x, y - drag.y);
        drag.moved |= dx.abs().max(dy.abs()) * 20 > dpi;
        // Past the step, once a drag: sideways turns the town a quarter that way, up or down
        // lifts or lowers the eye.
        let step = if !drag.turned && dx.abs().max(dy.abs()) * 96 > DRAG_STEP * dpi {
            drag.turned = true;
            Some(drag_step(dx, dy))
        } else {
            None
        };
        if msg.kind == 0x202 {
            let click = drag.down.take();
            let revision = drag.revision;
            let moved = drag.moved;
            self.release_pointer();
            if !moved
                && ready
                && revision == self.town.revision
                && let Some(click) = click
                && scene::hit(sky, x, y).as_ref() == Some(&click)
            {
                self.scene_press(click)?;
            }
        }
        match step {
            Some(DragStep::Turn(id)) => self.move_camera(id)?,
            Some(DragStep::Eye(up)) => self.lift_eye(up)?,
            None => {}
        }
        Ok(true)
    }
    /// Raises or lowers the eye one step, as the drag up or down says.
    fn lift_eye(&mut self, up: bool) -> Outcome {
        let camera = &self.town.camera;
        if camera.map || camera.pose.raised == up {
            return Ok(());
        }
        self.lens_key(0x45)
    }
    fn town_visible(&self) -> bool {
        self.town.open
            && (self.check
                || unsafe {
                    paint::IsIconic(self.window.0) == 0
                        && IsWindowVisible(self.window.child(SKY)) != 0
                        && !paint::covered(self.window.child(SKY))
                })
    }
    pub(super) fn schedule_town(&self) {
        if self.check || moving() {
            return;
        }
        let shown = self.town.open
            && unsafe {
                paint::IsIconic(self.window.0) == 0 && IsWindowVisible(self.window.child(SKY)) != 0
            };
        unsafe {
            if self.town_visible()
                && let Some(delay) = self.town.camera.timer_delay()
            {
                SetTimer(self.window.0, town::CLOCK, delay, 0);
            } else if shown && self.town.camera.animate && !self.town_visible() {
                // Covered by other windows: nothing is painted, but look again for being shown.
                SetTimer(self.window.0, town::CLOCK, COVERED_POLL, 0);
            } else {
                KillTimer(self.window.0, town::CLOCK);
            }
        }
    }
    pub(super) fn town_tick(&mut self) -> Outcome {
        if !self.play_ahead()? {
            self.draw_blocks()?;
        }
        self.schedule_town();
        Ok(())
    }
    /// Shows the next picture drawn ahead once its time has come. True while pictures drawn
    /// ahead are still to come for this view, so nothing need be asked of the reader.
    fn play_ahead(&mut self) -> Outcome<bool> {
        let camera = &mut self.town.camera;
        let Some(at) = camera.queue.front().map(|next| next.at) else {
            return Ok(false);
        };
        let still = camera.last.zip(camera.view(&self.window));
        let Some((view, now)) = still.filter(|(last, now)| last.same(*now)) else {
            camera.queue.clear();
            return Ok(false);
        };
        if now.time < at {
            return Ok(true);
        }
        let Some(next) = camera.queue.pop_front() else {
            return Ok(false);
        };
        let key = camera.queued * u64::from(AHEAD_KEYS) + u64::from(next.k);
        let view = View {
            time: next.at,
            ..view
        };
        let picture = Picture::unpack(&next.picture);
        if picture.is_none() {
            camera.queue.clear();
        }
        self.show_picture(key, view, picture, Some(next.point))?;
        Ok(true)
    }
    /// A picture drawn ahead for the request `serial`: queued to be shown at its time.
    pub(super) fn ahead(
        &mut self,
        revision: u64,
        serial: u64,
        k: u32,
        at: u32,
        point: [u32; 2],
        picture: Option<Vec<u8>>,
    ) {
        let camera = &mut self.town.camera;
        let next = camera
            .queue
            .back()
            .map_or(camera.played + 1, |last| last.k + 1);
        match picture {
            Some(picture)
                if revision == self.town.revision
                    && serial == camera.queued
                    && camera.pending.is_none()
                    && k == next =>
            {
                camera.queue.push_back(Ahead {
                    at,
                    k,
                    point: point_from(point),
                    picture,
                });
                self.schedule_town();
            }
            _ => camera.queue.clear(),
        }
    }
    pub(super) fn move_camera(&mut self, id: i32) -> Outcome {
        self.close_stall_plan();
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
        self.close_stall_plan();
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
            || self.town.revision != self.jobs.revision
        {
            return Ok(());
        }
        self.fit_strip();
        let camera = &mut self.town.camera;
        if camera.light == Light::Clock {
            camera.refresh_light(&self.window);
        }
        let Some(v) = camera.view(&self.window) else {
            return Ok(());
        };
        if !camera.needs_frame(v) {
            return Ok(());
        }
        camera.serial += 1;
        camera.pending = Some((camera.serial, v));
        camera.queue.clear();
        let ahead = if self.check || !camera.animate {
            1
        } else {
            AHEAD
        };
        self.reader
            .send(v.packet(self.town.revision, camera.serial, camera.held, ahead))
    }
    /// With a job open, the picture the town holds is measured against the strip: one whose
    /// creatures are too large to stand whole in it gives way to a shorter one (seam.rs, `fit`).
    /// True when another picture must be asked for.
    fn fit_strip(&mut self) -> bool {
        let camera = &self.town.camera;
        let Some(last) = camera.last.filter(|_| camera.pending.is_none()) else {
            return false;
        };
        let mut pane = Rect::default();
        unsafe { GetClientRect(self.window.child(SKY), &mut pane) };
        seam::seen(camera.stands(pane.right), camera.seen_whole());
        scene::creature_pixel()
            .is_some_and(|pixel| seam::fit(self.window.0, pixel, [last.height, last.room]))
    }

    pub(super) fn blocks(
        &mut self,
        revision: u64,
        serial: u64,
        data: Option<Picture>,
        point: Option<[u32; 2]>,
    ) -> Outcome<bool> {
        let camera = &mut self.town.camera;
        let Some((id, view)) = camera.pending else {
            return Ok(false);
        };
        if revision != self.town.revision || serial != id {
            return Ok(false);
        }
        camera.pending = None;
        if revision != self.jobs.revision || self.loading {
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
        camera.queued = serial;
        camera.played = 0;
        self.show_picture(
            serial * u64::from(AHEAD_KEYS),
            view,
            data,
            point.map(point_from),
        )
    }

    /// Shows a picture for `view`, whole or the changed parts over the one held; `key` names it
    /// for the next request.
    fn show_picture(
        &mut self,
        key: u64,
        view: View,
        data: Option<Picture>,
        point: Option<[f32; 2]>,
    ) -> Outcome<bool> {
        self.town.camera.shown = point;
        self.town.camera.played = (key % u64::from(AHEAD_KEYS)) as u32;
        let (width, height) = (view.width as usize, view.height as usize);
        let data = match data {
            Some(Picture::Part(part)) => return self.blocks_part(key, view, part),
            Some(Picture::Whole(frame)) => (*frame).for_pane(width, height),
            None => None,
        };
        // A picture whose creatures would not stand whole in the strip is never shown there: the
        // town asks for the shorter one that draws them smaller.
        if let Some(pixel) = data.as_ref().and_then(scene::pixel_of)
            && seam::fit(self.window.0, pixel, [view.height, view.room])
        {
            self.town.camera.queue.clear();
            self.draw_blocks()?;
            return Ok(false);
        }
        let camera = &mut self.town.camera;
        camera.held = if data.is_some() { key } else { 0 };
        if self.check
            && scene::resident_key(0)
                .is_some_and(|key| data.as_ref().and_then(|f| f.marker_for(&key)).is_none())
        {
            return Err("Habitat did not draw Pip or the workshop.");
        }
        // The hidden check drives the window itself: the town draws only when its view changes.
        camera.due = data
            .as_ref()
            .and_then(|f| f.due)
            .filter(|_| !self.check)
            .map(|due| view.time.saturating_add(due));
        camera.last = Some(view);
        if scene::set_frame(data, view.room as usize, view.day, view.fade) {
            room::track_names();
            self.window.repaint(&[SKY]);
        }
        self.pan_town();
        seam::picture_shown(self.window.0, view.height);
        if scene::take_portrait_change() {
            self.window.repaint(&[FIGURE]);
        }
        self.after_frame(view)
    }

    /// The changed areas of a picture, drawn over the one the town holds; when they do not fit
    /// it, the town asks for the picture whole.
    fn blocks_part(&mut self, key: u64, view: View, part: crate::blocks::Part) -> Outcome<bool> {
        let camera = &mut self.town.camera;
        let sky_changed = camera
            .last
            .is_none_or(|old| old.sky() != view.sky() || old.forced != view.forced);
        let fits = camera.held != 0 && u64::from(part.base) == camera.held % (1 << 32);
        let pane = scene::size_of_stage(self.window.child(SKY));
        let dirty = part
            .for_pane(view.width as usize, view.height as usize)
            .filter(|_| fits && !sky_changed)
            .and_then(|part| {
                scene::apply_part(
                    part,
                    view.room as usize,
                    view.day,
                    view.fade,
                    [pane.w, pane.h],
                    pane.dpi,
                )
            });
        let Some(dirty) = dirty else {
            camera.held = 0;
            camera.last = None;
            camera.queue.clear();
            self.draw_blocks()?;
            return Ok(false);
        };
        camera.held = key;
        if self.check && scene::resident_key(0).is_some_and(|key| scene::marker_of(&key).is_none())
        {
            return Err("Habitat did not draw Pip or the workshop.");
        }
        camera.due = scene::due()
            .filter(|_| !self.check)
            .map(|due| view.time.saturating_add(due));
        camera.last = Some(view);
        if !dirty.is_empty() {
            room::track_names();
            // The names and signs follow what they stand by in the same paint.
            if !room::fit_labels(self) {
                for area in dirty {
                    self.window.repaint_area(SKY, area);
                }
            }
        }
        if scene::take_portrait_change() {
            self.window.repaint(&[FIGURE]);
        }
        self.pan_town();
        self.after_frame(view)
    }

    /// The strip is on its way to another street: the interface's frames carry it there.
    fn pan_town(&self) {
        if scene::panning() {
            motion::running(self.window.0);
        }
    }

    fn after_frame(&mut self, view: View) -> Outcome<bool> {
        self.forget_candidate();
        // A timer tick during rasterization is coalesced. Queue the next turn immediately
        // while the camera is moving, keeping at most one outstanding frame.
        if self.town.open
            && !moving()
            && self
                .town
                .camera
                .view(&self.window)
                .is_some_and(|next| !next.same(view))
        {
            self.draw_blocks()?;
        }
        self.schedule_town();
        self.check_step()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_request_names_the_picture_held_the_pictures_it_may_take_ahead_and_the_turn_under_way() {
        let still = View::default();
        let fields = |view: View, held: u64, ahead: u32| -> Vec<String> {
            view.packet(3, 9, held, ahead)
                .split_whitespace()
                .map(str::to_owned)
                .collect()
        };
        let line = fields(still, 8, 1);
        assert_eq!(&line[..6], ["blocks", "3", "9", "8", "1", "-"]);
        // Motion sits after the eye: 0 still, 1 in front, 2 behind.
        assert_eq!(line[19], "0");
        let front = View {
            animate: true,
            active: true,
            ..still
        };
        assert_eq!(fields(front, 0, AHEAD)[4], "16");
        assert_eq!(fields(front, 0, AHEAD)[19], "1");
        let behind = View {
            active: false,
            ..front
        };
        assert_eq!(fields(behind, 0, 1)[19], "2");
        // A turn under way says how long it has glided; the reader draws its steps.
        let turning = View {
            glide: Some(120),
            ..front
        };
        assert_eq!(fields(turning, 0, AHEAD)[5], "120");
        // However far it has glided, and whatever the time, it is the same view.
        assert!(turning.same(View {
            glide: Some(300),
            time: 900,
            ..turning
        }));
        assert!(!turning.same(front));
    }

    #[test]
    fn a_drag_past_its_step_turns_the_town_toward_the_hand_or_lifts_the_eye() {
        assert_eq!(drag_step(-60, 10), DragStep::Turn(RIGHT));
        assert_eq!(drag_step(60, -10), DragStep::Turn(LEFT));
        assert_eq!(drag_step(10, -60), DragStep::Eye(true));
        assert_eq!(drag_step(-10, 60), DragStep::Eye(false));
    }

    #[test]
    fn pictures_drawn_ahead_are_shown_at_their_time_until_something_changes() {
        let mut camera = Camera {
            animate: true,
            ..Camera::default()
        };
        let now = camera.origin.elapsed().as_millis() as u32;
        let picture = crate::blocks::bytes_of(&solid_picture()).unwrap();
        camera.queue.push_back(Ahead {
            at: now + 250,
            k: 1,
            point: [0., 0.],
            picture,
        });
        // The window waits for the next picture drawn ahead, not for the reader.
        assert!(
            camera
                .timer_delay()
                .is_some_and(|delay| (230..=250).contains(&delay))
        );
        camera.wake();
        assert!(camera.queue.is_empty());
    }

    /// A whole picture of one pixel: no sky patches, faces or lights.
    fn solid_picture() -> String {
        let mut bytes = vec![1, 0, 1, 0, 0x20, 0x30, 0x40, 0xff];
        bytes.extend([0, 0, 0, 0, 0, 0]);
        bytes.iter().map(|b| format!("{b:02x}")).collect()
    }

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
        assert_eq!(normal.packet(1, 2, 0, 1).split_whitespace().count(), 23);
        assert_eq!(
            forced.packet(1, 2, 0, 1),
            format!(
                "{} 1 15 16777215 1193046 2105376",
                normal.packet(1, 2, 0, 1)
            )
        );
        assert!(camera.needs_frame(forced));
        camera.last = Some(forced);
        assert!(!camera.needs_frame(forced));
        assert!(camera.needs_frame(View {
            forced: Some([0, 1, 2, 3]),
            ..forced
        }));
        assert!(camera.needs_frame(normal));
    }

    #[test]
    fn only_a_due_change_advances_animation_and_a_resize_coalesces_to_the_latest_pane() {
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
        // Time alone draws nothing: only the change the reader said is due.
        assert!(!camera.needs_frame(tick));
        camera.due = Some(126);
        assert!(!camera.needs_frame(tick));
        camera.due = Some(125);
        assert!(camera.needs_frame(tick));
        camera.pending = Some((1, tick));
        let latest = View {
            width: 920,
            height: 550,
            room: 530,
            ..tick
        };
        assert!(!camera.needs_frame(latest));
        camera.last = camera.pending.take().map(|(_, view)| view);
        camera.due = None;
        assert!(camera.needs_frame(latest));
        camera.last = Some(latest);
        assert!(!camera.needs_frame(View {
            time: 90_000,
            ..latest
        }));
        assert!(camera.needs_frame(View {
            width: 921,
            ..latest
        }));
        // Something the town plays changed between frames: it is due at once.
        camera.wake();
        assert!(camera.needs_frame(latest));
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
        // The window sleeps until the reader's next change, however far off, and no longer.
        for ahead in [50, 125, 4_217, 600_000] {
            let now = camera.origin.elapsed().as_millis() as u32;
            camera.due = Some(now + ahead);
            assert!(
                camera
                    .timer_delay()
                    .is_some_and(|delay| (ahead - 20..=ahead).contains(&delay))
            );
        }
        camera.due = Some(0);
        assert_eq!(camera.timer_delay(), Some(1));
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
