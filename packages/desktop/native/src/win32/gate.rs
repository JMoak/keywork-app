//! The cards of the first minute: one question or one word at a time, at home under the town, in
//! the request card's own style and at its measure. The reader says what stands on a card and what
//! came of an answer; the window draws it and says which answer he pressed. Where a card asks who
//! should work with him the creatures stand in the town itself, and he picks one there.

use super::*;
use crate::conversation::{Quiet, hex};
use crate::model::{Gate, GateAnswer, Resident};
use paint::{Align, CARD_WORDS, Canvas, HEAD_TITLE, Press, Role, kit, kit_button};
use room::CARD_PAD;

pub(super) const MOST_ANSWERS: usize = 4;
/// Where the title stands in the card, and the lines under it.
const TITLE: [i32; 2] = [8, 22];
const LINES: i32 = 35;
const LINE: i32 = 20;
/// Between what one line of the card says and the next.
const APART: i32 = 6;
/// The town draws a creature's coat from this many hues, in this order.
const HUES: [&str; 8] = [
    "violet", "blue", "sky", "mint", "green", "orange", "pink", "yellow",
];
/// What the town calls each creature he may pick, by its place on the card.
const CANDIDATE: &str = "hatch-";

#[derive(Default)]
struct Card {
    gate: Option<Gate>,
    /// The creature picked, by its place.
    pick: usize,
}
thread_local! {
    static CARD: RefCell<Card> = RefCell::default();
    /// The card's width in device pixels as it was last laid out: its words are drawn in the
    /// lines they were counted in.
    static WIDE: Cell<i32> = const { Cell::new(0) };
}

/// What the window keeps of the card that stands.
#[derive(Default)]
pub(super) struct Standing {
    serial: u64,
    /// The pause before it can be answered; none once it has been.
    quiet: Option<Quiet>,
    /// The name he last gave and the creature he gave it to, by the card's title: the same card
    /// comes again when the engine will not have the name.
    given: Option<Given>,
    /// The card is opening: the keyboard goes to it once its parts are there.
    opens: bool,
}
struct Given {
    title: String,
    name: String,
    place: usize,
    coat: usize,
}

/// How many answers the card has; None with no card.
pub(super) fn answers() -> Option<i32> {
    CARD.with_borrow(|card| card.gate.as_ref().map(|gate| gate.answers.len() as i32))
}
/// The card as the room lays it out.
pub(super) fn standing() -> Option<room::Gated> {
    answers().map(|answers| room::Gated {
        answers,
        field: has_field(),
    })
}
/// A card that needs an answer stands: the message box is not there.
pub(super) fn asks() -> bool {
    answers().is_some_and(|count| count > 0)
}
pub(super) fn has_field() -> bool {
    CARD.with_borrow(|card| card.gate.as_ref().is_some_and(|gate| gate.field.is_some()))
}
/// How many creatures the card asks him to pick from.
pub(super) fn figures() -> usize {
    CARD.with_borrow(|card| card.gate.as_ref().map_or(0, |gate| gate.figures.len()))
}
/// The creature picked, from 1 as the town counts them; 0 with none to pick.
pub(super) fn picked() -> usize {
    CARD.with_borrow(|card| match &card.gate {
        Some(gate) if !gate.figures.is_empty() => card.pick + 1,
        _ => 0,
    })
}
/// The creature the town calls `key`, by its place on the card.
pub(super) fn candidate(key: &str) -> Option<usize> {
    let place = key.strip_prefix(CANDIDATE)?.parse().ok()?;
    (place < figures()).then_some(place)
}
/// The creature a press in the town picks, while there is one to pick: on anything else, none.
pub(super) fn pressed(target: &scene::Hit) -> Option<usize> {
    match target {
        scene::Hit::Resident(key) => candidate(key),
        _ => None,
    }
}
/// Whether this is a creature he may pick, or could have: the card may be gone already.
pub(super) fn is_candidate(key: &str) -> bool {
    key.starts_with(CANDIDATE)
}
/// What the town calls the creature at this place on the card.
pub(super) fn key_of(place: usize) -> String {
    format!("{CANDIDATE}{place}")
}
/// The creatures he may pick with the coat each wears, as the town knows them.
pub(super) fn portraits() -> Vec<(String, usize)> {
    CARD.with_borrow(|card| {
        let figures = card.gate.as_ref().map(|gate| gate.figures.as_slice());
        let figures = figures.unwrap_or_default().iter().enumerate();
        figures
            .map(|(place, (_, hue))| (key_of(place), coat(hue)))
            .collect()
    })
}
fn coat(hue: &str) -> usize {
    HUES.iter().position(|&known| known == hue).unwrap_or(0)
}
/// The coat the name is written in: that of the creature that will bear it.
pub(super) fn name_ink() -> Option<paint::Color> {
    CARD.with_borrow(|card| {
        let (_, hue) = card.gate.as_ref()?.figures.get(card.pick)?;
        Some(paint::coat(coat(hue)))
    })
}
/// The picked creature in words: "Beaver, mint".
fn who(gate: &Gate, pick: usize) -> Option<String> {
    let (figure, hue) = gate.figures.get(pick)?;
    let mut letters = figure.chars();
    let first = letters.next()?.to_uppercase();
    Some(format!("{first}{}, {hue}", letters.as_str()))
}

/// Each creature he may pick, in words.
pub(super) fn creatures() -> Vec<String> {
    CARD.with_borrow(|card| {
        let gate = card.gate.as_ref();
        let who = |gate: &Gate| {
            (0..gate.figures.len())
                .filter_map(|i| who(gate, i))
                .collect()
        };
        gate.map(who).unwrap_or_default()
    })
}

/// The answer a letter takes. Where he writes a name every letter is his, so Enter goes on.
fn answer_of(gate: &Gate, key: usize) -> Option<usize> {
    if key == 0x0d {
        return gate.answers.iter().position(|a| a.key == Some('y'));
    }
    let key = char::from(u8::try_from(key).ok()?).to_ascii_lowercase();
    if gate.field.is_some() {
        return None;
    }
    gate.answers.iter().position(|a| a.key == Some(key))
}
/// How much an answer weighs on the card: the act the card is there for more than its way out
/// and than any other, which keep the kit's plain button.
fn weight(answer: &GateAnswer) -> Role {
    if answer.key == Some('y') {
        Role::Main
    } else {
        Role::Secondary
    }
}
/// The key an answer shows on its cap.
fn cap(gate: &Gate, answer: &GateAnswer) -> String {
    match answer.key {
        Some('y') if gate.field.is_some() => "Enter".to_owned(),
        Some(key) => key.to_string(),
        None => String::new(),
    }
}

/// The card's lines as they are broken on a card this wide, and how far apart each stands from
/// the one before.
fn broken(c: &Canvas, wide: i32, lines: &[String]) -> Vec<(Vec<prose::Run>, i32)> {
    let room = wide - 2 * c.px(CARD_PAD + 1);
    let mut out = Vec::new();
    for (i, text) in lines.iter().enumerate() {
        for (j, line) in prose::broken(c, room, text, CARD_WORDS)
            .into_iter()
            .enumerate()
        {
            out.push((line, if i > 0 && j == 0 { APART } else { 0 }));
        }
    }
    out
}

/// What the card's parts need on a card `column` wide, all in logical pixels: the height of its
/// words, each answer's width, and whether the answers stand under one another.
#[derive(Clone, Copy, Debug)]
pub(super) struct Needs {
    pub head: i32,
    pub answers: [i32; MOST_ANSWERS],
    pub stacked: bool,
}
pub(super) fn needs(c: &Canvas, column: i32) -> Needs {
    let wide = c.px(column);
    WIDE.set(wide);
    CARD.with_borrow(|card| {
        let mut needs = Needs {
            head: 0,
            answers: [0; MOST_ANSWERS],
            stacked: false,
        };
        let Some(gate) = &card.gate else {
            return needs;
        };
        let words: i32 = broken(c, wide, &gate.lines)
            .iter()
            .map(|(_, apart)| LINE + apart)
            .sum();
        needs.head = if words > 0 {
            LINES + words
        } else {
            TITLE[0] + TITLE[1]
        };
        let mut total = -8;
        for (width, answer) in needs.answers.iter_mut().zip(&gate.answers) {
            let words = paint::button_width(c, &answer.label, &cap(gate, answer), Role::Secondary);
            *width = (words * 96 + c.dpi - 1) / c.dpi;
            total += *width + 8;
        }
        needs.stacked = gate.field.is_none() && total > column - 2 * (CARD_PAD + 1);
        needs
    })
}

pub(super) fn draw(c: &Canvas) {
    CARD.with_borrow(|card| {
        let Some(gate) = &card.gate else {
            return;
        };
        let k = kit();
        let left = c.px(CARD_PAD);
        let mut end = c.w + c.px(1) - left;
        if !gate.figures.is_empty() {
            // The keys that go from one creature to the next.
            let ground = paint::ground(GATE);
            for key in ["→", "←"] {
                let wide = paint::cap_width(c, key);
                paint::key_cap(c, end - wide, c.px(TITLE[0] + 3), key, ground, k.label);
                end -= wide + c.px(4);
            }
            end -= c.px(8);
        }
        c.write(
            [left, c.px(TITLE[0]), end - left, c.px(TITLE[1])],
            &gate.title,
            HEAD_TITLE,
            k.ink,
            Align::Left,
        );
        let mut y = c.px(LINES);
        for (line, apart) in broken(c, WIDE.get(), &gate.lines) {
            y += c.px(apart);
            let area = [left, y, c.w - left, c.px(LINE)];
            prose::draw(c, area, &line, CARD_WORDS, [k.prose, k.ink]);
            y += c.px(LINE);
        }
    });
}

pub(super) fn draw_answer(c: &Canvas, id: i32, press: Press) {
    CARD.with_borrow(|card| {
        let Some(gate) = &card.gate else {
            return;
        };
        let Some(answer) = gate.answers.get((id - GATE_ANSWER) as usize) else {
            return;
        };
        let u = c.px(2);
        kit_button(
            c,
            [u, u, c.w - 2 * u, c.h - 2 * u],
            &answer.label,
            &cap(gate, answer),
            weight(answer),
            Align::Left,
            press,
        );
    });
}

/// The part of the card that takes the keyboard in the message box's stead, while that is away.
pub(super) fn instead_of(w: Handle, id: i32) -> i32 {
    if id != chat::DRAFT || town::shown(w, chat::DRAFT) {
        return id;
    }
    [GATE_NAME, GATE_ANSWER]
        .into_iter()
        .find(|&part| town::shown(w, part))
        .unwrap_or(id)
}

impl App {
    /// A card came, or the one that stood went away.
    pub(super) fn set_gate(&mut self, serial: u64, gate: Option<Gate>) -> Outcome {
        let stood = answers().is_some();
        self.close_plan();
        // This sample answers by itself, with the name and the creature that stand on the card.
        if gate.is_none() && self.reader.sample == Sample::First("hatch") {
            self.gate.given = self.on_card();
        }
        self.gate.serial = serial;
        let waits = gate.as_ref().is_some_and(|gate| !gate.answers.is_empty());
        self.gate.quiet = waits.then(|| Quiet::new(Instant::now()));
        // The one beside the open door is picked to begin with.
        let mut pick = gate
            .as_ref()
            .map_or(0, |gate| gate.figures.len().saturating_sub(1) / 2);
        if let Some(gate) = &gate {
            self.window.note("");
            let (hint, mut value) = gate.field.clone().unwrap_or_default();
            if let Some(given) = self.gate.given.take_if(|given| given.title == gate.title) {
                (value, pick) = (given.name, given.place);
            }
            paint::hint(&self.window, GATE_NAME, &hint);
            self.window.text(GATE_NAME, &value);
            self.window.send(GATE_NAME, 0xb1, 0, -1);
            let mut said = gate.title.clone();
            for line in &gate.lines {
                said.push(' ');
                said.push_str(&prose::plain(line));
            }
            self.window.say(GATE, &said);
            if !hint.is_empty()
                && let Err(reason) = self.names.label(GATE_NAME, &hint)
            {
                self.window.note(reason);
            }
            for (i, answer) in gate.answers.iter().take(MOST_ANSWERS).enumerate() {
                let id = GATE_ANSWER + i as i32;
                self.window.say(id, &answer.label);
                let key = cap(gate, answer).to_uppercase();
                if let Err(reason) = self.names.shortcut(id, &key) {
                    self.window.note(reason);
                }
            }
            access::announce(self.window.0, &said, true);
        }
        CARD.set(Card { gate, pick });
        scene::candidates(portraits());
        self.name_candidate();
        // In a job he goes on with it: the card stands at home, where he meets it next.
        if self.home {
            self.close_picker();
            if waits && self.pane != room::Pane::Talk {
                self.show_pane(room::Pane::Talk)?;
            }
        }
        self.compose();
        layout(self.window.0);
        self.window.repaint(&[
            GATE,
            GATE_NAME,
            GATE_ANSWER,
            GATE_ANSWER + 1,
            LAST_GATE_ANSWER,
        ]);
        if self.home && (waits || stood) {
            self.gate.opens = true;
            self.focus_gate();
        }
        self.sync_controls();
        self.name_town();
        self.draw_blocks()
    }

    /// Where he answers takes the keyboard, or the message box once nothing is asked any more; while
    /// the card opens neither is there yet.
    pub(super) fn focus_gate(&mut self) {
        if self.gate.opens && self.home && !motion::opening() {
            self.gate.opens = false;
            self.window.focus(chat::DRAFT);
        }
    }
    /// The creature picked, under the name that stands on the card; or, once that is given, the one
    /// it was given to.
    pub(super) fn candidate_named(&self) -> Option<Resident> {
        let card = self.on_card();
        let given = card.as_ref().or(self.gate.given.as_ref())?;
        let name = given.name.trim().to_owned();
        (!name.is_empty()).then(|| Resident {
            key: key_of(given.place),
            short: name.clone(),
            name,
            coat: given.coat,
            ..Resident::default()
        })
    }
    /// The name as it stands on the card, and the creature picked for it.
    fn on_card(&self) -> Option<Given> {
        CARD.with_borrow(|card| {
            let gate = card.gate.as_ref()?;
            let (_, hue) = gate.figures.get(card.pick)?;
            Some(Given {
                title: gate.title.clone(),
                name: self.window.value(GATE_NAME),
                place: card.pick,
                coat: coat(hue),
            })
        })
    }
    /// A card has stood since the window opened its stead.
    pub(super) fn gate_stood(&self) -> bool {
        self.gate.serial > 0
    }
    /// The creature is home under its name.
    pub(super) fn forget_given(&mut self) {
        self.gate.given = None;
    }

    fn can_answer_gate(&self) -> bool {
        let ready = |quiet: &Quiet| quiet.ready(Instant::now());
        self.gate.quiet.as_ref().is_some_and(ready) && self.in_front()
    }
    /// The window came forward: a press meant for another window is never an answer.
    pub(super) fn reset_gate(&mut self) {
        if let Some(quiet) = &mut self.gate.quiet {
            *quiet = Quiet::new(Instant::now());
        }
    }
    fn record_gate_key(&mut self) {
        if let Some(quiet) = &mut self.gate.quiet {
            quiet.key(Instant::now());
        }
    }
    pub(super) fn answer_gate(&mut self, place: usize) -> Outcome {
        if !self.can_answer_gate() {
            return Ok(());
        }
        let name = self.window.value(GATE_NAME);
        let Some(line) = CARD.with_borrow(|card| {
            answer_line(
                self.gate.serial,
                card.gate.as_ref()?,
                place,
                card.pick,
                &name,
            )
        }) else {
            // Nothing written yet: the key says where the name goes.
            self.window.focus(GATE_NAME);
            return Ok(());
        };
        self.gate.quiet = None;
        self.gate.given = self.on_card();
        self.reader.send(line)
    }

    /// Another creature is picked, by a press on it or by key.
    pub(super) fn pick_figure(&mut self, place: usize) -> Outcome {
        let said = CARD.with_borrow_mut(|card| {
            if card.pick == place {
                return None;
            }
            let said = who(card.gate.as_ref()?, place)?;
            card.pick = place;
            Some(said)
        });
        let Some(said) = said else {
            return Ok(());
        };
        access::announce(self.window.0, &said, false);
        self.window.repaint(&[GATE_NAME]);
        self.name_candidate();
        self.draw_blocks()
    }

    /// Keys while a card that needs an answer stands. The arrows go from one creature to the next
    /// until he writes in the name: then left and right move in his words, and up and down pick.
    pub(super) fn gate_key(
        &mut self,
        key: usize,
        repeat: bool,
        ctrl: bool,
        focus: i32,
    ) -> Outcome<bool> {
        if ctrl || !asks() || !town::shown(self.window.0, GATE) {
            return Ok(false);
        }
        let writes = focus == GATE_NAME;
        let across = matches!(key, 0x25 | 0x27) && !(writes && self.has_written());
        if across || matches!(key, 0x26 | 0x28) {
            let count = figures();
            if count == 0 {
                return Ok(false);
            }
            let step = if matches!(key, 0x27 | 0x28) {
                1
            } else {
                count - 1
            };
            let at = CARD.with_borrow(|card| card.pick);
            self.pick_figure((at + step) % count)?;
            return Ok(true);
        }
        if field(focus) && !writes || writes && key != 0x0d {
            return Ok(false);
        }
        self.record_gate_key();
        // A button, a creature or a place in the town that has the keyboard takes Enter itself.
        let town = (town::FIRST..=town::LAST).contains(&focus)
            || focus == SKY && self.town.place.is_some();
        if key == 0x0d && (enter_click(focus) || list(focus) || town) {
            return Ok(false);
        }
        let place = CARD.with_borrow(|card| answer_of(card.gate.as_ref()?, key));
        if let Some(place) = place.filter(|_| !repeat) {
            self.answer_gate(place)?;
        }
        Ok(place.is_some())
    }
    /// The name is no longer the one that stood ready, or he has put the caret into it.
    fn has_written(&self) -> bool {
        let ready = CARD.with_borrow(|card| {
            let field = card.gate.as_ref()?.field.as_ref()?;
            Some(field.1.clone())
        });
        let name = self.window.value(GATE_NAME);
        let caret = self.window.send(GATE_NAME, 0xb0, 0, 0);
        let whole = caret as u32 >> 16 == name.encode_utf16().count() as u32 && caret & 0xffff == 0;
        ready.as_deref() != Some(name.as_str()) || !whole
    }
}

/// The line that answers a card, or None while a name it needs is missing.
fn answer_line(serial: u64, gate: &Gate, place: usize, pick: usize, name: &str) -> Option<String> {
    let answer = gate.answers.get(place)?;
    let name = name.trim();
    if gate.field.is_some() && answer.key != Some('n') && name.is_empty() {
        return None;
    }
    let words = gate.field.as_ref().and_then(|_| hex(name));
    let words = words.filter(|hex| !hex.is_empty());
    let figure = if gate.figures.is_empty() {
        "-".to_owned()
    } else {
        pick.to_string()
    };
    Some(format!(
        "gate {serial} {place} {figure} {}",
        words.as_deref().unwrap_or("-")
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn answer(key: Option<char>, label: &str) -> GateAnswer {
        GateAnswer {
            key,
            label: label.into(),
        }
    }
    fn update() -> Gate {
        Gate {
            title: "Update the engine?".into(),
            answers: vec![answer(Some('y'), "Update"), answer(Some('n'), "Not now")],
            ..Gate::default()
        }
    }
    fn hatch() -> Gate {
        Gate {
            title: "Who should work with you?".into(),
            field: Some(("Its name".into(), "Pip".into())),
            figures: vec![
                ("newfie".into(), "yellow".into()),
                ("beaver".into(), "mint".into()),
            ],
            answers: vec![answer(Some('y'), "Hatch")],
            ..Gate::default()
        }
    }

    #[test]
    fn the_act_a_card_is_there_for_weighs_more_than_its_way_out() {
        let update = update();
        assert!(weight(&update.answers[0]) == Role::Main);
        assert!(weight(&update.answers[1]) == Role::Secondary);
        // A card with one answer: that is its act.
        assert!(weight(&hatch().answers[0]) == Role::Main);
        // An answer that is neither yes nor no weighs what the way out does.
        assert!(weight(&answer(Some('a'), "Later")) == Role::Secondary);
        assert!(weight(&answer(None, "Later")) == Role::Secondary);
        // Both are as wide as they were: the heavier face is the kit's own box.
        const { assert!(paint::BUTTON_HEIGHT == 26) };
    }

    #[test]
    fn y_and_n_answer_a_question_and_a_name_takes_every_letter_but_enter() {
        let update = update();
        for (key, place) in [
            (b'Y', Some(0)),
            (b'N', Some(1)),
            (0x0d, Some(0)),
            (b'A', None),
        ] {
            assert_eq!(answer_of(&update, key.into()), place);
        }
        assert_eq!(cap(&update, &update.answers[1]), "n");
        let hatch = hatch();
        for key in *b"YNP" {
            assert_eq!(answer_of(&hatch, key.into()), None);
        }
        assert_eq!(answer_of(&hatch, 0x0d), Some(0));
        assert_eq!(cap(&hatch, &hatch.answers[0]), "Enter");
    }

    #[test]
    fn an_answer_carries_the_creature_and_its_name_and_waits_for_both() {
        assert_eq!(
            answer_line(3, &update(), 1, 0, "").as_deref(),
            Some("gate 3 1 - -")
        );
        let hatch = hatch();
        assert_eq!(
            answer_line(7, &hatch, 0, 1, " Moss ").as_deref(),
            Some("gate 7 0 1 4d6f7373")
        );
        assert_eq!(answer_line(7, &hatch, 0, 1, "  "), None);
        assert_eq!(answer_line(7, &hatch, 1, 1, "Moss"), None);
    }

    #[test]
    fn a_creature_in_the_town_is_known_by_its_place_on_the_card_and_wears_its_coat() {
        CARD.set(Card {
            gate: Some(hatch()),
            pick: 1,
        });
        assert_eq!((figures(), picked()), (2, 2));
        assert_eq!(
            portraits(),
            [("hatch-0".to_owned(), 7), ("hatch-1".to_owned(), 3)]
        );
        assert_eq!(candidate("hatch-1"), Some(1));
        for key in ["hatch-2", "hatch-", "pip", "1"] {
            assert_eq!(candidate(key), None);
        }
        assert_eq!(who(&hatch(), 1).as_deref(), Some("Beaver, mint"));
        // A press on one of them picks it, and a press on anything else in the town nothing.
        let on = |key: &str| scene::Hit::Resident(key.into());
        assert_eq!(pressed(&on("hatch-0")), Some(0));
        for other in [
            on("moss"),
            on("hatch-2"),
            scene::Hit::House,
            scene::Hit::Plan(0),
        ] {
            assert_eq!(pressed(&other), None);
        }
        CARD.set(Card::default());
        assert_eq!((figures(), picked(), candidate("hatch-0")), (0, 0, None));
        // The card is gone and it is still on the street, for a while.
        assert!(is_candidate("hatch-0") && !is_candidate("moss"));
    }
}
