//! What he has selected in a field, in the window's own colours. Windows draws a field's selection
//! in the system's blue and has no way to say otherwise, so a field is painted off screen, its
//! selected words are drawn over in the theme's, and the whole is shown in one step.

use super::*;

/// The ground of selected words: the accent over the field's own ground, light enough that the
/// words stay the strongest thing on it.
pub(super) fn colour(ground: Color) -> Color {
    let strength = if DAYLIGHT.get() { 24 } else { 36 };
    mix(ground, kit().full, strength)
}

/// Whether a message may change what is selected, what the field says or how far it has scrolled.
/// Windows answers these by drawing on the screen at once, which would show its own colours first.
pub(super) fn redraws(msg: u32, buttons: usize) -> bool {
    match msg {
        // The pointer selects only while its button is held.
        0x200 => buttons & 1 != 0,
        0x7 | 0x8 | 0xc | 0x113 | 0x114 | 0x115 | 0x20a => true,
        0xb1 | 0xb5..=0xb7 | 0xc2 | 0xc7 => true,
        0x100..=0x102 | 0x109 | 0x10f => true,
        0x201..=0x203 | 0x300..=0x304 => true,
        _ => false,
    }
}

/// The selected part of each line on view: which letters of the text it holds, given where the
/// line starts and how long it is.
fn part(selected: [usize; 2], start: usize, length: usize) -> Option<[usize; 2]> {
    let [from, to] = selected;
    let part = [from.max(start), to.min(start + length)];
    (part[0] < part[1]).then_some(part)
}

/// Draws the selection of a field that has the keyboard over what Windows drew.
pub(super) fn draw(child: Handle, id: i32, c: &Canvas) {
    const GET_SELECTION: u32 = 0xb0;
    const GET_AREA: u32 = 0xb2;
    const LINE_COUNT: u32 = 0xba;
    const LINE_START: u32 = 0xbb;
    const LINE_LENGTH: u32 = 0xc1;
    const FIRST_LINE: u32 = 0xce;
    const PLACE_OF: u32 = 0xd6;
    if HIGH.get() || unsafe { GetFocus() } != child {
        return;
    }
    let ask = |msg: u32, a: usize| unsafe { SendMessageW(child, msg, a, 0) };
    let [mut from, mut to] = [0u32; 2];
    unsafe {
        SendMessageW(
            child,
            GET_SELECTION,
            &raw mut from as usize,
            &raw mut to as isize,
        );
    }
    if from >= to {
        return;
    }
    let text = text_of(child);
    let mut area = Rect::default();
    unsafe { SendMessageW(child, GET_AREA, 0, &raw mut area as isize) };
    let several = unsafe { GetWindowLongW(child, -16) } & 0x4 != 0;
    let (first, count) = if several {
        (ask(FIRST_LINE, 0), ask(LINE_COUNT, 0))
    } else {
        (0, 1)
    };
    let words = words_of(id);
    let tall = c.height(words);
    let ground = colour(ground(id));
    for line in first.max(0) as usize..count.max(0) as usize {
        let (start, length) = if several {
            let start = ask(LINE_START, line).max(0) as usize;
            (start, ask(LINE_LENGTH, start).max(0) as usize)
        } else {
            (0, text.len())
        };
        let Some([a, b]) = part([from as usize, to as usize], start, length.min(text.len())) else {
            continue;
        };
        let place = ask(PLACE_OF, a);
        if place == -1 {
            continue;
        }
        let [x, y] = [place as i16 as i32, (place >> 16) as i16 as i32];
        if y >= area.bottom {
            break;
        }
        // A field scrolled sideways starts its selection before its edge.
        let mut a = a;
        let mut x = x;
        while x < area.left && a < b {
            a += 1;
            let next = ask(PLACE_OF, a);
            if next == -1 {
                break;
            }
            x = next as i16 as i32;
        }
        let picked = String::from_utf16_lossy(text.get(a..b).unwrap_or_default());
        let wide = c.width(&picked, words).min(area.right - x);
        if wide <= 0 {
            continue;
        }
        c.fill(x, y, wide, tall, ground);
        c.selected([x, y, wide, tall], &picked, words);
        // Windows rounds the width of selected words up: what is left of its own colour goes too.
        let system = unsafe { GetSysColor(HIGHLIGHT) };
        for (dx, dy) in (0..3).flat_map(|dx| (0..tall).map(move |dy| (dx, dy))) {
            unsafe {
                if paint::GetPixel(c.dc, x + wide + dx, y + dy) == system {
                    paint::SetPixelV(c.dc, x + wide + dx, y + dy, ground);
                }
            }
        }
    }
}

fn text_of(child: Handle) -> Vec<u16> {
    let mut text = vec![0u16; unsafe { GetWindowTextLengthW(child) }.max(0) as usize + 1];
    let length = unsafe { GetWindowTextW(child, text.as_mut_ptr(), text.len() as i32) };
    text.truncate(length.max(0) as usize);
    text
}

#[cfg(test)]
mod tests {
    use super::*;

    /// How far apart two colours stand, as WCAG counts it.
    fn contrast(a: Color, b: Color) -> f32 {
        let light = |c: Color| {
            let channel = |shift: u32| {
                let v = ((c >> shift) & 255) as f32 / 255.;
                if v <= 0.04045 {
                    v / 12.92
                } else {
                    ((v + 0.055) / 1.055).powf(2.4)
                }
            };
            0.2126 * channel(0) + 0.7152 * channel(8) + 0.0722 * channel(16)
        };
        let (a, b) = (light(a), light(b));
        (a.max(b) + 0.05) / (a.min(b) + 0.05)
    }

    #[test]
    fn selected_words_read_well_on_the_accent_by_night_and_by_day() {
        for day in [false, true] {
            DAYLIGHT.set(day);
            for id in EDITS {
                let ground = ground(id);
                let selected = colour(ground);
                assert!(contrast(kit().ink, selected) >= 7., "{id} by day: {day}");
                // It is seen as selected, and is no colour but the theme's own.
                assert!(contrast(ground, selected) >= 1.25, "{id} by day: {day}");
            }
        }
        DAYLIGHT.set(false);
    }

    #[test]
    fn a_selection_over_several_lines_takes_its_part_of_each() {
        // "one two" and "three" on two lines, their break between them.
        assert_eq!(part([4, 11], 0, 7), Some([4, 7]));
        assert_eq!(part([4, 11], 9, 5), Some([9, 11]));
        assert_eq!(part([0, 4], 9, 5), None);
        assert_eq!(part([7, 9], 0, 7), None);
    }

    #[test]
    fn only_what_may_change_a_field_holds_its_drawing_back() {
        assert!(redraws(0x200, 1) && !redraws(0x200, 0));
        assert!([0x102, 0xb1, 0x302].into_iter().all(|msg| redraws(msg, 0)));
        assert!(
            [0xf, 0x318, 0xb0, 0x87]
                .into_iter()
                .all(|msg| !redraws(msg, 1))
        );
    }
}
