use std::collections::HashSet;
use std::fmt::Write;
use std::str::Split;
use std::time::{Duration, Instant};

pub const MAX_DRAFT: usize = 8000;

pub struct Creature {
    pub key: String,
    pub label: String,
}

#[derive(PartialEq)]
pub struct Step {
    pub failed: bool,
    pub text: String,
}

#[derive(Debug, PartialEq, Clone, Copy)]
pub enum Role {
    User,
    Assistant,
    Status,
    Failure,
    Notice,
}

#[derive(Debug, PartialEq)]
pub struct ChatLine {
    pub role: Role,
    pub text: String,
}

#[derive(Debug, Default, PartialEq)]
pub struct Transcript {
    pub name: String,
    pub lines: Vec<ChatLine>,
}

impl Transcript {
    fn parse(fields: &mut Fields<'_>) -> Option<Self> {
        let name = fields.next()?;
        let count: usize = fields.next()?.parse().ok()?;
        if name.trim().is_empty()
            || name.encode_utf16().count() > 120
            || name.chars().any(char::is_control)
            || !(1..=512).contains(&count)
        {
            return None;
        }
        let mut remaining = 40000usize;
        let mut lines = Vec::with_capacity(count);
        for _ in 0..count {
            let role = match fields.next()? {
                "user" => Role::User,
                "assistant" => Role::Assistant,
                "status" => Role::Status,
                "failure" => Role::Failure,
                "notice" => Role::Notice,
                _ => return None,
            };
            let value = fields.next()?;
            if value.chars().any(|c| c.is_control() && c != '\u{1f}') {
                return None;
            }
            remaining = remaining.checked_sub(value.encode_utf16().count())?;
            lines.push(ChatLine {
                role,
                text: value.replace('\u{1f}', "\r\n"),
            });
        }
        Some(Self {
            name: name.into(),
            lines,
        })
    }

    pub fn ending(&self) -> Option<&str> {
        let line = self.lines.last()?;
        matches!(line.role, Role::Status | Role::Failure).then_some(line.text.as_str())
    }
}

pub enum Event {
    Steps(u64, u64, Vec<Step>),
    Roster(u64, Vec<Creature>),
    Chat(u64, u64, bool, Transcript),
    Replied(u64, u64),
    Sent(u64, u64, u64, bool, String),
    Notice(u64, u64, String),
    Ask(u64, u64, u64, String),
}

type Fields<'a> = Split<'a, char>;

impl Event {
    pub fn parse(kind: &str, fields: &mut Fields<'_>) -> Option<Self> {
        let epoch = positive(fields)?;
        if kind == "roster" {
            let count: usize = fields.next()?.parse().ok()?;
            if count > 100 {
                return None;
            }
            let mut seen = HashSet::new();
            let mut creatures = Vec::new();
            for _ in 0..count {
                let key = fields.next()?;
                let label = fields.next()?;
                if key.len() != 64
                    || !key.bytes().all(|c| c.is_ascii_hexdigit())
                    || !seen.insert(key)
                    || label.trim().is_empty()
                    || label.chars().count() > 256
                    || label.chars().any(char::is_control)
                {
                    return None;
                }
                creatures.push(Creature {
                    key: key.into(),
                    label: label.into(),
                });
            }
            return Some(Self::Roster(epoch, creatures));
        }
        if kind == "notice" {
            return Some(Self::Notice(
                epoch,
                fields.next()?.parse().ok()?,
                text(fields, 2048)?,
            ));
        }
        let turn = positive(fields)?;
        Some(match kind {
            "steps" => {
                let count: usize = fields.next()?.parse().ok()?;
                if count > 12 {
                    return None;
                }
                let mut steps = Vec::with_capacity(count);
                for _ in 0..count {
                    let failed = flag(fields)?;
                    let text = text(fields, 256)?;
                    if text.chars().any(char::is_control) {
                        return None;
                    }
                    steps.push(Step { failed, text });
                }
                Self::Steps(epoch, turn, steps)
            }
            "replied" => Self::Replied(epoch, turn),
            "chat" => Self::Chat(epoch, turn, flag(fields)?, Transcript::parse(fields)?),
            "sent" => Self::Sent(
                epoch,
                turn,
                positive(fields)?,
                flag(fields)?,
                text(fields, 2048)?,
            ),
            "ask" => Self::Ask(epoch, turn, positive(fields)?, text(fields, 12000)?),
            _ => return None,
        })
    }
}

fn positive(fields: &mut Fields<'_>) -> Option<u64> {
    fields.next()?.parse().ok().filter(|n| *n > 0)
}

fn flag(fields: &mut Fields<'_>) -> Option<bool> {
    match fields.next()? {
        "0" => Some(false),
        "1" => Some(true),
        _ => None,
    }
}

fn text(fields: &mut Fields<'_>, limit: usize) -> Option<String> {
    let value = fields.next()?;
    (value.encode_utf16().count() <= limit).then(|| value.replace('\u{1f}', "\r\n"))
}

pub fn ending(line: &str) -> Option<(bool, &str)> {
    match line.as_bytes().first()? {
        0x1d => Some((false, &line[1..])),
        0x1e => Some((true, &line[1..])),
        _ => None,
    }
}

pub fn prompt(draft: &str) -> Option<String> {
    if draft.trim().is_empty() || draft.contains('\0') || draft.encode_utf16().count() > MAX_DRAFT {
        return None;
    }
    let mut hex = String::with_capacity(draft.len() * 2);
    for byte in draft.replace("\r\n", "\n").bytes() {
        write!(&mut hex, "{byte:02x}").ok()?;
    }
    Some(hex)
}

pub struct Quiet {
    until: Instant,
    early: u32,
}

impl Quiet {
    pub fn new(now: Instant) -> Self {
        Self {
            until: now + Duration::from_millis(600),
            early: 0,
        }
    }
    pub fn ready(&self, now: Instant) -> bool {
        now >= self.until
    }
    pub fn key(&mut self, now: Instant) {
        if !self.ready(now) {
            self.early += 1;
            self.until = now + Duration::from_millis(if self.early >= 3 { 2000 } else { 600 });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{Reply, read_reply};
    #[test]
    fn multiline_input_is_one_bounded_command() {
        assert_eq!(prompt("a\r\n🌿").as_deref(), Some("610af09f8cbf"));
        assert!(prompt("\t  ").is_none());
        assert!(prompt(&"🌿".repeat(4001)).is_none());
    }
    #[test]
    fn review_needs_quiet_after_a_burst() {
        let start = Instant::now();
        let at = |ms| start + Duration::from_millis(ms);
        let mut quiet = Quiet::new(start);
        assert!(!quiet.ready(at(599)));
        assert!(quiet.ready(at(600)));
        for ms in [100, 200, 300] {
            quiet.key(at(ms));
        }
        assert!(!quiet.ready(at(2299)));
        assert!(quiet.ready(at(2300)));
    }
    #[test]
    fn rejects_malformed_or_ambiguous_conversation_frames() {
        let row = format!("{}\tPip", "c".repeat(64));
        for bad in [
            "sent\t2\t3\t1\t2\tinvalid\n".to_string(),
            "ask\t2\t3\t0\tbad\n".into(),
            "chat\t1\t0\t1\tbad\n".into(),
            "chat\t1\t1\t1\tPip\t1\tYou\tbad\n".into(),
            "chat\t1\t1\t1\tPip\t2\tuser\tmissing\n".into(),
            "chat\t1\t1\t1\tPip\t1\tuser\tx\tassistant\tforged\n".into(),
            "chat\t1\t1\t1\tPip\t1\tassistant\t\u{1e}bad\n".into(),
            "chat\t1\t1\t1\tPip\t513\n".into(),
            format!(
                "chat\t1\t1\t1\tPip\t2\tassistant\t{}\tuser\tx\n",
                "🌿".repeat(20000)
            ),
            format!("roster\t1\t2\t{row}\t{row}\n"),
            "ask\t1\t1\t3\tbad\textra\n".into(),
        ] {
            assert!(matches!(
                read_reply(&mut bad.as_bytes(), 9),
                Some(Reply::Malformed(_))
            ));
        }
        let Some(Reply::Talk(Event::Chat(1, 2, true, body))) = read_reply(
            &mut "chat\t1\t2\t1\tPip\t1\tassistant\tone\u{1f}two\n".as_bytes(),
            9,
        ) else {
            panic!()
        };
        assert_eq!(body.name, "Pip");
        assert_eq!(body.lines.len(), 1);
        assert_eq!(body.lines[0].role, Role::Assistant);
        assert_eq!(body.lines[0].text, "one\r\ntwo");
    }
}
