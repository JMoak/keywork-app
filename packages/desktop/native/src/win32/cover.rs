//! The cover: while the seam moves, the card over the message box opens or closes, or a picker's
//! list opens, one control stands over all that moves and draws it in a single pass. The controls
//! themselves are laid out under it, so no frame shows one of them, or the town, without the
//! others.

use super::*;
use paint::Canvas;

thread_local! {
    static SHOWN: Cell<bool> = const { Cell::new(false) };
    static DRAWING: Cell<bool> = const { Cell::new(false) };
    /// What the last layout covered while it moved. The cover stays for one layout more, which
    /// lays all of it out at rest, and then hands over a picture nothing has to move from.
    static MOVED: Cell<Moved> = const { Cell::new(Moved::Nothing) };
}
#[derive(Clone, Copy, PartialEq)]
enum Moved {
    Nothing,
    Work,
    Town,
}

fn moving() -> Moved {
    if seam::moving() {
        Moved::Town
    } else if motion::opening() {
        Moved::Work
    } else {
        Moved::Nothing
    }
}

/// Whether the cover is up: the frames go on until it has handed over.
pub(super) fn shown() -> bool {
    SHOWN.get()
}

/// Where the cover stands: over the whole window while the seam moves, and over the work under
/// the seam's strip while only something there does.
pub(super) fn place(width: i32, height: i32, town: i32) -> Option<[i32; 4]> {
    area(moving(), MOVED.get(), [width, height], town)
}
fn area(now: Moved, before: Moved, [width, height]: [i32; 2], town: i32) -> Option<[i32; 4]> {
    let top = match (now, before) {
        (Moved::Nothing, Moved::Nothing) => return None,
        (Moved::Town, _) | (_, Moved::Town) => 0,
        _ => town + SEAM_FOOT,
    };
    (height > top).then_some([0, top, width, height - top])
}
/// The town does not keep clear of what stands over it: under the cover it draws only for it.
pub(super) fn hides_town(w: Handle) -> bool {
    !DRAWING.get() && town::shown(w, COVER) && frame::area_of(w, COVER).top == 0
}
/// How far the seam's strip reaches below the seam's line.
const SEAM_FOOT: i32 = 5;

/// After a layout: the frame under way is on screen before anything else happens, and the last
/// one hands over to the controls, which draw what the cover drew.
pub(super) fn settle(w: Handle) {
    const INVALIDATE: u32 = 0x1;
    const WITH_CHILDREN: u32 = 0x80;
    const NOW: u32 = 0x100;
    let cover = unsafe { GetDlgItem(w, COVER) };
    let before = SHOWN.replace(town::shown(w, COVER));
    MOVED.set(moving());
    if !SHOWN.get() && !before {
        return;
    }
    unsafe {
        if SHOWN.get() {
            InvalidateRect(cover, std::ptr::null(), 0);
            RedrawWindow(w, std::ptr::null(), 0, WITH_CHILDREN | NOW);
        } else {
            RedrawWindow(w, std::ptr::null(), 0, INVALIDATE | WITH_CHILDREN | NOW);
        }
    }
}

/// Draws the work as it now stands: the window's own ground and boxes, then each control in the
/// order they lie over one another.
pub(super) fn draw(w: Handle, c: &Canvas) {
    const PRINT: u32 = 0x317;
    const WHOLE: isize = 0x2 | 0x4 | 0x8;
    let at = frame::area_of(w, COVER);
    let mut client = Rect::default();
    unsafe {
        GetClientRect(w, &mut client);
        let mut origin = [0i32; 2];
        GetViewportOrgEx(c.dc, origin.as_mut_ptr());
        let onto = |x: i32, y: i32| {
            SetViewportOrgEx(
                c.dc,
                origin[0] + x - at.left,
                origin[1] + y - at.top,
                std::ptr::null_mut(),
            )
        };
        onto(0, 0);
        room::paint_surface(&Canvas {
            w: client.right,
            h: client.bottom,
            ..*c
        });
        DRAWING.set(true);
        for id in room::under_the_cover(w) {
            let area = frame::area_of(w, id);
            if area.bottom <= at.top || area.top >= at.bottom {
                continue;
            }
            let saved = SaveDC(c.dc);
            onto(area.left, area.top);
            IntersectClipRect(c.dc, 0, 0, area.right - area.left, area.bottom - area.top);
            SendMessageW(GetDlgItem(w, id), PRINT, c.dc as usize, WHOLE);
            RestoreDC(c.dc, saved);
        }
        DRAWING.set(false);
        onto(at.left, at.top);
    }
}

#[link(name = "user32")]
unsafe extern "system" {
    fn RedrawWindow(w: Handle, rect: *const Rect, region: Handle, flags: u32) -> i32;
}
#[link(name = "gdi32")]
unsafe extern "system" {
    fn GetViewportOrgEx(dc: Handle, at: *mut i32) -> i32;
    fn SetViewportOrgEx(dc: Handle, x: i32, y: i32, before: *mut [i32; 2]) -> i32;
    fn IntersectClipRect(dc: Handle, left: i32, top: i32, right: i32, bottom: i32) -> i32;
    fn SaveDC(dc: Handle) -> i32;
    fn RestoreDC(dc: Handle, saved: i32) -> i32;
}

#[cfg(test)]
mod tests {
    use super::*;
    use Moved::{Nothing, Town, Work};

    #[test]
    fn the_cover_stands_over_all_that_moves_and_one_layout_longer() {
        // Under a job's strip of town.
        let town = seam::rule(750, seam::Over::Job);
        let over = |now, before| area(now, before, [1280, 750], town);
        let whole = Some([0, 0, 1280, 750]);
        let under = Some([0, town + 5, 1280, 745 - town]);
        assert_eq!(over(Nothing, Nothing), None);
        assert_eq!([over(Town, Nothing), over(Town, Work)], [whole; 2]);
        // It never shrinks while something it covered may still have to be drawn at rest.
        assert_eq!([over(Nothing, Town), over(Work, Town)], [whole; 2]);
        assert_eq!([over(Work, Nothing), over(Nothing, Work)], [under; 2]);
        // It begins under the seam's strip, which the town draws the upper half of.
        assert_eq!(area(Work, Nothing, [400, 100], 96), None);
    }
}
