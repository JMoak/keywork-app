//! Prose with commands in it, on a card or a choice: what stands between backticks is drawn in the
//! code face, without the marks.

use super::*;
use paint::{Align, Canvas, Face};

/// One stretch of a line, and whether it is a command: those stand in the code face, as they do in
/// a conversation.
pub(super) type Run = (String, bool);

/// A line's words, each in the stretches it is made of. Backticks go in pairs or stay as written.
fn words(text: &str) -> Vec<Vec<Run>> {
    let paired = text.matches('`').count().is_multiple_of(2);
    let mut code = false;
    let mut out = Vec::new();
    for word in text.split_whitespace() {
        let mut runs: Vec<Run> = Vec::new();
        for (i, part) in word.split(|c| paired && c == '`').enumerate() {
            code ^= i > 0;
            if !part.is_empty() {
                runs.push((part.to_owned(), code));
            }
        }
        if !runs.is_empty() {
            out.push(runs);
        }
    }
    out
}
/// The line with another word behind it, a stretch in one face kept whole. The space between two
/// faces is the prose's own: a space of the code face is twice as wide.
fn longer(line: &[Run], word: &[Run]) -> Vec<Run> {
    let mut all = line.to_vec();
    for (i, (text, code)) in word.iter().enumerate() {
        let mut space = if i == 0 && !line.is_empty() { " " } else { "" };
        if *code && let Some(last) = all.last_mut().filter(|last| !last.1) {
            last.0.push_str(space);
            space = "";
        }
        match all.last_mut().filter(|last| last.1 == *code) {
            Some(last) => last.0.push_str(&format!("{space}{text}")),
            None => all.push((format!("{space}{text}"), *code)),
        }
    }
    all
}
/// The text without the marks round its commands, for a name that is read aloud.
pub(super) fn plain(text: &str) -> String {
    if text.matches('`').count().is_multiple_of(2) {
        text.replace('`', "")
    } else {
        text.to_owned()
    }
}

/// What a run is drawn in: the prose's own face, and the code face of its size.
fn face_of(code: bool, face: Face) -> Face {
    match (code, face) {
        (false, _) => face,
        (true, paint::SMALL) => paint::KEY,
        (true, _) => paint::CODE,
    }
}
pub(super) fn width(c: &Canvas, line: &[Run], face: Face) -> i32 {
    line.iter()
        .map(|(text, code)| c.width(text, face_of(*code, face)))
        .sum()
}
/// The text broken into lines no wider than `room`.
pub(super) fn broken(c: &Canvas, room: i32, text: &str, face: Face) -> Vec<Vec<Run>> {
    broken_by(room, text, |line| width(c, line, face))
}
/// The same, by whatever measures a line. A word wider than a line by itself, as a long path is,
/// goes on over as many lines as it needs (`pieces`): nothing is ever left past the edge.
pub(super) fn broken_by(room: i32, text: &str, wide: impl Fn(&[Run]) -> i32) -> Vec<Vec<Run>> {
    let mut lines: Vec<Vec<Run>> = Vec::new();
    for word in words(text) {
        let more = lines.last().map(|line| longer(line, &word));
        match more.filter(|line| wide(line) <= room) {
            Some(line) => *lines.last_mut().unwrap() = line,
            None => lines.extend(pieces(room, word, &wide)),
        }
    }
    lines
}
/// A word in the pieces that each fit a line. A piece ends after a separator of a path, or a
/// stop or a hyphen, where one stands in its last third; else where the line ends.
fn pieces(room: i32, word: Vec<Run>, wide: &impl Fn(&[Run]) -> i32) -> Vec<Vec<Run>> {
    if wide(&word) <= room {
        return vec![word];
    }
    let letters: Vec<(char, bool)> = word
        .iter()
        .flat_map(|(text, code)| text.chars().map(move |letter| (letter, *code)))
        .collect();
    let runs = |letters: &[(char, bool)]| {
        let mut runs: Vec<Run> = Vec::new();
        for &(letter, code) in letters {
            match runs.last_mut().filter(|last| last.1 == code) {
                Some(last) => last.0.push(letter),
                None => runs.push((letter.to_string(), code)),
            }
        }
        runs
    };
    let mut out = Vec::new();
    let mut from = 0;
    while from < letters.len() {
        // As many letters as fit, and one at least.
        let mut most = 1;
        while from + most < letters.len() && wide(&runs(&letters[from..=from + most])) <= room {
            most += 1;
        }
        let rest = letters.len() - from - most;
        let after = |at: &usize| matches!(letters[from + at - 1].0, '\\' | '/' | '-' | '_' | '.');
        let cut = if rest == 0 {
            most
        } else {
            ((most * 2 / 3).max(1)..=most)
                .rev()
                .find(after)
                .unwrap_or(most)
        };
        out.push(runs(&letters[from..from + cut]));
        from += cut;
    }
    out
}
/// Lines past the last of `most` go on behind it, where the edge ends them.
pub(super) fn at_most(mut lines: Vec<Vec<Run>>, most: usize) -> Vec<Vec<Run>> {
    if lines.len() > most {
        let rest = lines.split_off(most - 1);
        lines.push(
            rest.iter()
                .fold(Vec::new(), |line, next| longer(&line, next)),
        );
    }
    lines
}
/// One line from the left of `area`, its commands in the second ink. It ends in an ellipsis where
/// it is longer than its area.
pub(super) fn draw(
    c: &Canvas,
    [x, y, wide, tall]: [i32; 4],
    line: &[Run],
    face: Face,
    [ink, code_ink]: [u32; 2],
) {
    let (mut at, end) = (x, x + wide);
    for (text, code) in line {
        if at >= end {
            break;
        }
        let ink = if *code { code_ink } else { ink };
        let face = face_of(*code, face);
        c.write([at, y, end - at, tall], text, face, ink, Align::Left);
        at += c.width(text, face);
    }
}
/// A single line of prose, as `draw` draws it.
pub(super) fn line(text: &str) -> Vec<Run> {
    words(text)
        .iter()
        .fold(Vec::new(), |line, word| longer(&line, word))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_command_on_a_card_stands_in_the_code_face_and_a_lone_mark_as_written() {
        let run = |text: &str, code| (text.to_owned(), code);
        assert_eq!(
            line("Sign in: run `codex login` in a terminal"),
            [
                run("Sign in: run ", false),
                run("codex login", true),
                run(" in a terminal", false)
            ]
        );
        assert_eq!(
            line("(`x`)."),
            [run("(", false), run("x", true), run(").", false)]
        );
        assert_eq!(line("it`s  here"), [run("it`s here", false)]);
    }

    #[test]
    fn a_word_longer_than_a_line_goes_on_in_pieces_and_nothing_is_left_past_the_edge() {
        // Every letter is one wide.
        let wide = |line: &[Run]| {
            line.iter()
                .map(|(text, _)| text.chars().count() as i32)
                .sum()
        };
        let said = |lines: &[Vec<Run>]| -> Vec<String> {
            lines
                .iter()
                .map(|line| line.iter().map(|(text, _)| text.as_str()).collect())
                .collect()
        };
        // Words that fit break between words, as they always did.
        assert_eq!(
            said(&broken_by(12, "let it work in here", wide)),
            ["let it work", "in here"]
        );
        // A path wider than the line ends each piece after a separator, and the words after it
        // go on behind its last piece.
        let path = r"C:\Users\keeper\AppData\Local\Temp\claude\orders";
        let lines = broken_by(20, &format!("work in {path} now"), wide);
        assert_eq!(
            said(&lines),
            [
                "work in",
                r"C:\Users\keeper\",
                r"AppData\Local\Temp\",
                r"claude\orders now"
            ]
        );
        assert!(lines.iter().all(|line| wide(line) <= 20));
        // Nothing is lost on the way, whatever the width: the pieces are the word again.
        for room in 1..60 {
            let lines = broken_by(room, &format!("work in {path} now"), wide);
            assert!(lines.iter().all(|line| wide(line) <= room.max(1)), "{room}");
            assert_eq!(
                said(&lines).concat().replace(' ', ""),
                format!("workin{path}now")
            );
        }
        // A command between marks keeps its face through the break.
        let lines = broken_by(8, "like `printf-matcha-teas` here", wide);
        assert!(lines.iter().flatten().filter(|run| run.1).count() >= 2);
        let code: String = lines
            .iter()
            .flatten()
            .filter(|run| run.1)
            .map(|run| run.0.as_str())
            .collect();
        assert_eq!(code, "printf-matcha-teas");
    }

    #[test]
    fn the_marks_are_never_read_aloud_and_a_line_past_the_last_goes_on_behind_it() {
        assert_eq!(plain("Run `claude` here"), "Run claude here");
        assert_eq!(plain("it`s here"), "it`s here");
        let lines = ["one `two`", "`three`", "four"].map(line).to_vec();
        let cut = at_most(lines.clone(), 2);
        assert_eq!(cut[0], lines[0]);
        assert_eq!(cut[1], line("`three` four"));
        assert_eq!(at_most(lines.clone(), 3), lines);
    }
}
