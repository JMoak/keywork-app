//! `@` in the message box names a file of the job's own folder. While he types the words after
//! it, a short list over the box shows what the reader finds for them; taking a row writes the
//! path into his words. The window attaches nothing and reads nothing of the file. The plus
//! beside the arrow has the pointer's way to the same: "Name a file".

use super::*;
use crate::conversation::{ADD_MENU, AT as AT_LIST, AtRow, AtRows, Choice, Choices, hex};

/// What stands on each row of the plus's short list, and the key that does the same.
const ADD_ROWS: [(&str, &str); 2] = [("Add pictures", "Ctrl+Shift+I"), ("Name a file", "@")];
/// How many letters of a row's folder show beside its name; a longer one is cut from its
/// front, so that the folder the file lies in stays.
const FOLDER_LETTERS: usize = 44;

/// The words after an `@` that he is writing: where the `@` stands, where its words end (the
/// caret may stand inside them), and what he has typed of them up to the caret.
#[derive(Debug, PartialEq, Clone)]
pub(super) struct Mention {
    pub start: usize,
    pub end: usize,
    pub typed: String,
}

/// A letter of a name after an `@`, as the engine's own terminal takes them: letters, digits
/// and `_ . / \ ~ -`.
fn names(unit: u16) -> bool {
    // Half of a letter beyond the first plane is part of a name like any letter.
    if (0xd800..=0xdfff).contains(&unit) {
        return true;
    }
    char::from_u32(unit.into()).is_some_and(|c| c.is_alphanumeric() || "_./\\~-".contains(c))
}
/// What an `@` may stand after to begin a name, as in the engine's own terminal: the very
/// start of his words, white space, or one of `( " ' [ { < = : ,`. After a letter it is part
/// of a word, as in an address.
fn opens(unit: u16) -> bool {
    char::from_u32(unit.into()).is_some_and(|c| c.is_whitespace() || "(\"'[{<=:,".contains(c))
}
/// The mention the caret stands in or at the end of, in the box's words as Windows counts
/// them; none where the caret is not in the words after an `@` that begins a name.
pub(super) fn mention(text: &[u16], caret: usize) -> Option<Mention> {
    if caret > text.len() {
        return None;
    }
    let mut from = caret;
    while from > 0 && names(text[from - 1]) {
        from -= 1;
    }
    let start = from.checked_sub(1)?;
    if text[start] != u16::from(b'@') || (start > 0 && !opens(text[start - 1])) {
        return None;
    }
    let mut end = caret;
    while end < text.len() && names(text[end]) {
        end += 1;
    }
    Some(Mention {
        start,
        end,
        typed: String::from_utf16_lossy(&text[from..caret]),
    })
}
/// What goes into his words for a row he took: `@` and its path with forward slashes; then a
/// space after a file, and after a folder its slash and no space, so that he goes on in it.
pub(super) fn inserted(row: &AtRow) -> String {
    let lead = if row.folder.is_empty() {
        String::new()
    } else {
        format!("{}/", row.folder)
    };
    let tail = if row.dir { "/" } else { " " };
    format!("@{lead}{}{tail}", row.name)
}
/// The `@` that names a file from the plus: with a space before it where the caret stands
/// right after a word.
pub(super) fn at_sign(text: &[u16], caret: usize) -> &'static str {
    match caret.checked_sub(1).and_then(|before| text.get(before)) {
        Some(&unit) if !opens(unit) => " @",
        _ => "@",
    }
}
/// A row as it is said: the path it would write.
fn said_of(row: &AtRow) -> String {
    inserted(row).trim_start_matches('@').trim_end().to_owned()
}
/// A folder as it shows beside a name: whole, or cut from its front.
fn folder_shown(folder: &str) -> String {
    let count = folder.chars().count();
    if count <= FOLDER_LETTERS {
        return folder.to_owned();
    }
    let kept: String = folder.chars().skip(count + 1 - FOLDER_LETTERS).collect();
    format!("…{kept}")
}

#[derive(Default)]
pub(super) struct At {
    /// Whether an `@` names a file where he writes now, as the reader said for that turn.
    lists: Option<(u64, bool)>,
    /// The mention whose list shows or is on its way: where its `@` stands, and the words
    /// the reader was last asked for.
    asked: Option<(usize, String)>,
    /// He shut the list with Esc: it stays shut for the `@` at this place.
    shut: Option<usize>,
    /// What he may take, as the list shows it.
    rows: Vec<AtRow>,
}

impl App {
    /// Whether an `@` in the message box names a file here: in a job of a project, and at
    /// home with a project chosen for the next job.
    pub(super) fn names_files(&self) -> bool {
        self.connected && self.at.lists == Some((self.chat.turn(), true))
    }
    pub(super) fn told_at(&mut self, turn: u64, lists: bool) {
        self.at.lists = Some((turn, lists));
        NAMES.set(self.names_files());
        if !self.names_files() && self.picker.asked() == Some(AT_LIST) {
            self.close_picker();
        }
    }
    /// He is in another place now: what an `@` names there is the reader's to say again.
    pub(super) fn at_left(&mut self) {
        self.at.shut = None;
        NAMES.set(false);
    }
    /// The box's words as Windows counts them, and the caret; none while words are selected.
    fn caret(&self) -> (Vec<u16>, Option<usize>) {
        const EM_GETSEL: u32 = 0xb0;
        let text: Vec<u16> = self.window.value(chat::DRAFT).encode_utf16().collect();
        let (mut from, mut to) = (0u32, 0u32);
        self.window.send(
            chat::DRAFT,
            EM_GETSEL,
            &mut from as *mut u32 as usize,
            &mut to as *mut u32 as isize,
        );
        (text, (from == to).then_some(to as usize))
    }
    /// His words or the caret moved: the list follows the words after the `@` the caret
    /// stands in, and goes when it stands in none.
    pub(super) fn at_follow(&mut self) -> Outcome {
        let open = self.picker.asked() == Some(AT_LIST);
        let found = if self.names_files() && !self.reviewing() {
            let (text, caret) = self.caret();
            caret.and_then(|caret| mention(&text, caret))
        } else {
            None
        };
        let Some(found) = found else {
            self.at.shut = None;
            if open {
                self.close_picker();
            }
            return Ok(());
        };
        if self.at.shut == Some(found.start) {
            return Ok(());
        }
        self.at.shut = None;
        if !open {
            self.close_picker();
            self.close_plan();
            self.picker.ask(AT_LIST);
        }
        let asking = (found.start, found.typed);
        if self.at.asked.as_ref() == Some(&asking) {
            return Ok(());
        }
        let typed = hex(&asking.1).filter(|hex| !hex.is_empty());
        self.at.asked = Some(asking);
        self.reader.send(format!(
            "at-find {} {}",
            self.chat.turn(),
            typed.as_deref().unwrap_or("-")
        ))
    }
    /// What matches came: the list shows it over the box, the first row under Enter.
    pub(super) fn show_at_rows(&mut self, found: AtRows) {
        if self.picker.asked() != Some(AT_LIST) {
            return;
        }
        let mut rows: Vec<Choice> = found
            .rows
            .iter()
            .enumerate()
            .map(|(id, row)| Choice {
                id: id as u32,
                name: format!("{}{}", row.name, if row.dir { "/" } else { "" }),
                tag: folder_shown(&row.folder),
                ..Choice::default()
            })
            .collect();
        // Its last line says that there is more than was gathered: it only tells.
        if !found.more.is_empty() {
            rows.push(Choice {
                id: rows.len() as u32,
                name: found.more,
                tells: true,
                ..Choice::default()
            });
        }
        // The keyboard stays in his words, so what the list holds is said: how many there are
        // to take and the one under Enter, or why there is none.
        let said = match found.rows.first() {
            Some(first) => format!("{} to name. {}", found.rows.len(), said_of(first)),
            None => found.empty.clone(),
        };
        if found.rows != self.at.rows || found.rows.is_empty() {
            access::announce(self.window.0, &said, false);
        }
        self.at.rows = found.rows;
        self.show_choices(Choices {
            picker: AT_LIST,
            empty: found.empty,
            rows,
        });
    }
    /// The ring moved to another row by key: it is said, as the keyboard is not in the list.
    pub(super) fn at_said(&self, row: usize) {
        if let Some(row) = self.at.rows.get(row) {
            access::announce(self.window.0, &said_of(row), false);
        }
    }
    /// The list is shut: the reader tells no more of it.
    pub(super) fn at_closed(&mut self) {
        self.at.rows.clear();
        if self.at.asked.take().is_some() && self.connected {
            let _ = self.reader.send(format!("at-shut {}", self.chat.turn()));
        }
    }
    /// He shut it with Esc: his words stay as he typed them, and it stays shut for this `@`.
    pub(super) fn at_dismiss(&mut self) {
        self.at.shut = self.at.asked.as_ref().map(|(start, _)| *start);
        self.close_picker();
    }
    /// What the list offers, each as the path it would write: a folder with its slash.
    pub(super) fn at_paths(&self) -> Vec<String> {
        self.at.rows.iter().map(said_of).collect()
    }
    /// Whether the list has a row he can take: with none, Enter sends as it always does.
    pub(super) fn at_takes(&self, row: usize) -> bool {
        row < self.at.rows.len()
    }
    /// Takes a row: its path stands in his words where the `@` and what he typed of it stood.
    /// After a file the list goes; after a folder it stays, on what is in that folder.
    pub(super) fn at_take(&mut self, row: usize) -> Outcome {
        const EM_SETSEL: u32 = 0xb1;
        const EM_REPLACESEL: u32 = 0xc2;
        let Some(taken) = self.at.rows.get(row).cloned() else {
            return Ok(());
        };
        let (text, caret) = self.caret();
        let now = caret.and_then(|caret| mention(&text, caret));
        // He clicked a row: the caret is where he left it, in the same words.
        let Some(found) =
            now.filter(|found| self.at.asked.as_ref().map(|a| a.0) == Some(found.start))
        else {
            self.close_picker();
            return Ok(());
        };
        let words = wide(&inserted(&taken));
        self.window.focus(chat::DRAFT);
        self.window
            .send(chat::DRAFT, EM_SETSEL, found.start, found.end as isize);
        self.window
            .send(chat::DRAFT, EM_REPLACESEL, 1, words.as_ptr() as isize);
        // The box tells of its change itself where it can; told twice, nothing is done twice.
        self.words_changed(chat::DRAFT)
    }
    /// The plus's "Name a file": an `@` at the caret, and its list.
    pub(super) fn name_a_file(&mut self) -> Outcome {
        const EM_REPLACESEL: u32 = 0xc2;
        if !self.names_files() || !town::shown(self.window.0, chat::DRAFT) {
            return Ok(());
        }
        self.window.focus(chat::DRAFT);
        let (text, caret) = self.caret();
        let caret = caret.unwrap_or(text.len());
        let sign = wide(at_sign(&text, caret));
        self.at.shut = None;
        self.window
            .send(chat::DRAFT, EM_REPLACESEL, 1, sign.as_ptr() as isize);
        self.words_changed(chat::DRAFT)
    }
    /// The plus beside the arrow: where an `@` names a file it opens a short list with both
    /// things it adds; elsewhere it adds pictures, as it always did.
    pub(super) fn press_add(&mut self) -> Outcome {
        if !self.names_files() {
            return self.add_pictures();
        }
        if self.picker.shuts(ADD_MENU) {
            self.close_picker();
            return Ok(());
        }
        self.close_picker();
        self.close_plan();
        self.picker.ask(ADD_MENU);
        let rows = ADD_ROWS
            .iter()
            .enumerate()
            .map(|(id, (name, key))| Choice {
                id: id as u32,
                name: (*name).to_owned(),
                tag: (*key).to_owned(),
                ..Choice::default()
            })
            .collect();
        self.show_choices(Choices {
            picker: ADD_MENU,
            empty: String::new(),
            rows,
        });
        Ok(())
    }
    /// A row of the plus's list was taken.
    pub(super) fn take_add(&mut self, row: usize) -> Outcome {
        self.close_picker();
        match row {
            0 => self.add_pictures(),
            _ => self.name_a_file(),
        }
    }
}

thread_local! {
    /// Whether an `@` names a file where he writes now, for the plus's tip.
    static NAMES: Cell<bool> = const { Cell::new(false) };
}
/// What the plus's tip says where it has both: what it adds, and the key of each.
pub(super) const ADD_TIP: &str = "Add pictures, or name a file  Ctrl+Shift+I, @";
pub(super) fn names_here() -> bool {
    NAMES.get()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn units(text: &str) -> Vec<u16> {
        text.encode_utf16().collect()
    }
    /// The mention at a caret marked `|` in the words.
    fn at(marked: &str) -> Option<(usize, usize, String)> {
        let caret = units(marked.split('|').next().unwrap()).len();
        let text = units(&marked.replace('|', ""));
        mention(&text, caret).map(|m| (m.start, m.end, m.typed))
    }

    #[test]
    fn an_at_begins_a_name_at_the_start_and_after_a_space_a_line_break_or_an_opening_bracket() {
        assert_eq!(at("@|"), Some((0, 1, String::new())));
        assert_eq!(at("@src/ti|"), Some((0, 7, "src/ti".into())));
        assert_eq!(at("See @ti|"), Some((4, 7, "ti".into())));
        assert_eq!(at("See\r\n@ti|"), Some((5, 8, "ti".into())));
        assert_eq!(at("See\t@ti|"), Some((4, 7, "ti".into())));
        // The marks a name may begin after are the terminal's own: ( " ' [ { < = : ,
        for before in ["(", "\"", "'", "[", "{", "<", "=", ":", ","] {
            assert_eq!(
                at(&format!("{before}@a|")),
                Some((1, 3, "a".into())),
                "{before}"
            );
        }
        // After a letter it is part of a word, as in an address; so it is after a closing
        // bracket, a full stop, a slash or another `@`.
        for none in [
            "keeper@exam|",
            "a)@b|",
            "a]@b|",
            "a.@b|",
            "a/@b|",
            "@@b|",
            "x@|",
        ] {
            assert_eq!(at(none), None, "{none}");
        }
        // Without an `@` before the words, and away from them, there is none.
        for none in ["src/ti|", "|", "@a |", "@a b|", "@a, b|", "| @a", "@a\r\n|"] {
            assert_eq!(at(none), None, "{none}");
        }
    }

    #[test]
    fn what_he_looks_for_is_what_stands_between_the_at_and_the_caret() {
        // Letters, digits and _ . / \ ~ - are a name's; anything else ends it.
        assert_eq!(
            at("@src\\my-file_2.test.ts|"),
            Some((0, 22, "src\\my-file_2.test.ts".into()))
        );
        assert_eq!(at("@~/notes.md|"), Some((0, 11, "~/notes.md".into())));
        for ends in [
            "@a b|", "@a,b|", "@a(b|", "@a+b|", "@a:b|", "@a\"b|", "@a#b|",
        ] {
            assert_eq!(at(ends), None, "{ends}");
        }
        assert_eq!(at("@päge/ñ9|"), Some((0, 8, "päge/ñ9".into())));
        // A letter beyond the first plane counts by its two halves, as Windows counts it.
        assert_eq!(at("@𝒂b|"), Some((0, 4, "𝒂b".into())));
        // The caret inside the words: what is before it is looked for, and the words end
        // where the name ends, so that taking a row replaces all of them.
        assert_eq!(at("@src/|times.ts and"), Some((0, 13, "src/".into())));
        assert_eq!(at("see @|ti, then"), Some((4, 7, String::new())));
        // Right before the `@` the caret is in no name.
        assert_eq!(at("see |@ti"), None);
        // The second of two is the one the caret is in.
        assert_eq!(at("@a.ts @b|"), Some((6, 8, "b".into())));
        assert_eq!(at("@a|.ts @b"), Some((0, 5, "a".into())));
        // A caret past the words is in none.
        assert_eq!(mention(&units("@a"), 9), None);
    }

    #[test]
    fn a_file_goes_in_with_a_space_after_it_and_a_folder_with_its_slash_and_none() {
        let row = |name: &str, folder: &str, dir| AtRow {
            name: name.into(),
            folder: folder.into(),
            dir,
        };
        assert_eq!(inserted(&row("times.ts", "src", false)), "@src/times.ts ");
        assert_eq!(inserted(&row("README.md", "", false)), "@README.md ");
        assert_eq!(inserted(&row("parts", "src", true)), "@src/parts/");
        assert_eq!(inserted(&row("src", "", true)), "@src/");
        // What goes in for a folder is a mention still, with the folder as what he looks for.
        let words = units(&inserted(&row("parts", "src", true)));
        assert_eq!(
            mention(&words, words.len()).map(|m| m.typed),
            Some("src/parts/".into())
        );
        // And after a file the caret stands after a space, in no mention.
        let words = units(&inserted(&row("times.ts", "src", false)));
        assert_eq!(mention(&words, words.len()), None);
    }

    #[test]
    fn the_plus_puts_an_at_where_a_name_can_begin() {
        let sign = |marked: &str| {
            let caret = units(marked.split('|').next().unwrap()).len();
            at_sign(&units(&marked.replace('|', "")), caret)
        };
        assert_eq!(sign("|"), "@");
        assert_eq!(sign("See |"), "@");
        assert_eq!(sign("See\r\n|"), "@");
        assert_eq!(sign("(|"), "@");
        // Right after a word it needs a space before it, or it would be part of the word.
        assert_eq!(sign("See|"), " @");
        assert_eq!(sign("See.| then"), " @");
        // Either way a name begins there.
        for words in ["", "See ", "See", "a)"] {
            let text = units(words);
            let with: Vec<u16> = units(&format!("{words}{}", at_sign(&text, text.len())));
            assert!(mention(&with, with.len()).is_some(), "{words:?}");
        }
    }

    #[test]
    fn a_long_folder_is_cut_from_its_front_beside_the_name() {
        assert_eq!(folder_shown("src/booking"), "src/booking");
        assert_eq!(folder_shown(""), "");
        let long = format!("packages/{}/src/win32", "deep/".repeat(12));
        let shown = folder_shown(&long);
        assert_eq!(shown.chars().count(), FOLDER_LETTERS);
        assert!(shown.starts_with('…') && shown.ends_with("/src/win32"));
        // The plus's two rows each name their key.
        assert_eq!(ADD_ROWS.map(|(_, key)| key), ["Ctrl+Shift+I", "@"]);
    }
}
