//! The seam between the town and the work under it: how high the town stands with a job open and
//! at home, the height he has given it in each, how it moves from one to the other, which picture
//! of the town each height shows, and the width he has given the side panel.

use super::*;
use motion::Tween;

/// With a job open the town is a strip this high, the title bar's 32 included: a cut of the town
/// at its street, and the rest of the window is the work's. In a high window it is taller
/// (`strip`).
pub(super) const STRIP: i32 = 100;
/// The tallest the strip is by itself, and the most of the window's height it takes: where there
/// is that much to give, its creatures are drawn one size larger.
const TALL_STRIP: i32 = 132;
const STRIP_SHARE: i32 = 14;
/// The least the town takes when he sizes it, and what the work below it always keeps.
const LEAST: i32 = STRIP;
const WORK: i32 = 220;
/// How far from the picture's foot the street stands: room for the signs under it.
pub(super) const INSET: i32 = 20;
/// The creatures in their own pixels: how tall the tallest of them is drawn and how tall its
/// drawing is, how far over that the top of its sign stands when it asks (it bobs by two), and
/// how much of the pavement lies under its feet.
const TALLEST: i32 = 56;
const DRAWING: i32 = 61;
const SIGN: i32 = 21;
pub(super) const PAVEMENT: i32 = 5;
/// A move this far or further takes the long travel's time.
const FAR: i32 = 160;
/// One step of the town's height, and of the panel's width, by key.
const STEP: i32 = 24;
pub(super) const PANEL: i32 = 468;
const LEAST_PANEL: i32 = 360;
/// A growing town waits this long for its new picture before it moves without it.
const WAIT: u128 = 120;
/// After the last card of the first minute the town rests this long before it goes back: the next
/// card may be on its way.
const REST: u128 = 700;

/// What the town stands over: a job, home, or home with a card of the first minute on it, where
/// there is no work yet and the town is what there is to see.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(super) enum Over {
    Job,
    Home,
    First,
}
impl Over {
    pub fn of(home: bool, first: bool) -> Self {
        match (home, first) {
            (false, _) => Self::Job,
            (true, false) => Self::Home,
            (true, true) => Self::First,
        }
    }
}

#[derive(Clone, Copy, Default)]
struct Wishes {
    /// With a job open, and at home; 0 for the rule's.
    heights: [i32; 2],
    panel: i32,
}
#[derive(Clone, Copy)]
struct Move {
    from: i32,
    to: i32,
    asked: Instant,
    /// What the town stood over before, and what it stands over now.
    before: Over,
    over: Over,
    /// None while a growing town waits for the picture of its new height, or the town rests.
    tween: Option<Tween>,
}

thread_local! {
    static WISHES: Cell<Wishes> = const { Cell::new(Wishes { heights: [0; 2], panel: 0 }) };
    static MOVE: Cell<Option<Move>> = const { Cell::new(None) };
    /// The height he gives the town while a card of the first minute stands; 0 for the rule's. It
    /// goes with the card: his own height for home stays as he left it.
    static FIRST_WISH: Cell<i32> = const { Cell::new(0) };
    /// The town's height at the last layout, and what it stood over.
    static LAST: Cell<Option<(i32, Over)>> = const { Cell::new(None) };
    static DRAG: Cell<Option<Drag>> = const { Cell::new(None) };
    /// The client's height at the last layout.
    static CLIENT: Cell<i32> = const { Cell::new(0) };
    /// The height of the picture the town shows, in device pixels.
    static HELD: Cell<i32> = const { Cell::new(0) };
    /// The town is seen in a way no street cuts across: as the map of his machines, or from above.
    static WHOLE: Cell<bool> = const { Cell::new(false) };
    static CAP: Cell<Cap> = const { Cell::new(Cap { key: [0; 4], most: i32::MAX }) };
    /// The window's density at the last layout: the strip's height goes by whole device pixels.
    static DENSITY: Cell<i32> = const { Cell::new(96) };
}

/// The tallest picture a strip may be cut from, for one town seen one way in one window: the
/// reader draws a shorter picture at a smaller scale, so this is what keeps a creature whole.
#[derive(Clone, Copy)]
struct Cap {
    key: [i64; 4],
    most: i32,
}

/// The height the town takes by itself in a client this high: a strip with a job open, 50% of it
/// at home and two thirds over a card of the first minute, in whole steps of four.
pub(super) fn rule(client: i32, over: Over) -> i32 {
    let (share, most) = match over {
        Over::Job => return strip(client, DENSITY.get()),
        Over::Home => (50, 560),
        Over::First => (66, 960),
    };
    (client * share / 100).clamp(200, most) / 4 * 4
}

/// How high the strip stands by itself in a client this high, at this density. Its height steps
/// with the size its creatures are drawn at: as tall as the largest whole number of device pixels
/// to each of a creature's own needs (`needs`), where that is no more than 14% of the window's
/// height and no taller than 132; and never lower than 100. On the keeper's screen that is 132 in
/// a window from 943 high, with three pixels to a creature's own, and 100 with two below that.
fn strip(client: i32, dpi: i32) -> i32 {
    let most = TALL_STRIP.min(client * STRIP_SHARE / 100);
    let bar = (frame::BAR * dpi + 48) / 96;
    (1..)
        .map(|pixel| ((needs(pixel, bar) * 96 + dpi - 1) / dpi + 3) / 4 * 4)
        .take_while(|&tall| tall <= most)
        .last()
        .unwrap_or(STRIP)
        .max(STRIP)
}

/// How many device pixels high a strip must be for creatures drawn `pixel` device pixels to each
/// of their own, under a title bar `bar` high: the tallest stands on its pavement clear of the
/// bar, and with its sign over it inside the strip.
fn needs(pixel: i32, bar: i32) -> i32 {
    ((TALLEST + PAVEMENT) * pixel + bar).max((DRAWING + SIGN + PAVEMENT) * pixel)
}

/// His height for the town, kept inside the window.
fn held(wish: i32, client: i32) -> i32 {
    wish.min(client - WORK).max(LEAST)
}

fn wish(over: Over) -> i32 {
    match over {
        Over::Job => WISHES.get().heights[0],
        Over::Home => WISHES.get().heights[1],
        Over::First => FIRST_WISH.get(),
    }
}
fn target(client: i32, over: Over) -> i32 {
    match wish(over) {
        // The first cards never take from a town he made taller than they would.
        0 if over == Over::First => rule(client, over).max(target(client, Over::Home)),
        0 => rule(client, over),
        wish => held(wish, client),
    }
}
/// What the town stands over now.
fn over() -> Over {
    LAST.get().map_or(Over::Home, |(_, over)| over)
}

/// The width of the side panel in a client this wide: at least 360, at most 45% of it. A roomy
/// window gives the changed lines 40% by itself.
pub(super) fn panel(width: i32) -> i32 {
    let wish = match WISHES.get().panel {
        0 if width >= room::ROOMY => width * 40 / 100,
        0 => PANEL,
        wish => wish,
    };
    fit_panel(wish, width)
}
fn fit_panel(wish: i32, width: i32) -> i32 {
    wish.min(width * 45 / 100).max(LEAST_PANEL)
}

/// The town's height for this layout. Going home or into a job, and the coming and going of the
/// first cards, move it over the rise's time, or the long travel's where it is far; anything else
/// that changes it (the window's own size, his hand) takes it there at once.
pub(super) fn height(w: Handle, client: i32, over: Over) -> i32 {
    CLIENT.set(client);
    DENSITY.set(unsafe { GetDpiForWindow(w) }.max(96) as i32);
    let to = target(client, over);
    let last = LAST.replace(Some((to, over)));
    if over == Over::Home && !last.is_some_and(|(_, before)| before == over) {
        FIRST_WISH.set(0);
    }
    let Some((from, before)) = last.filter(|_| paint::motion()) else {
        MOVE.set(None);
        return to;
    };
    if before != over && from != to {
        let from = MOVE.get().map_or(from, shown);
        // A growing town is held as it stands until its picture has come, which is at once where
        // the strip was cut from that very picture; and the town rests a moment after the last of
        // the first cards.
        let dpi = unsafe { GetDpiForWindow(w) }.max(96) as i32;
        let held = HELD.get() == (pictured(over, to, client) * dpi + 48) / 96;
        let at_once = if to < from {
            [before, over] != [Over::First, Over::Home]
        } else {
            held
        };
        MOVE.set((from != to).then(|| Move {
            from,
            to,
            asked: Instant::now(),
            before,
            over,
            tween: at_once.then(|| Tween::new(travel(from, to))),
        }));
        motion::running(w);
    }
    match MOVE.get().filter(|under_way| under_way.to == to) {
        Some(under_way) => shown(under_way),
        None => {
            MOVE.set(None);
            to
        }
    }
}

/// How long the seam takes from one height to another.
fn travel(from: i32, to: i32) -> u32 {
    if (to - from).abs() >= FAR {
        motion::LONG
    } else {
        motion::RISE
    }
}

/// Where the seam will rest: the work under it is laid out for that all the while it moves.
pub(super) fn rest(shown: i32) -> i32 {
    MOVE.get().map_or(shown, |under_way| under_way.to)
}

fn shown(under_way: Move) -> i32 {
    let Move {
        from, to, tween, ..
    } = under_way;
    tween.map_or(from, |tween| {
        from + ((to - from) as f32 * tween.eased()).round() as i32
    })
}

/// The height of the picture a town this high shows. Over a job it is never less than home's own
/// picture in this window: the strip is a cut of that one at its street, so its creatures are as
/// large there as at home, and going home or into a job shows more or less of one picture. Where
/// home's would draw a creature too large to stand whole in the strip, it is the tallest that
/// does not (`fit`).
fn pictured(over: Over, town: i32, client: i32) -> i32 {
    if over != Over::Job || WHOLE.get() {
        return town;
    }
    town.max(target(client, Over::Home).min(cap(client)))
}

/// The tallest picture the strip may be cut from in this window, for the town as it is now seen.
fn cap(client: i32) -> i32 {
    let key = [
        client,
        target(client, Over::Home),
        target(client, Over::Job),
    ];
    let mut cap = CAP.get();
    if cap.key[1..] != key.map(i64::from)[..] {
        cap = Cap {
            key: [cap.key[0], key[0].into(), key[1].into(), key[2].into()],
            most: i32::MAX,
        };
        CAP.set(cap);
    }
    cap.most
}

/// The town is another, or is seen another way (`stamp` changes with either): what its pictures
/// showed of its creatures' size no longer holds. Seen `whole`, as the map of his machines or from
/// above, it is never cut: a strip shows all of it, fitted.
pub(super) fn seen(stamp: u64, whole: bool) {
    WHOLE.set(whole);
    let cap = CAP.get();
    if cap.key[0] != stamp as i64 {
        CAP.set(Cap {
            key: [stamp as i64, 0, 0, 0],
            most: i32::MAX,
        });
    }
}

/// How many device pixels each of a creature's own may take in a strip `strip` high under a title
/// bar `bar` high: the most that a strip this high holds (`needs`), and never less than one.
fn most_pixel(strip: i32, bar: i32) -> i32 {
    ((strip - bar) / (TALLEST + PAVEMENT))
        .min(strip / (DRAWING + SIGN + PAVEMENT))
        .max(1)
}

/// The density the strip's height goes by, for a test of the room at the keeper's own.
#[cfg(test)]
pub(super) fn at_density(dpi: i32) {
    DENSITY.set(dpi);
}

/// The picture the town holds draws each of a creature's own pixels `pixel` device pixels large,
/// in a picture `height` high whose town was fitted into `room` of it (both device pixels). Where
/// that is too large for the strip, the strip is cut from a shorter picture from now on: the
/// reader draws the town at the largest whole scale that stands in the picture's room, so a room
/// this much shorter brings the scale that fits, or the one under it. True when the picture must
/// be asked for again.
pub(super) fn fit(w: Handle, pixel: i32, [height, room]: [i32; 2]) -> bool {
    if over() != Over::Job || WHOLE.get() {
        return false;
    }
    let client = CLIENT.get();
    let dpi = unsafe { GetDpiForWindow(w) }.max(96) as i32;
    let px = |n: i32| (n * dpi + 48) / 96;
    let town = target(client, Over::Job);
    let most = most_pixel(px(town), px(frame::BAR));
    if pixel <= most || height <= px(town) || cap(client) < height * 96 / dpi {
        return false;
    }
    let shorter = shorter_room(room, pixel, most) + px(INSET);
    let mut cap = CAP.get();
    cap.most = (shorter * 96 / dpi).min(height * 96 / dpi - 1).max(town);
    CAP.set(cap);
    true
}

/// The room that brings creatures drawn `most` to a pixel, from one that brought `pixel`. A
/// creature's pixel is half the town's, rounded up, and the room held less than one scale more
/// than it showed: so the new room holds the scale of twice `most` and not the next.
fn shorter_room(room: i32, pixel: i32, most: i32) -> i32 {
    (i64::from(room) * (200 * i64::from(most) + 99) / (100 * (2 * i64::from(pixel) + 1))) as i32
}

/// Whether the town's picture is cut at a street: with a job open, and on the way there and back.
pub(super) fn cuts() -> bool {
    !WHOLE.get()
        && (over() == Over::Job
            || MOVE
                .get()
                .is_some_and(|under_way| under_way.before == Over::Job))
}

/// The height the town's picture is drawn for, when the town itself stands `shown` high: a
/// growing picture is asked for at once, and a shrinking one is held, its street or its foot on
/// the seam, until the seam is all but there. So its scale changes once, at one moment; and where
/// both heights show the same picture, as home and the strip cut from it do, never.
pub(super) fn picture(shown: i32) -> i32 {
    let client = CLIENT.get();
    let Some(under_way) = MOVE.get() else {
        return pictured(over(), shown, client);
    };
    picture_of(
        pictured(under_way.before, under_way.from, client),
        pictured(under_way.over, under_way.to, client),
        under_way.tween.map_or(0., Tween::share),
    )
}
fn picture_of(from: i32, to: i32, share: f32) -> i32 {
    if to >= from || share >= LATE {
        to
    } else {
        from
    }
}
/// How far a shrinking town has come before its smaller picture is asked for.
const LATE: f32 = 0.75;

/// A picture is on screen, `height` device pixels high: a town that waited for it may grow into
/// it now.
pub(super) fn picture_shown(w: Handle, height: i32) {
    HELD.set(height);
    let dpi = unsafe { GetDpiForWindow(w) }.max(96) as i32;
    if let Some(under_way) = MOVE.get()
        && under_way.tween.is_none()
        && under_way.to > under_way.from
        && (pictured(under_way.over, under_way.to, CLIENT.get()) * dpi + 48) / 96 == height
    {
        start(w, under_way);
    }
}
fn start(w: Handle, under_way: Move) {
    MOVE.set(Some(Move {
        tween: Some(Tween::new(travel(under_way.from, under_way.to))),
        ..under_way
    }));
    motion::running(w);
}

pub(super) fn moving() -> bool {
    MOVE.get().is_some()
}

/// A frame of the move: true while the window must be laid out again.
pub(super) fn tick(w: Handle) -> bool {
    let Some(under_way) = MOVE.get() else {
        return false;
    };
    let wait = if under_way.to < under_way.from {
        REST
    } else {
        WAIT
    };
    match under_way.tween {
        None if under_way.asked.elapsed().as_millis() > wait => start(w, under_way),
        Some(tween) if tween.done() => MOVE.set(None),
        _ => {}
    }
    true
}

/// The seam: the town's foot over it, the work's top under it, and a short grip on its line that
/// brightens while he may take hold of it.
pub(super) fn draw(w: Handle, c: &paint::Canvas, press: paint::Press) {
    let k = paint::kit();
    let _ = w;
    let lit = press.hot || press.pressed || DRAG.get().is_some_and(|drag| drag.edge == SEAM);
    let line = c.px(4);
    c.fill(0, line, c.w, c.px(1), if lit { k.edge_hi } else { k.rule });
    let [wide, tall] = [c.px(28), c.px(4)];
    let (x, y) = ((c.w - wide) / 2, line - c.px(2));
    let ink = if lit { k.label } else { k.edge_hi };
    c.fill(x + c.px(1), y, wide - 2 * c.px(1), tall, ink);
    c.fill(x, y + c.px(1), wide, tall - 2 * c.px(1), ink);
}

#[derive(Clone, Copy)]
struct Drag {
    edge: i32,
    /// From the pointer to the edge it holds, in device pixels.
    grip: i32,
}

impl App {
    /// The seam and the panel's edge are taken hold of, moved and let go. True for a message that
    /// was theirs.
    pub(super) fn drag_edge(&mut self, msg: &Message) -> bool {
        let id = if msg.hwnd == self.window.0 {
            0
        } else {
            unsafe { GetDlgCtrlID(msg.hwnd) }
        };
        if !matches!(id, SEAM | EDGE) || !matches!(msg.kind, 0x200..=0x203 | 0x215) {
            return false;
        }
        if self.reviewing() {
            return true;
        }
        let at = [msg.l as i16 as i32, (msg.l >> 16) as i16 as i32][usize::from(id == SEAM)];
        match msg.kind {
            0x203 => {
                DRAG.set(None);
                if id == SEAM {
                    self.wish_height(0);
                } else {
                    self.usual_panel();
                }
            }
            0x201 => {
                let dpi = unsafe { GetDpiForWindow(self.window.0) }.max(96) as i32;
                // The seam's line and the panel's edge lie four in from the strip that holds them.
                let line = (4 * dpi + 48) / 96;
                DRAG.set(Some(Drag {
                    edge: id,
                    grip: at - line,
                }));
                unsafe { SetCapture(msg.hwnd) };
            }
            0x200 if msg.w & 1 != 0 => {
                if let Some(drag) = DRAG.get().filter(|drag| drag.edge == id) {
                    self.drag_to(id, at - drag.grip);
                }
            }
            0x202 => {
                DRAG.set(None);
                unsafe { ReleaseCapture() };
                self.remember();
            }
            _ => return msg.kind == 0x200 && DRAG.get().is_some(),
        }
        true
    }
    fn drag_to(&mut self, id: i32, at: i32) {
        let area = frame::area_of(self.window.0, id);
        let mut client = Rect::default();
        unsafe { GetClientRect(self.window.0, &mut client) };
        let dpi = unsafe { GetDpiForWindow(self.window.0) }.max(96) as i32;
        let logical = |n: i32| (n * 96 + dpi / 2) / dpi;
        if id == SEAM {
            let height = held(logical(area.top + at), logical(client.bottom));
            self.wish_height(height);
        } else {
            let width = logical(client.right - area.left - at);
            self.wish_panel(fit_panel(width, logical(client.right)));
        }
    }
    fn wish_height(&mut self, height: i32) {
        let over = over();
        if wish(over) == height {
            return;
        }
        if over == Over::First {
            FIRST_WISH.set(height);
        } else {
            let mut wishes = WISHES.get();
            wishes.heights[usize::from(self.home)] = height;
            WISHES.set(wishes);
        }
        layout(self.window.0);
        self.view_changed();
    }
    fn wish_panel(&mut self, width: i32) {
        let mut wishes = WISHES.get();
        if wishes.panel != width {
            wishes.panel = width;
            WISHES.set(wishes);
            layout(self.window.0);
        }
    }
    fn view_changed(&self) {
        unsafe {
            PostMessageW(self.window.0, VIEW_CHANGED, 0, 0);
        }
    }
    /// The town a step taller (1) or lower (-1), by key.
    pub(super) fn size_town(&mut self, steps: i32) -> Outcome {
        let (client, dpi) = self.client();
        let height = target(client * 96 / dpi, over());
        self.wish_height(held(height / STEP * STEP + steps * STEP, client * 96 / dpi));
        self.remember();
        Ok(())
    }
    pub(super) fn usual_town(&mut self) -> Outcome {
        self.wish_height(0);
        self.remember();
        Ok(())
    }
    pub(super) fn size_panel(&mut self, steps: i32) {
        let mut client = Rect::default();
        unsafe { GetClientRect(self.window.0, &mut client) };
        let width = client.right * 96 / self.client().1;
        self.wish_panel(fit_panel(panel(width) / STEP * STEP + steps * STEP, width));
        self.remember();
    }
    pub(super) fn usual_panel(&mut self) {
        self.wish_panel(0);
        self.remember();
    }
    /// The client's height and the window's density.
    fn client(&self) -> (i32, i32) {
        let mut client = Rect::default();
        unsafe { GetClientRect(self.window.0, &mut client) };
        let dpi = unsafe { GetDpiForWindow(self.window.0) }.max(96) as i32;
        (client.bottom, dpi)
    }
    fn remember(&self) {
        if !self.check {
            let Wishes { heights, panel } = WISHES.get();
            placement::save_sizes([heights[0], heights[1], panel]);
        }
    }
}

/// His sizes from the last time, where this window may keep them.
pub(super) fn load(check: bool) {
    if !check && let Some([work, home, panel]) = placement::sizes() {
        let sound = |size: i32| if (0..=4096).contains(&size) { size } else { 0 };
        WISHES.set(Wishes {
            heights: [sound(work), sound(home)],
            panel: sound(panel),
        });
    }
}

#[link(name = "user32")]
unsafe extern "system" {
    fn SetCapture(w: Handle) -> Handle;
    fn ReleaseCapture() -> i32;
}

#[cfg(test)]
mod tests {
    use super::Over::*;
    use super::*;

    fn fresh() {
        DENSITY.set(96);
        WISHES.set(Wishes::default());
        FIRST_WISH.set(0);
        WHOLE.set(false);
        CAP.set(Cap {
            key: [0; 4],
            most: i32::MAX,
        });
    }

    #[test]
    fn a_first_card_lowers_the_seam_and_never_touches_his_own_height() {
        fresh();
        assert_eq!([target(750, Home), target(750, First)], [372, 492]);
        // The height he drags it to while the card stands is the card's, not home's.
        FIRST_WISH.set(420);
        assert_eq!([target(750, Home), target(750, First)], [372, 420]);
        FIRST_WISH.set(0);
        // A town he made small grows for the card; one taller than the card's stays.
        for (his, first) in [(200, 492), (520, 520)] {
            WISHES.set(Wishes {
                heights: [0, his],
                panel: 0,
            });
            assert_eq!([target(750, Home), target(750, First)], [his, first]);
        }
        WISHES.set(Wishes::default());
        assert_eq!(Over::of(false, true), Job);
        // Home's picture and a first card's are their own; a job's strip is cut from home's.
        assert_eq!(
            [Home, First, Job].map(|over| pictured(over, target(750, over), 750)),
            [372, 492, 372]
        );
    }

    #[test]
    fn the_town_takes_its_share_of_the_window_in_whole_steps_and_never_more() {
        // The drawings' own two heights: a strip over a job, half the window at home.
        assert_eq!([rule(750, Job), rule(750, Home)], [STRIP, 372]);
        // Before there is any work the town has two thirds of the window.
        assert_eq!(rule(750, First), 492);
        // A low window keeps a town worth looking at; a high one gives the rest to the work.
        assert_eq!([rule(465, Job), rule(420, Home)], [STRIP, 208]);
        assert_eq!([rule(1440, Job), rule(1440, Home)], [STRIP, 560]);
        for client in 420..1600 {
            for over in [Job, Home] {
                let height = rule(client, over);
                let least = if over == Job { STRIP } else { 200 };
                assert!(height % 4 == 0 && height >= least);
                assert!(client - height >= 200, "{client}");
            }
            // At this density the strip is the same at every size.
            assert_eq!(rule(client, Job), rule(420, Job));
        }
        // The strip is about a hundred high, the title bar's 32 included.
        const { assert!(STRIP >= 92 && STRIP <= 108 && STRIP % 4 == 0 && STRIP > frame::BAR) };
    }

    #[test]
    fn the_strip_steps_with_the_size_of_its_creatures_and_never_past_its_share() {
        // The keeper's screen, twice the density: at the size the window opens in the strip is
        // 100 high with two device pixels to each of a creature's own; maximised, 1032 high, it is
        // 132 with three. The step comes where 132 is 14% of the height.
        assert_eq!([750, 900, 942].map(|client| strip(client, 192)), [STRIP; 3]);
        assert_eq!(
            [943, 1032, 1440, 2160].map(|client| strip(client, 192)),
            [TALL_STRIP; 4]
        );
        for (client, pixel) in [(750, 2), (1032, 3)] {
            let tall = strip(client, 192) * 2;
            assert_eq!(most_pixel(tall, 64), pixel);
            // The tallest creature under the title bar on its pavement, its sign in the strip.
            assert!(needs(pixel, 64) <= tall && needs(pixel + 1, 64) > tall);
        }
        // What that leaves the work, between the job's head row and the message box: 14% at most
        // goes to the strip, whatever the window and the density.
        for dpi in [96, 120, 144, 168, 192, 240, 288] {
            for client in 420..2400 {
                let tall = strip(client, dpi);
                assert!(tall % 4 == 0 && (STRIP..=TALL_STRIP).contains(&tall));
                assert!(
                    tall == STRIP || tall * 100 <= client * STRIP_SHARE,
                    "{client} {dpi}"
                );
                // A taller strip is taller for larger creatures, and holds them.
                let px = |n: i32| (n * dpi + 48) / 96;
                let low = most_pixel(px(STRIP), px(frame::BAR));
                assert!(most_pixel(px(tall), px(frame::BAR)) >= low + i32::from(tall > STRIP));
                // And never shrinks as the window grows.
                assert!(strip(client + 1, dpi) >= tall);
            }
        }
        // At the usual density one device pixel is a whole point: the next size needs more than
        // the strip may ever take, so it stays 100.
        assert_eq!(
            [750, 1032, 2160].map(|client| strip(client, 96)),
            [STRIP; 3]
        );
        // At one and a half times: two device pixels to a creature's own from 829 high.
        assert_eq!([828, 829].map(|client| strip(client, 144)), [STRIP, 116]);
    }

    #[test]
    fn his_height_and_width_stay_inside_the_window_whatever_he_asks() {
        for client in [420, 750, 1440] {
            assert_eq!(held(5000, client), client - WORK);
            assert_eq!(held(-40, client), LEAST);
            assert_eq!(held(180, client), 180);
        }
        // He may make the strip taller, never lower than it is by itself.
        assert_eq!(LEAST, STRIP);
        assert_eq!(fit_panel(PANEL, 1280), 468);
        assert_eq!(fit_panel(PANEL, 1000), 450);
        assert_eq!(fit_panel(2000, 1280), 576);
        assert_eq!(fit_panel(10, 1280), 360);
    }

    #[test]
    fn a_moving_town_changes_its_scale_once_growing_at_the_start_and_shrinking_at_the_end() {
        for step in 0..=20 {
            let share = step as f32 / 20.;
            // Growing, the taller picture is asked for before anything moves.
            assert_eq!(picture_of(372, 492, share), 492);
            let shrinking = picture_of(492, 372, share);
            assert_eq!(shrinking, if share >= LATE { 372 } else { 492 });
            // Home and the strip cut from its picture show one picture all the way, both ways.
            assert_eq!(picture_of(372, 372, share), 372);
        }
        // By then the seam is within a few pixels of where it stops, on its longest way: from
        // home to the strip.
        assert!((372 - STRIP) as f32 * (1. - motion::ease(LATE)) < 5.);
        // That way is a long travel; the first cards' is a rise.
        assert_eq!(travel(372, STRIP), motion::LONG);
        assert_eq!(travel(STRIP, 372), motion::LONG);
        assert_eq!(travel(492, 372), motion::RISE);
    }

    #[test]
    fn the_strip_is_cut_from_homes_picture_until_he_makes_it_taller_than_home() {
        fresh();
        for client in [465, 750, 1032, 1440] {
            let home = target(client, Home);
            // By itself, and at every height he gives it up to home's, it shows home's picture.
            for town in [STRIP, 160, home] {
                assert_eq!(pictured(Job, town, client), home, "{town} in {client}");
            }
            // Taller than home, the picture grows with it as it always did.
            assert_eq!(pictured(Job, home + 48, client), home + 48);
            // Home and the first cards show the picture of their own height.
            for over in [Home, First] {
                assert_eq!(pictured(over, 300, client), 300);
            }
        }
        // His own height for home is the picture's too.
        WISHES.set(Wishes {
            heights: [0, 300],
            panel: 0,
        });
        assert_eq!(pictured(Job, STRIP, 750), 300);
        // The map of his machines, and the town from above, have no street to be cut at: they are
        // drawn for the strip itself.
        WHOLE.set(true);
        assert_eq!(pictured(Job, STRIP, 750), STRIP);
        fresh();
    }

    #[test]
    fn a_creature_too_large_for_the_strip_brings_a_shorter_picture_and_so_a_smaller_scale() {
        // At twice the density the strip is 200 high under a bar of 64: two pixels to each of a
        // creature's own. So the tallest (56 of its drawing's 61) stands on its pavement under the
        // bar, and its sign, whose top is 21 over its drawing, inside the strip. Three would cut
        // that sign off.
        assert_eq!(most_pixel(2 * STRIP, 64), 2);
        const { assert!((TALLEST + PAVEMENT) * 2 <= 2 * STRIP - 64) };
        const { assert!((DRAWING + SIGN + PAVEMENT) * 2 <= 2 * STRIP) };
        const { assert!((DRAWING + SIGN + PAVEMENT) * 3 > 2 * STRIP) };
        // At lower densities one; never less.
        assert_eq!(most_pixel(3 * STRIP / 2, 48), 1);
        assert_eq!(most_pixel(STRIP, 32), 1);
        assert_eq!(most_pixel(40, 32), 1);
        // A strip he made taller holds larger creatures.
        assert_eq!([300, 400].map(|strip| most_pixel(strip, 64)), [3, 4]);
        // The reader takes the largest whole scale whose town stands in the room, and a creature's
        // pixel is half that, rounded up. Whatever the town's height in its own units, the shorter
        // room brings the scale that draws creatures at the pixel wanted.
        for tall in [60, 82, 137, 200] {
            for scale in 3..=16 {
                for over in [0, tall / 2, tall - 1] {
                    let room = tall * scale + over;
                    let pixel = (scale + 1) / 2;
                    for most in 1..pixel {
                        let shorter = shorter_room(room, pixel, most);
                        let brought = (shorter / tall).max(2);
                        assert_eq!((brought + 1) / 2, most, "{tall} {scale} {over} {most}");
                    }
                }
            }
        }
    }
}
