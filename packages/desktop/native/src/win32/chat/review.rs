//! A request of the open job: the choices the program that asks offers, one press for each, and
//! the whole of it to read. A press counts only while the window is in front of him and the
//! request has stood a moment, so nothing meant for something else is ever an answer.

use super::*;

impl App {
    /// A request of the open job came, or was answered.
    pub(super) fn set_request(&mut self, sequence: u64, asked: Option<Asked>) {
        self.finish_review();
        let who = self.chat.who();
        let before = self.chat.ask.as_ref().map(|ask| ask.0);
        if let Some(asked) = &asked {
            let said = question(&who.0, asked);
            if is_new(before, sequence) {
                access::announce(self.window.0, &said, true);
                transcript::card_comes(self.window.0);
            }
            self.window
                .say(REVIEW, &format!("{said}. Show the whole request"));
            // The key that answers wherever the keyboard is; on the card the letter alone does.
            let keys = std::iter::once((REVIEW, cards::SHOW_KEY))
                .chain((ASK..).zip(asked.offers.iter().map(|offer| offer.key)));
            for (id, key) in keys {
                if let Err(reason) = self.names.shortcut(id, &chord(key)) {
                    self.window.note(reason);
                }
            }
            for (id, offer) in (ASK..).zip(&asked.offers) {
                let name = if offer.note.is_empty() {
                    prose::plain(&offer.label)
                } else {
                    format!("{}, {}", prose::plain(&offer.label), offer.note)
                };
                self.window.say(id, &name);
            }
        }
        let came = asked.is_some() && is_new(before, sequence);
        cards::show_request(who, asked.clone());
        self.chat.ask = request_after(sequence, asked);
        if came {
            self.something_came();
        }
        self.say_reply();
        self.chat.quiet = self.chat.ask.as_ref().map(|_| Quiet::new(Instant::now()));
        self.reset_review();
        self.sync_controls();
        self.compose();
        layout(self.window.0);
        self.window.repaint(&[REVIEW]);
        for id in ASK..=LAST_ASK {
            self.window.repaint(&[id]);
        }
    }
    /// What a letter does to the request that stands: the choice it takes, or the whole request
    /// to read. The caller says when it may: bare while the card has the keyboard, with Alt from
    /// anywhere, so a letter he types in a field is never an answer.
    pub(in crate::win32) fn request_key(&self, key: usize) -> Option<i32> {
        if !town::shown(self.window.0, ASK) {
            return None;
        }
        request_act(key, self.reviewing())
    }
    /// Where an arrow takes the keyboard from one part of the card: to the answer before or
    /// after, the box of what is asked first. It stays at either end.
    pub(in crate::win32) fn ring(&self, focus: i32, key: usize) -> Option<i32> {
        let shown = |id: &i32| town::shown(self.window.0, *id) && self.window.enabled(*id);
        let reading = self.reviewing();
        let stops: Vec<i32> = std::iter::once(if reading { CANCEL } else { REVIEW })
            .chain(ASK..=LAST_ASK)
            .filter(shown)
            .collect();
        next_stop(&stops, focus, matches!(key, 0x27 | 0x28))
    }
    /// The first part of the card that can take the keyboard: an answer, once they may be given.
    pub(in crate::win32) fn card_stop(&self) -> Option<i32> {
        let shown = |id: &i32| town::shown(self.window.0, *id) && self.window.enabled(*id);
        [ASK, REVIEW, ANSWERS].into_iter().find(shown)
    }
    /// The whole request, where the conversation stands.
    pub(super) fn start_review(&mut self) {
        let Some((_, asked)) = &self.chat.ask else {
            return;
        };
        let text = whole(&self.chat.who().0, asked);
        if let Err(reason) = self.names.label(HISTORY, "The whole request") {
            self.window.note(reason);
            return;
        }
        self.close_picker();
        self.chat.reading = true;
        cards::show_whole(true);
        self.window.text(TRANSCRIPT, "The whole request");
        self.compose();
        self.window.review_text(&text);
        self.window.send(HISTORY, 0xb1, 0, 0);
        self.window.send(HISTORY, 0xb7, 0, 0);
        layout(self.window.0);
        self.window.focus(CANCEL);
    }
    /// The pause before an answer starts again: the window came forward, or a request came.
    pub(in crate::win32) fn reset_review(&mut self) {
        if let Some(quiet) = &mut self.chat.quiet {
            *quiet = Quiet::new(Instant::now());
            unsafe { SetTimer(self.window.0, REVIEW_TIMER, 100, 0) };
        }
        self.arm_answers();
    }
    pub(in crate::win32) fn record_review_key(&mut self) {
        if let Some(quiet) = self.chat.quiet.as_mut() {
            quiet.key(Instant::now());
        }
    }
    /// A key while the whole request shows: Esc goes back to the conversation, unanswered.
    pub(in crate::win32) fn review_key(&mut self, key: usize) -> bool {
        if key == 0x1b {
            self.finish_review();
        }
        key == 0x1b
    }
    fn can_answer(&self) -> bool {
        self.chat.ready
            && self.chat.ask.is_some()
            && self
                .chat
                .quiet
                .as_ref()
                .is_some_and(|q| q.ready(Instant::now()))
            && self.in_front()
    }
    /// The choices take a press once one may count.
    pub(in crate::win32) fn arm_answers(&self) {
        let armed = self.can_answer();
        let waiting = |quiet: &Quiet| !quiet.ready(Instant::now());
        if !self.chat.quiet.as_ref().is_some_and(waiting) {
            unsafe {
                KillTimer(self.window.0, REVIEW_TIMER);
            }
        }
        for id in ASK..=LAST_ASK {
            self.window.enable(id, armed);
        }
    }
    pub(super) fn finish_review(&mut self) {
        if !std::mem::take(&mut self.chat.reading) {
            return;
        }
        cards::show_whole(false);
        self.compose();
        let talk = format!("Conversation with {}", self.chat.who().0);
        let _ = self.names.label(HISTORY, &talk);
        self.window.text(TRANSCRIPT, "Request");
        layout(self.window.0);
        self.show_talk(None, true);
        self.sync_controls();
        self.compose();
        self.window.focus(DRAFT);
    }
    pub(super) fn answer(&mut self, place: i32) -> Outcome {
        if !self.can_answer() || place >= cards::offers() {
            return Ok(());
        }
        // Words he wrote go with a refusal, unless a low window has the card in their place.
        let seen = self.chat.reading || town::shown(self.window.0, DRAFT);
        let said = (seen && cards::refuses(place))
            .then(|| self.window.value(DRAFT))
            .and_then(|words| prompt(&words));
        let Some((sequence, _)) = self.chat.ask.take() else {
            return Ok(());
        };
        if said.is_some() {
            self.window.text(DRAFT, "");
            self.save_draft();
        }
        self.chat.quiet = None;
        // The card closes with nothing in it, and the reader says what came of the answer.
        cards::show_request(self.chat.who(), None);
        self.finish_review();
        self.arm_answers();
        self.say_reply();
        self.compose();
        self.window.focus(DRAFT);
        self.reader.send(answer_line(
            self.chat.turn,
            sequence,
            place,
            said.as_deref(),
        ))
    }
}

/// A key as the accessible name of its control gives it: the chord that works wherever the
/// keyboard is.
fn chord(key: char) -> String {
    format!("Alt+{}", key.to_ascii_uppercase())
}
/// What a letter does to a request: an answer's own letter takes it, and the letter of the box
/// shows the whole request, unless that is what shows.
fn request_act(key: usize, reading: bool) -> Option<i32> {
    if let Some(place) = cards::offer_of(key) {
        return Some(ASK + place);
    }
    let whole = cards::SHOW_KEY.to_ascii_uppercase() as usize;
    (key == whole && !reading && cards::offers() > 0).then_some(REVIEW)
}
/// The stop after or before `focus` among the card's parts, staying at the ends; none when the
/// keyboard is not on one of them.
fn next_stop(stops: &[i32], focus: i32, forward: bool) -> Option<i32> {
    let at = stops.iter().position(|&id| id == focus)?;
    let next = if forward {
        (at + 1).min(stops.len() - 1)
    } else {
        at.saturating_sub(1)
    };
    Some(stops[next])
}

/// The line that answers a request; what he wrote to go with a no comes last.
fn answer_line(turn: u64, sequence: u64, place: i32, said: Option<&str>) -> String {
    format!(
        "talk-answer {turn} {sequence} {place} {}",
        said.unwrap_or("-")
    )
}

/// What a request asks, in one line: "Pip asks to read a.md".
fn question(who: &str, asked: &Asked) -> String {
    format!("{who} {} {}", asked.verb, asked.subject)
}
/// The whole request to read: the sheet's first line names the subject the sheet then shows in
/// full, so it stands there without it.
fn whole(who: &str, asked: &Asked) -> String {
    let rest = asked.sheet.split_once('\n').map_or("", |(_, rest)| rest);
    format!("{who} {}\r\n{rest}", asked.verb)
}
/// Whether a request is said aloud: it is another than the one that stood, though the job and
/// its state are the same.
fn is_new(before: Option<u64>, sequence: u64) -> bool {
    before != Some(sequence)
}

/// The request an ask line leaves open on the card: none once the reader sends it answered.
fn request_after(sequence: u64, asked: Option<Asked>) -> Option<(u64, Asked)> {
    asked.map(|asked| (sequence, asked))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::conversation::Event;
    use crate::model::{Reply, read_reply};

    fn event(line: &str) -> (u64, Option<Asked>) {
        match read_reply(&mut line.as_bytes(), 9) {
            Some(Reply::Talk(Event::Ask(1, sequence, asked))) => (sequence, asked),
            _ => panic!("not an ask: {line}"),
        }
    }
    const ASKED: &str = "ask\t1\t1\tasks to read a.md\tasks to read\ta.md\t0\t3\ty\tYes\t\ta\tYes, and don't ask again\tIn this session\tn\tNo\t\n";

    #[test]
    fn the_card_closes_on_the_answered_event() {
        // The ask opens the card; the reader's answered event, its sheet empty, closes it.
        let (sequence, asked) = event(ASKED);
        let open = request_after(sequence, asked);
        assert!(open.is_some_and(|(at, asked)| {
            at == 1 && asked.offers.len() == 3 && asked.subject == "a.md"
        }));
        let (sequence, asked) = event("ask\t1\t2\t\n");
        assert_eq!(request_after(sequence, asked), None);
        // With no request the room lays out no card, and no choices.
        let laid = |ask: i32| {
            room::laid_out(
                1280,
                750,
                room::State {
                    ask,
                    card_shown: if ask > 0 { 1000 } else { 0 },
                    ..Default::default()
                },
            )
        };
        for id in [REVIEW, ASK, ASK + 1, ASK + 2] {
            assert!(laid(3).contains(&id) && !laid(0).contains(&id));
        }
        // As many as came, and none of ours.
        assert!(!laid(3).contains(&(ASK + 3)) && !laid(2).contains(&(ASK + 2)));
    }

    #[test]
    fn a_new_request_in_the_same_work_names_the_new_subject() {
        let (first, asked) = event(ASKED);
        assert_eq!(question("Pip", &asked.unwrap()), "Pip asks to read a.md");
        assert!(is_new(None, first));
        // The same card drawn again says nothing; the next request names its own subject.
        assert!(!is_new(Some(first), first));
        let (next, asked) = event(
            &ASKED
                .replace("ask\t1\t1", "ask\t1\t2")
                .replace("a.md", "b.md"),
        );
        assert!(is_new(Some(first), next));
        assert_eq!(question("Pip", &asked.unwrap()), "Pip asks to read b.md");
    }

    #[test]
    fn the_whole_request_says_the_command_once() {
        let line = "ask\t1\t1\tasks to run ls -la\u{1f}Asked just now\u{1f}\u{1f}Command\u{1f}│ ls -la\tasks to run\tls -la\t0\t1\ty\tYes\t\tIt wants the sizes\n";
        let asked = event(line).1.unwrap();
        assert_eq!(asked.reason, "It wants the sizes");
        let page = whole("Pip", &asked);
        assert_eq!(
            page,
            "Pip asks to run\r\nAsked just now\r\n\r\nCommand\r\n│ ls -la"
        );
        assert_eq!(page.matches("ls -la").count(), 1);
    }

    #[test]
    fn only_the_offered_keys_answer_and_each_takes_the_choice_beside_it() {
        cards::show_request(Default::default(), event(ASKED).1);
        assert_eq!(cards::offer_of(b'Y'.into()), Some(0));
        assert_eq!(cards::offer_of(b'A'.into()), Some(1));
        assert_eq!(cards::offer_of(b'N'.into()), Some(2));
        for key in b"BCDEFGHIJKLMOPQRSTUVWXZ0123456789" {
            assert_eq!(cards::offer_of((*key).into()), None);
        }
        // What he wrote goes along with a no, and with nothing else.
        assert_eq!(
            [0, 1, 2, 3].map(cards::refuses),
            [false, false, true, false]
        );
        assert_eq!(
            answer_line(4, 9, 2, prompt("Not yet").as_deref()),
            "talk-answer 4 9 2 4e6f7420796574"
        );
        assert_eq!(answer_line(4, 9, 0, None), "talk-answer 4 9 0 -");
        cards::show_request(Default::default(), None);
        assert_eq!(cards::offer_of(b'Y'.into()), None);
    }

    #[test]
    fn a_letter_takes_its_answer_and_s_shows_the_whole_request() {
        cards::show_request(Default::default(), event(ASKED).1);
        assert_eq!(request_act(b'Y'.into(), false), Some(ASK));
        assert_eq!(request_act(b'A'.into(), false), Some(ASK + 1));
        assert_eq!(request_act(b'N'.into(), false), Some(ASK + 2));
        assert_eq!(request_act(b'S'.into(), false), Some(REVIEW));
        // While the whole request shows, its answers still have their letters and S has no more
        // to show.
        assert_eq!(request_act(b'N'.into(), true), Some(ASK + 2));
        assert_eq!(request_act(b'S'.into(), true), None);
        for key in b"BCDEFGHIJKLMOPQRTUVWXZ0123456789\r " {
            assert_eq!(request_act((*key).into(), false), None);
        }
        // No answer of the program's is ever given the letter of ours.
        assert!(!"ynabcdefg".contains(cards::SHOW_KEY));
        // What each is called for a screen reader: the chord that works everywhere.
        assert_eq!([chord('y'), chord('s')], ["Alt+Y", "Alt+S"]);
        // The refusal his words go with, and Enter in the message box says.
        assert_eq!(cards::refusal(), Some(2));
        cards::show_request(Default::default(), None);
        assert_eq!(request_act(b'S'.into(), false), None);
        assert_eq!(request_act(b'Y'.into(), false), None);
        assert_eq!(cards::refusal(), None);
    }

    #[test]
    fn arrows_move_the_ring_from_the_box_through_the_answers_and_stay_at_the_ends() {
        let stops = [REVIEW, ASK, ASK + 1, ASK + 2];
        assert_eq!(next_stop(&stops, REVIEW, true), Some(ASK));
        assert_eq!(next_stop(&stops, ASK, true), Some(ASK + 1));
        assert_eq!(next_stop(&stops, ASK + 1, true), Some(ASK + 2));
        assert_eq!(next_stop(&stops, ASK + 2, true), Some(ASK + 2));
        assert_eq!(next_stop(&stops, ASK + 2, false), Some(ASK + 1));
        assert_eq!(next_stop(&stops, ASK, false), Some(REVIEW));
        assert_eq!(next_stop(&stops, REVIEW, false), Some(REVIEW));
        // From anywhere else an arrow is not the card's.
        for away in [DRAFT, HISTORY, SEND, 0] {
            assert_eq!(next_stop(&stops, away, true), None);
        }
        assert_eq!(next_stop(&[], ASK, true), None);
    }
}
