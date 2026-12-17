use std::collections::HashSet;
use std::io::{self, BufRead};

pub const MAX_REPLY: u64 = 8 * 1024 * 1024;
pub const MAX_ROWS: usize = 500;

#[derive(Clone, Debug, PartialEq)]
pub struct Entry {
    pub key: String,
    pub label: String,
    pub detail: String,
}
#[derive(Clone)]
pub struct Resident {
    pub key: String,
    pub name: String,
    pub state: String,
    pub title: String,
    pub row: Option<usize>,
    pub skin: usize,
}

pub enum Reply {
    Blocks(u64, u64, Option<crate::blocks::Frame>),
    Town(u64, Vec<Resident>),
    Talk(crate::conversation::Event),
    Feed(u64, Vec<Entry>),
    Status(String),
    Unavailable(u64),
    Reading(u64, usize, u64, usize, String),
    Hint(u64, String),
    Back(u64, usize, u64),
    Lost,
}

pub fn read_reply(input: &mut impl BufRead) -> Option<Reply> {
    let mut bytes = Vec::new();
    if io::Read::take(input, MAX_REPLY)
        .read_until(b'\n', &mut bytes)
        .ok()?
        == 0
        || bytes.pop()? != b'\n'
    {
        return None;
    }
    let text = String::from_utf8(bytes).ok()?;
    if text.contains(['\r', '\0']) {
        return None;
    }
    let mut fields = text.split('\t');
    let kind = fields.next()?;
    let reply = match kind {
        "blocks" => Reply::Blocks(
            fields.next()?.parse().ok()?,
            fields.next()?.parse().ok()?,
            crate::blocks::Frame::read(fields.next()?),
        ),
        "town" => {
            let revision = fields.next()?.parse().ok()?;
            let count: usize = fields.next()?.parse().ok()?;
            if count > 100 || revision == 0 {
                return None;
            }
            let mut residents = Vec::with_capacity(count);
            let mut seen = HashSet::new();
            for _ in 0..count {
                let key = fields.next()?;
                let name = fields.next()?;
                let state = fields.next()?;
                let title = fields.next()?;
                let row: i32 = fields.next()?.parse().ok()?;
                let skin: usize = fields.next()?.parse().ok()?;
                if skin >= 9 {
                    return None;
                }
                if key.len() != 64
                    || !key.bytes().all(|b| b.is_ascii_hexdigit())
                    || !seen.insert(key)
                    || name.trim().is_empty()
                    || name.len() > 520
                    || state.len() > 140
                    || title.len() > 980
                    || !(-1..MAX_ROWS as i32).contains(&row)
                {
                    return None;
                }
                residents.push(Resident {
                    key: key.into(),
                    name: name.into(),
                    state: state.into(),
                    title: title.into(),
                    row: usize::try_from(row).ok(),
                    skin,
                });
            }
            Reply::Town(revision, residents)
        }
        "feed" => {
            let revision = fields.next()?.parse().ok()?;
            let count: usize = fields.next()?.parse().ok()?;
            if count > MAX_ROWS || revision == 0 {
                return None;
            }
            let mut seen = HashSet::with_capacity(count);
            let mut rows = Vec::with_capacity(count);
            for _ in 0..count {
                let key = fields.next()?;
                if key.is_empty() || key.len() > 64 || !seen.insert(key) {
                    return None;
                }
                rows.push(Entry {
                    key: key.to_owned(),
                    label: fields.next()?.to_owned(),
                    detail: lines(fields.next()?),
                });
            }
            Reply::Feed(revision, rows)
        }
        "status" => Reply::Status(fields.next()?.to_owned()),
        "unavailable" => Reply::Unavailable(fields.next()?.parse().ok()?),
        "hint" => Reply::Hint(fields.next()?.parse().ok()?, fields.next()?.to_owned()),
        "reading" => Reply::Reading(
            fields.next()?.parse().ok()?,
            fields.next()?.parse().ok()?,
            fields.next()?.parse().ok()?,
            fields.next()?.parse().ok()?,
            lines(fields.next()?),
        ),
        "back" => Reply::Back(
            fields.next()?.parse().ok()?,
            fields.next()?.parse().ok()?,
            fields.next()?.parse().ok()?,
        ),
        _ => Reply::Talk(crate::conversation::Event::parse(kind, &mut fields)?),
    };
    fields.next().is_none().then_some(reply)
}

fn lines(text: &str) -> String {
    text.replace('\u{1f}', "\r\n")
}

#[derive(Default)]
pub struct Feed {
    pub revision: u64,
    pub entries: Vec<Entry>,
    pub shown: Vec<usize>,
    pub selected: Option<usize>,
    pub query: String,
}

impl Feed {
    pub fn replace(&mut self, revision: u64, entries: Vec<Entry>) -> bool {
        if revision <= self.revision {
            return false;
        }
        let key = self.selected.map(|i| self.entries[i].key.clone());
        self.entries = entries;
        self.revision = revision;
        self.selected = self
            .entries
            .iter()
            .position(|row| Some(&row.key) == key.as_ref());
        self.filter(self.query.clone());
        true
    }
    pub fn filter(&mut self, query: String) {
        let needle = query.trim().to_lowercase();
        self.query = query;
        self.shown = self
            .entries
            .iter()
            .enumerate()
            .filter_map(|(i, entry)| {
                (needle.is_empty()
                    || entry.label.to_lowercase().contains(&needle)
                    || entry.detail.to_lowercase().contains(&needle))
                .then_some(i)
            })
            .collect();
        if self.position().is_none() {
            self.selected = self.shown.first().copied();
        }
    }
    pub fn position(&self) -> Option<usize> {
        let selected = self.selected?;
        self.shown.iter().position(|&i| i == selected)
    }
    pub fn select(&mut self, position: usize) {
        self.selected = self.shown.get(position).copied();
    }
    pub fn current(&self, revision: u64, index: usize) -> bool {
        self.revision == revision && self.selected == Some(index)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn entry(id: &str) -> Entry {
        Entry {
            key: id.into(),
            label: id.into(),
            detail: "Garden".into(),
        }
    }
    #[test]
    fn identity_survives_reordering_and_filtering_but_old_actions_do_not() {
        let mut f = Feed::default();
        assert!(f.replace(1, vec![entry("A"), entry("B")]));
        f.select(1);
        f.filter("GARDEN".into());
        assert!(f.replace(2, vec![entry("B"), entry("C"), entry("A")]));
        assert_eq!(f.position(), Some(0));
        assert!(!f.current(1, 1));
        assert!(!f.replace(2, vec![]));
        f.filter("no results".into());
        assert_eq!(f.selected, None);
        f.filter("C".into());
        assert!(f.current(2, 1));
        f.filter(String::new());
        assert_eq!(f.position(), Some(1));
        assert!(f.replace(3, vec![entry("B")]));
        assert_eq!(f.position(), Some(0));
    }
    #[test]
    fn town_frames_bind_a_skin_and_optional_result_to_one_conversation() {
        let key = "a".repeat(64);
        let frame = format!("town\t7\t1\t{key}\tPip\tAt home\t\t-1\t7\n");
        let Some(Reply::Town(7, people)) = read_reply(&mut frame.as_bytes()) else {
            panic!()
        };
        assert_eq!(people[0].skin, 7);
        assert_eq!(people[0].row, None);
        for invalid in [
            frame.replace("-1", "500"),
            frame.replace("-1", "-2"),
            frame.replace("7\n", "9\n"),
            frame.replace(&key, "not-a-key"),
        ] {
            assert!(read_reply(&mut invalid.as_bytes()).is_none());
        }
    }
    #[test]
    fn bounded_atomic_frames() {
        for invalid in [
            "feed\t1\t2\ta\tA\tbody\n",
            "feed\t1\t2\ta\tA\tb\ta\tB\tc\n",
            "feed\t2\t501\n",
            "status\tok\textra\n",
            "reading\t2\t1\t1\t2\tbad\0body\n",
            "status\tpartial",
        ] {
            assert!(read_reply(&mut invalid.as_bytes()).is_none());
        }
        let Some(Reply::Reading(1, 3, 5, 2, s)) =
            read_reply(&mut "reading\t1\t3\t5\t2\té\u{1f}🌱\n".as_bytes())
        else {
            panic!()
        };
        assert_eq!(s, "é\r\n🌱");
    }
}
