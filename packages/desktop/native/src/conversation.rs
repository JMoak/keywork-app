use std::collections::HashSet;
use std::fmt::Write;
use std::str::Split;
use std::time::{Duration, Instant};

pub const MAX_DRAFT: usize = 8000;

pub struct Creature {
    pub key: String,
    pub label: String,
}

pub enum Event {
    Roster(u64, Vec<Creature>),
    Chat(u64, u64, bool, String),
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
            "chat" => Self::Chat(epoch, turn, flag(fields)?, text(fields, 40000)?),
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
            format!("roster\t1\t2\t{row}\t{row}\n"),
            "ask\t1\t1\t3\tbad\textra\n".into(),
        ] {
            assert!(read_reply(&mut bad.as_bytes()).is_none());
        }
        let Some(Reply::Talk(Event::Chat(1, 2, true, body))) =
            read_reply(&mut "chat\t1\t2\t1\tone\u{1f}two\n".as_bytes())
        else {
            panic!()
        };
        assert_eq!(body, "one\r\ntwo");
    }
}
