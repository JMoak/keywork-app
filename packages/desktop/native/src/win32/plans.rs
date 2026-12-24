//! A plan's card: every limit on it, how much of each is used and when it starts again. It hangs
//! under the plan's gauge in the title bar, or under its stall in the market.

use super::*;
use paint::{Align, Canvas, HEAD_TITLE, SMALL, SMALL_NAME, kit};

const PAD: i32 = 14;
/// Where the plan's name stands, and where the first limit begins under it.
const TITLE: [i32; 2] = [9, 22];
const ROWS: i32 = 38;
/// A limit's own line, when it starts again under it, and the room to the next.
const LIMIT: i32 = 18;
const RESETS: i32 = 16;
const APART: i32 = 8;
const GAP: i32 = 12;
const FOOT: i32 = 12;
const WIDTHS: [i32; 2] = [236, 380];

/// Which plan's card hangs, and under what: its gauge, or its stall where the town shows that, in
/// logical pixels.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) struct Hang {
    pub plan: i32,
    pub stall: Option<[i32; 4]>,
}
#[derive(Default)]
pub(super) struct Card {
    open: Option<Hang>,
    /// The press under way closed this one: the same press must not open it again.
    shut: Option<Hang>,
}
impl Card {
    pub(super) fn hangs(&self) -> Option<Hang> {
        self.open
    }
}
thread_local! {
    static OPEN: Cell<Option<usize>> = const { Cell::new(None) };
}

fn hung<T>(read: impl FnOnce(&Plan) -> T) -> Option<T> {
    frame::plan(OPEN.get()?, read)
}

/// How tall the card stands with these limits, and where each begins: `resets` says which of them
/// say when they start again.
fn rows(resets: &[bool], read: bool) -> (Vec<i32>, i32) {
    let mut y = ROWS;
    let mut tops = Vec::new();
    for &says in resets {
        tops.push(y);
        y += LIMIT + if says { RESETS } else { 0 } + APART;
    }
    let end = if resets.is_empty() { y } else { y - APART };
    (tops, end + if read { APART + RESETS } else { 0 } + FOOT)
}
fn rows_of(plan: &Plan) -> (Vec<i32>, i32) {
    let resets: Vec<bool> = plan.limits.iter().map(|l| !l.resets.is_empty()).collect();
    rows(&resets, !plan.read.is_empty())
}
fn share(percent: i32) -> String {
    format!("{percent}%")
}

/// The card's width and height in logical pixels.
pub(super) fn size(c: &Canvas) -> [i32; 2] {
    hung(|plan| {
        let up = |px: i32| (px * 96 + c.dpi - 1) / c.dpi;
        let limits = plan.limits.iter();
        let label = limits.clone().map(|l| c.width(&l.label, SMALL)).max();
        let line = label.unwrap_or(0) + frame::blocks(c.dpi) + c.width("100%", SMALL_NAME);
        let words = limits
            .map(|l| c.width(&l.resets, SMALL))
            .chain([
                c.width(&plan.name, HEAD_TITLE),
                c.width(&plan.read, SMALL),
                line + 2 * c.px(GAP),
            ])
            .max()
            .unwrap_or(0);
        let wide = (up(words) + 2 * PAD + 2).clamp(WIDTHS[0], WIDTHS[1]);
        [wide, rows_of(plan).1]
    })
    .unwrap_or_default()
}

/// Where a card this large stands in a window: right under its gauge, its shares in line with the
/// gauge's own; or in the middle under its stall, over it where there is no room beneath.
pub(super) fn place(
    [width, height]: [i32; 2],
    [wide, tall]: [i32; 2],
    gauge: i32,
    stall: Option<[i32; 4]>,
) -> [i32; 4] {
    const EDGE: i32 = 8;
    let wide = wide.min(width - 2 * EDGE);
    let lowest = height - EDGE - tall;
    let [x, y] = match stall {
        None => [gauge + PAD - wide, frame::BAR + 2],
        Some([x, y, w, h]) => {
            let under = y + h + 6;
            let over = y - 6 - tall;
            let y = if under > lowest && over >= frame::BAR {
                over
            } else {
                under
            };
            [x + w / 2 - wide / 2, y]
        }
    };
    [
        x.clamp(EDGE, (width - EDGE - wide).max(EDGE)),
        y.min(lowest).max(frame::BAR),
        wide,
        tall,
    ]
}

pub(super) fn draw(c: &Canvas) {
    hung(|plan| {
        let k = kit();
        c.boxed(c.full(), k.raise, k.edge_hi);
        let left = c.px(PAD);
        let room = c.w - 2 * left;
        c.write(
            [left, c.px(TITLE[0]), room, c.px(TITLE[1])],
            &plan.name,
            HEAD_TITLE,
            k.ink,
            Align::Left,
        );
        let blocks = frame::blocks(c.dpi);
        let percent = c.width("100%", SMALL_NAME);
        let gauge = left + room - percent - c.px(GAP) - blocks;
        let (tops, tall) = rows_of(plan);
        for (limit, top) in plan.limits.iter().zip(tops) {
            let y = c.px(top);
            let line = c.px(LIMIT);
            c.write(
                [left, y, gauge - c.px(GAP) - left, line],
                &limit.label,
                SMALL,
                k.glyph,
                Align::Left,
            );
            frame::draw_blocks(c, [gauge, y, line], limit.percent, limit.amber);
            c.write(
                [left, y, room + 1, line],
                &share(limit.percent),
                SMALL_NAME,
                if limit.amber { k.amber } else { k.ink },
                Align::Right,
            );
            c.write(
                [left, y + line, room, c.px(RESETS)],
                &limit.resets,
                SMALL,
                k.quiet,
                Align::Left,
            );
        }
        c.write(
            [left, c.px(tall - FOOT - RESETS), room, c.px(RESETS)],
            &plan.read,
            SMALL,
            k.quiet,
            Align::Left,
        );
    });
}

/// The card in words, for who hears it.
fn said(plan: &Plan) -> String {
    let mut said = plan.name.clone();
    for limit in &plan.limits {
        said.push_str(&format!(". {}, {}% used", limit.label, limit.percent));
        if !limit.resets.is_empty() {
            said.push_str(&format!(". {}", limit.resets));
        }
    }
    if !plan.read.is_empty() {
        said.push_str(&format!(". {}", plan.read));
    }
    said
}

/// The plan whose card a key opens after this one: each in its turn, and then none.
fn next(open: Option<i32>, own: i32, count: i32) -> Option<i32> {
    match open {
        None => (count > 0).then_some(own),
        Some(open) => Some((open + 1) % count.max(1)).filter(|&next| next != own),
    }
}

impl App {
    /// A press on a plan's gauge or its stall: its card opens, or closes if it was the one open.
    pub(super) fn press_plan(&mut self, plan: usize, from_stall: bool) {
        let same = |hang: Hang| hang.plan == plan as i32 && hang.stall.is_some() == from_stall;
        if self.plan.shut.take().is_some_and(same) || self.plan.open.is_some_and(same) {
            return self.close_plan();
        }
        let stall = if from_stall {
            scene::stall(self.window.child(SKY), plan)
        } else {
            None
        };
        self.hang_plan(Hang {
            plan: plan as i32,
            stall,
        });
    }
    fn hang_plan(&mut self, hang: Hang) {
        let Some(said) = frame::plan(hang.plan as usize, said) else {
            return;
        };
        self.close_picker();
        self.close_plan();
        OPEN.set(Some(hang.plan as usize));
        self.plan.open = Some(hang);
        self.window.say(PLAN_CARD, &said);
        access::announce(self.window.0, &said, false);
        self.compose();
        self.window.repaint(&[SKY]);
    }
    /// By key the plans' cards open one after another: that of the open job's program first.
    pub(super) fn step_plan(&mut self) {
        let count = self.plans.len().min(3) as i32;
        let own = self.chat.agent().and_then(|agent| {
            let mut plans = self.plans.iter().take(3);
            plans.position(|plan| plan.name == agent)
        });
        let own = own.unwrap_or(0) as i32;
        match next(self.plan.open.map(|hang| hang.plan), own, count) {
            Some(plan) => self.hang_plan(Hang { plan, stall: None }),
            None => self.close_plan(),
        }
    }
    pub(super) fn close_plan(&mut self) {
        if self.plan.open.take().is_some() {
            OPEN.set(None);
            self.compose();
            self.window.repaint(&[SKY]);
        }
    }
    /// The town moved under it: a card that hangs from a stall goes.
    pub(super) fn close_stall_plan(&mut self) {
        if self.plan.open.is_some_and(|hang| hang.stall.is_some()) {
            self.close_plan();
        }
    }
    /// A press anywhere but on the card closes it.
    pub(super) fn press_beside_plan(&mut self, hwnd: Handle) {
        self.plan.shut = None;
        if hwnd != self.window.0 && unsafe { GetDlgCtrlID(hwnd) } == PLAN_CARD {
            return;
        }
        self.plan.shut = self.plan.open;
        self.close_plan();
    }
    /// The plans were read anew: the open card holds the new reading, or goes with its plan.
    pub(super) fn refresh_plan(&mut self) {
        let Some(hang) = self.plan.open else {
            return;
        };
        if let Some(said) = frame::plan(hang.plan as usize, said) {
            self.window.say(PLAN_CARD, &said);
            room::stale();
            self.window.repaint(&[PLAN_CARD]);
        } else {
            self.close_plan();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::Limit;

    #[test]
    fn the_card_hangs_under_its_gauge_with_the_shares_in_line_or_under_its_stall() {
        let size = [260, 140];
        let window = [1280, 750];
        let [x, y, w, h] = place(window, size, 1130, None);
        assert_eq!([x + w - PAD, y, h], [1130, frame::BAR + 2, 140]);
        // In the middle under the stall, and over it where the window ends too soon.
        assert_eq!(
            place(window, size, 0, Some([800, 200, 40, 50])),
            [690, 256, 260, 140]
        );
        assert_eq!(
            place([1280, 380], size, 0, Some([800, 200, 40, 50])),
            [690, 54, 260, 140]
        );
        // It never leaves the window, whatever it hangs from.
        for width in [400, 660, 1280] {
            for height in [420, 750] {
                for at in [-60, 0, 200, 390, 1270] {
                    for stall in [None, Some([at, at / 2, 40, 50])] {
                        let [x, y, w, h] = place([width, height], [380, 220], at, stall);
                        assert!(x >= 8 && x + w <= width - 8, "{at} in {width}");
                        assert!(y >= frame::BAR && y + h <= height - 8, "{at} in {height}");
                    }
                }
            }
        }
    }

    #[test]
    fn each_limit_has_its_line_and_its_words_and_the_age_stands_last() {
        assert_eq!(rows(&[true, true], false), (vec![38, 80], 126));
        assert_eq!(rows(&[true, false], true), (vec![38, 80], 134));
        assert_eq!(rows(&[], false), (vec![], 50));
    }

    #[test]
    fn the_key_opens_each_plans_card_in_turn_and_then_none() {
        assert_eq!([next(None, 1, 3), next(Some(1), 1, 3)], [Some(1), Some(2)]);
        assert_eq!([next(Some(2), 1, 3), next(Some(0), 1, 3)], [Some(0), None]);
        assert_eq!([next(None, 0, 1), next(Some(0), 0, 1)], [Some(0), None]);
        assert_eq!([next(None, 0, 0), next(Some(0), 0, 0)], [None, None]);
    }

    #[test]
    fn the_card_says_every_limit_and_how_old_the_reading_is() {
        let limit = |label: &str, percent, resets: &str| Limit {
            label: label.into(),
            percent,
            amber: false,
            resets: resets.into(),
        };
        let plan = Plan {
            name: "Claude".into(),
            percent: 46,
            amber: false,
            resets: String::new(),
            read: "read 2 hours ago".into(),
            limits: vec![
                limit("Session", 12, "Starts again at 14:00"),
                limit("Weekly", 46, ""),
            ],
        };
        assert_eq!(
            said(&plan),
            "Claude. Session, 12% used. Starts again at 14:00. Weekly, 46% used. read 2 hours ago"
        );
    }
}
