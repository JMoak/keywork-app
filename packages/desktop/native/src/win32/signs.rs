//! The place signs under the street: each names the project of the lots above it and counts its
//! open jobs. A press on one shows that project's jobs.

use super::*;
use paint::{Align, Canvas, Press, WHERE, kit};
use room::Place;

thread_local! {
    static SIGNS: RefCell<Vec<Sign>> = const { RefCell::new(Vec::new()) };
}
pub(super) const MOST: usize = (LAST_SIGN - SIGN + 1) as usize;
const PAD: i32 = 8;
const GAP: i32 = 6;

fn width(c: &Canvas, sign: &Sign) -> i32 {
    let count = c.width(&sign.count.to_string(), WHERE);
    c.width(&sign.project, WHERE) + count + c.px(GAP) + 2 * c.px(PAD) + 2 * c.px(1)
}

pub(super) fn draw(c: &Canvas, i: usize, press: Press) {
    SIGNS.with_borrow(|signs| {
        let Some(sign) = signs.get(i) else {
            return;
        };
        let k = kit();
        let lit = sign.here || press.hot || press.focused;
        let ground = if press.pressed {
            k.on
        } else {
            paint::mix(k.well, k.ground, 14)
        };
        c.boxed(c.full(), ground, if lit { k.edge_hi } else { k.empty });
        let inner = [c.px(1 + PAD), 0, c.w - 2 * c.px(1 + PAD) + c.px(1), c.h];
        let words = if lit { k.ink } else { k.glyph };
        let count = sign.count.to_string();
        let project = [
            inner[0],
            0,
            inner[2] - c.width(&count, WHERE) - c.px(GAP),
            c.h,
        ];
        c.write(project, &sign.project, WHERE, words, Align::Left);
        c.write(inner, &count, WHERE, k.quiet, Align::Right);
        if press.focused {
            c.focus(c.full());
        }
    });
}

/// A sign before it stands: the lots it belongs under, in the town's own pixels.
#[derive(Clone, Copy)]
struct Wanted {
    index: usize,
    centre: i32,
    width: i32,
    here: bool,
    count: usize,
}

/// Where each sign's left edge goes in a town `width` wide. Signs that would meet step aside
/// together, each as little as it can. When that takes one further than half its own width from
/// its lots, a sign goes: the one with the fewest jobs, and never the open job's first.
fn stand(mut wanted: Vec<Wanted>, width: i32, edge: i32, gap: i32) -> Vec<(usize, i32, i32)> {
    wanted.retain(|sign| sign.width <= width - 2 * edge);
    wanted.sort_by_key(|sign| (sign.centre, sign.index));
    let home =
        |sign: &Wanted| (sign.centre - sign.width / 2).clamp(edge, width - edge - sign.width);
    while !wanted.is_empty() {
        // Runs of signs that touch, each as [its left edge, its width, its signs, and what they
        // would have liked that edge to be in all].
        let mut runs: Vec<[i32; 4]> = Vec::new();
        for sign in &wanted {
            let mut run = [home(sign), sign.width, 1, home(sign)];
            while let Some(&[left, wide, count, wish]) = runs.last() {
                if left + wide + gap <= run[0] {
                    break;
                }
                runs.pop();
                run[3] += wish - run[2] * (wide + gap);
                run[2] += count;
                run[1] += wide + gap;
                run[0] = (run[3] / run[2]).clamp(edge, (width - edge - run[1]).max(edge));
            }
            runs.push(run);
        }
        let mut stood = Vec::new();
        let mut signs = wanted.iter();
        for [left, _, count, _] in runs {
            let mut x = left;
            for sign in signs.by_ref().take(count as usize) {
                stood.push((sign.index, x, sign.width));
                x += sign.width + gap;
            }
        }
        let fits = wanted.iter().zip(&stood).all(|(sign, &(_, x, wide))| {
            (x - home(sign)).abs() <= wide / 2 && x + wide <= width - edge
        });
        if fits {
            return stood;
        }
        let least = (0..wanted.len()).min_by_key(|&i| (wanted[i].here, wanted[i].count));
        wanted.remove(least.unwrap_or(0));
    }
    Vec::new()
}

/// The signs under the lots as the town now shows them. One that would cover a creature is not
/// drawn.
pub(super) fn places(app: &App, dpi: i32) -> Vec<Place> {
    let count = SIGNS.with_borrow(Vec::len);
    let mut places: Vec<Place> = (0..count as i32)
        .map(|i| Place {
            id: SIGN + i,
            x: 0,
            y: 0,
            width: 0,
            height: 0,
        })
        .collect();
    let sky = app.window.child(SKY);
    let pane = scene::size_of_stage(sky);
    if count == 0 || app.town.camera.mapped() || app.town.revision != app.signs.0 {
        return places;
    }
    let lots = scene::lots([pane.w, pane.h]);
    let wanted = SIGNS.with_borrow(|signs| {
        paint::with_canvas(sky, dpi, |c| {
            signs
                .iter()
                .enumerate()
                .filter_map(|(index, sign)| {
                    let spans = sign
                        .lots
                        .iter()
                        .filter_map(|&lot| lots.get(&app.town.resident(lot)?.key));
                    let [left, right] = spans.fold([i32::MAX, i32::MIN], |all, span| {
                        [all[0].min(span[0]), all[1].max(span[1])]
                    });
                    (left < right).then(|| Wanted {
                        index,
                        centre: (left + right) / 2,
                        width: width(c, sign),
                        here: sign.here,
                        count: sign.count,
                    })
                })
                .collect::<Vec<_>>()
        })
    });
    let px = |n: i32| (n * dpi + 48) / 96;
    let y = pane.h - px(if app.home { 40 } else { 32 });
    let height = px(room::PLATE);
    for (index, x, wide) in stand(wanted.unwrap_or_default(), pane.w, px(8), px(8)) {
        if y > px(frame::BAR) && !scene::stands_in([pane.w, pane.h], [x, y, wide, height], false) {
            let place = &mut places[index];
            (place.x, place.y, place.width, place.height) = (x, y, wide, height);
        }
    }
    places
}

impl App {
    /// The reader named the lots anew.
    pub(super) fn show_signs(&mut self) {
        SIGNS.with_borrow_mut(|signs| {
            *signs = self.signs.1.iter().take(MOST).cloned().collect();
        });
        for (i, sign) in self.signs.1.iter().take(MOST).enumerate() {
            let jobs = if sign.count == 1 { "job" } else { "jobs" };
            self.window.say(
                SIGN + i as i32,
                &format!("{}, {} open {jobs}", sign.project, sign.count),
            );
        }
        self.compose();
        room::track_names();
        self.window.repaint(&[SKY]);
    }
    /// The project's jobs alone stand in the rail. Home has no rail, so there its newest job
    /// opens with them.
    pub(super) fn press_sign(&mut self, i: usize) -> Outcome {
        let Some(project) = self.signs.1.get(i).map(|sign| sign.project.clone()) else {
            return Ok(());
        };
        let again = !self.home && self.window.value(SEARCH) == project;
        self.window.text(SEARCH, if again { "" } else { &project });
        self.find()?;
        if self.home {
            let newest = self
                .jobs
                .rows
                .iter()
                .find(|job| job.project == project)
                .map(|job| job.key.clone());
            if let Some(key) = newest {
                return self.open_job(&key);
            }
        }
        self.show_jobs_pane()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn wanted(index: usize, centre: i32, width: i32, here: bool, count: usize) -> Wanted {
        Wanted {
            index,
            centre,
            width,
            here,
            count,
        }
    }

    #[test]
    fn a_sign_stands_under_the_middle_of_its_lots_and_never_meets_another() {
        let alone = stand(
            vec![wanted(0, 400, 100, true, 3), wanted(1, 900, 110, false, 2)],
            1280,
            8,
            8,
        );
        assert_eq!(alone, [(0, 350, 100), (1, 845, 110)]);
        // Two that would meet share the step aside; when half a width is not enough, the one that
        // is not the open job's goes.
        let near = stand(
            vec![wanted(1, 470, 100, false, 9), wanted(0, 400, 100, true, 1)],
            1280,
            8,
            8,
        );
        assert_eq!(near, [(0, 331, 100), (1, 439, 100)]);
        let close = stand(
            vec![wanted(1, 400, 100, false, 9), wanted(0, 400, 100, true, 1)],
            1280,
            8,
            8,
        );
        assert_eq!(close, [(0, 350, 100)]);
        // With the open job's sign elsewhere, the one with fewer jobs goes.
        let fewer = stand(
            vec![
                wanted(0, 900, 100, true, 1),
                wanted(1, 400, 100, false, 2),
                wanted(2, 400, 100, false, 7),
            ],
            1280,
            8,
            8,
        );
        assert_eq!(fewer, [(2, 350, 100), (0, 850, 100)]);
        // Kept inside the town at either end, and never wider than it.
        assert_eq!(
            stand(vec![wanted(0, 5, 100, false, 1)], 1280, 8, 8),
            [(0, 8, 100)]
        );
        assert!(stand(vec![wanted(0, 50, 500, false, 1)], 400, 8, 8).is_empty());
        for width in [420, 900, 1280, 3440] {
            let many = (0..6)
                .map(|i| wanted(i, (i as i32 * 2 + 1) * width / 12, 120, i == 2, i))
                .collect();
            let stood = stand(many, width, 8, 8);
            assert!(stood.iter().any(|&(i, ..)| i == 2));
            assert!(
                width < 900 || stood.len() == 6,
                "six fit where there is room"
            );
            for (i, a) in stood.iter().enumerate() {
                assert!(a.1 >= 8 && a.1 + a.2 <= width - 8);
                for b in &stood[i + 1..] {
                    assert!(a.1 + a.2 + 8 <= b.1 || b.1 + b.2 + 8 <= a.1);
                }
            }
        }
    }
}
