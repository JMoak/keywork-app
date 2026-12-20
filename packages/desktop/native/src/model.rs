use std::collections::{HashMap, HashSet};
use std::io::{self, BufRead};

pub const MAX_REPLY: u64 = 8 * 1024 * 1024;
pub const MAX_ROWS: usize = 500;

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Entry {
    pub key: String,
    pub author: String,
    pub name: String,
    pub state: String,
    pub title: String,
    pub question: String,
    pub stale: bool,
    pub detail: String,
}
impl Entry {
    pub fn request_line(&self) -> Option<&str> {
        (!self.question.is_empty()).then_some(&self.question)
    }
    pub fn state_text(&self) -> &str {
        if self.state == "needs-you" {
            "needs you"
        } else {
            &self.state
        }
    }
}

#[derive(Clone)]
pub struct Resident {
    pub key: String,
    pub name: String,
    pub state: String,
    pub title: String,
    pub row: Option<usize>,
    pub skin: usize,
    pub coat: usize,
}
impl Resident {
    pub fn portrait(&self) -> usize {
        self.skin * 8 + self.coat
    }
}

pub enum Reply {
    Blocks(u64, u64, Option<crate::blocks::Frame>),
    Town(u64, Vec<Resident>),
    Talk(crate::conversation::Event),
    Feed(u64, Vec<Entry>),
    Requests(u64, Vec<Entry>),
    Dates(u64, Vec<u64>),
    Status(String),
    Unavailable(u64),
    Reading(u64, usize, u64, usize, String),
    Hint(u64, String),
    Back(u64, usize, u64),
    Malformed(String),
    Lost,
}

pub fn read_reply(input: &mut impl BufRead, skins: usize) -> Option<Reply> {
    let mut bytes = Vec::new();
    if io::Read::take(&mut *input, MAX_REPLY)
        .read_until(b'\n', &mut bytes)
        .ok()?
        == 0
    {
        return None;
    }
    let complete = bytes.last() == Some(&b'\n');
    if complete {
        bytes.pop();
    } else if bytes.len() as u64 == MAX_REPLY {
        input.skip_until(b'\n').ok()?;
    }
    if complete
        && let Ok(text) = std::str::from_utf8(&bytes)
        && let Some(reply) = parse_reply(text, skins)
    {
        return Some(reply);
    }
    let kind = bytes.split(|&b| b == b'\t').next().unwrap_or_default();
    Some(Reply::Malformed(
        String::from_utf8_lossy(&kind[..kind.len().min(16)]).into_owned(),
    ))
}

fn parse_reply(text: &str, skins: usize) -> Option<Reply> {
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
                let coat: usize = fields.next()?.parse().ok()?;
                if skin >= skins || coat >= 8 {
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
                    coat,
                });
            }
            Reply::Town(revision, residents)
        }
        "feed" | "requests" => {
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
                    name: fields.next()?.to_owned(),
                    state: match fields.next()? {
                        state @ ("working" | "needs-you" | "delivered" | "replied" | "stopped"
                        | "earned") => state.into(),
                        _ => return None,
                    },
                    title: fields.next()?.to_owned(),
                    question: fields.next()?.to_owned(),
                    stale: match fields.next()? {
                        "1" => true,
                        "0" => false,
                        _ => return None,
                    },
                    detail: lines(fields.next()?),
                    author: {
                        let key = fields.next()?;
                        if !key.is_empty()
                            && (key.len() != 64 || !key.bytes().all(|b| b.is_ascii_hexdigit()))
                        {
                            return None;
                        }
                        key.to_owned()
                    },
                });
            }
            if kind == "requests" {
                if rows.iter().any(|entry| entry.state != "needs-you") {
                    return None;
                }
                Reply::Requests(revision, rows)
            } else {
                Reply::Feed(revision, rows)
            }
        }
        "dates" => {
            let revision = fields.next()?.parse().ok()?;
            let count: usize = fields.next()?.parse().ok()?;
            if count > MAX_ROWS {
                return None;
            }
            let times = (0..count)
                .map(|_| fields.next()?.parse().ok())
                .collect::<Option<_>>()?;
            Reply::Dates(revision, times)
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

#[derive(PartialEq)]
pub struct Author {
    key: String,
    name: String,
    portrait: usize,
}

#[derive(Default)]
pub struct Feed {
    pub revision: u64,
    pub entries: Vec<Entry>,
    pub held_requests: Option<Vec<Entry>>,
    pub authors: HashMap<String, Author>,
    pub dates: Vec<u64>,
    pub shown: Vec<usize>,
    pub selected: Option<usize>,
    pub query: String,
}

impl Feed {
    pub fn bind_authors(&mut self, people: &[Resident]) -> bool {
        let authors = people
            .iter()
            .filter_map(|person| {
                let entry = self.entries.get(person.row?)?;
                if entry.author.is_empty() {
                    return None;
                }
                Some((
                    entry.author.clone(),
                    Author {
                        key: person.key.clone(),
                        name: person.name.clone(),
                        portrait: person.portrait(),
                    },
                ))
            })
            .collect();
        if self.authors == authors {
            return false;
        }
        self.authors = authors;
        self.filter(self.query.clone());
        true
    }
    pub fn name<'a>(&'a self, entry: &'a Entry) -> &'a str {
        self.authors
            .get(&entry.author)
            .map_or(&entry.name, |author| &author.name)
    }
    pub fn conversation(&self, entry: &Entry) -> Option<&str> {
        self.authors
            .get(&entry.author)
            .map(|author| author.key.as_str())
    }
    pub fn portrait(&self, entry: &Entry) -> Option<usize> {
        self.authors
            .get(&entry.author)
            .map(|author| author.portrait)
    }
    pub fn label(&self, entry: &Entry) -> String {
        format!(
            "{}   ·   {}   ·   {}",
            self.name(entry),
            entry.state_text(),
            entry.title
        )
    }
    pub fn detail(&self, entry: &Entry) -> String {
        let stale = if entry.stale {
            "   ·   No recent update"
        } else {
            ""
        };
        let mut text = format!(
            "{}\r\n\r\n{}   ·   {}{stale}\r\n\r\n{}",
            entry.title,
            self.name(entry),
            entry.state_text(),
            entry.question
        );
        if !entry.detail.is_empty() {
            text.push_str("\r\n");
            text.push_str(&entry.detail);
        }
        text
    }
    pub fn replace(&mut self, revision: u64, entries: Vec<Entry>) -> bool {
        if revision <= self.revision {
            return false;
        }
        let key = self.selected.map(|i| self.entries[i].key.clone());
        self.dates.clear();
        self.entries = entries;
        self.held_requests = None;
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
                    || self.name(entry).to_lowercase().contains(&needle)
                    || entry.name.to_lowercase().contains(&needle)
                    || entry.state_text().contains(&needle)
                    || entry.title.to_lowercase().contains(&needle)
                    || entry.question.to_lowercase().contains(&needle)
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
            author: String::new(),
            name: id.into(),
            detail: "Garden".into(),
            ..Entry::default()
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
    fn names_can_match_without_sharing_portraits_or_changing_feed_identity() {
        let mut feed = Feed::default();
        let mut entries = ["pip", "pip-2", "pip"].map(|slug| Entry {
            author: slug.into(),
            key: slug.into(),
            name: slug.into(),
            state: "delivered".into(),
            title: "Garden".into(),
            question: slug.into(),
            ..Entry::default()
        });
        entries[2].key = "earlier".into();
        feed.replace(1, entries.into());
        let people = [0, 1].map(|row| Resident {
            key: row.to_string(),
            name: "Robin".into(),
            state: "Delivered".into(),
            title: "Garden".into(),
            row: Some(row),
            skin: row,
            coat: 0,
        });
        assert!(feed.bind_authors(&people));
        assert!(!feed.bind_authors(&people));
        feed.filter("Robin".into());
        assert_eq!(feed.shown, [0, 1, 2]);
        assert_eq!(
            feed.label(&feed.entries[2]),
            "Robin   ·   delivered   ·   Garden"
        );
        assert_eq!(
            feed.detail(&feed.entries[1]),
            "Garden\r\n\r\nRobin   ·   delivered\r\n\r\npip-2"
        );
        assert_eq!(feed.entries[1].author, "pip-2");
        assert_eq!(feed.conversation(&feed.entries[1]), Some("1"));
        assert_eq!(feed.conversation(&feed.entries[2]), Some("0"));
        assert_eq!(feed.portrait(&feed.entries[1]), Some(8));
        assert_eq!(feed.portrait(&feed.entries[2]), Some(0));
    }
    #[test]
    fn town_frames_bind_a_skin_and_optional_result_to_one_conversation() {
        let key = "a".repeat(64);
        let frame = format!("town\t7\t1\t{key}\tPip\tAt home\t\t-1\t7\t7\n");
        let Some(Reply::Town(7, people)) = read_reply(&mut frame.as_bytes(), 9) else {
            panic!()
        };
        assert_eq!(people[0].skin, 7);
        assert_eq!(people[0].row, None);
        let tenth = frame.replace("\t7\t7\n", "\t9\t7\n");
        assert!(matches!(
            read_reply(&mut tenth.as_bytes(), 10),
            Some(Reply::Town(7, _))
        ));
        for invalid in [
            frame.replace("-1", "500"),
            frame.replace("-1", "-2"),
            frame.replace("\t7\t7\n", "\t9\t7\n"),
            frame.replace(&key, "not-a-key"),
        ] {
            assert!(matches!(
                read_reply(&mut invalid.as_bytes(), 9),
                Some(Reply::Malformed(_))
            ));
        }
    }
    #[test]
    fn only_eof_ends_the_stream_after_bad_or_oversize_replies() {
        let mut data = b"feed\tbogus\nstatus\t\xff\n".to_vec();
        data.resize(data.len() + MAX_REPLY as usize, b'x');
        data.extend(b"status\tforged\nstatus\tok\n");
        let mut stream = data.as_slice();
        for _ in 0..3 {
            assert!(matches!(
                read_reply(&mut stream, 9),
                Some(Reply::Malformed(_))
            ));
        }
        assert!(matches!(read_reply(&mut stream, 9), Some(Reply::Status(text)) if text == "ok"));
        assert!(read_reply(&mut stream, 9).is_none());
    }

    #[test]
    fn bounded_atomic_frames() {
        let author = "b".repeat(64);
        let frame = format!(
            "feed\t3\t2\ta\tPip   ·   Dot\tneeds-you\tone   ·   two\tasks to read a.md\t0\tdetail\t{author}\tb\tActivity\tworking\tgarden\t\t1\tdetail\t\n"
        );
        let Some(Reply::Feed(3, entries)) = read_reply(&mut frame.as_bytes(), 9) else {
            panic!()
        };
        assert_eq!(entries[0].author, author);
        assert_eq!(entries[0].name, "Pip   ·   Dot");
        assert_eq!(entries[0].title, "one   ·   two");
        assert_eq!(entries[0].request_line(), Some("asks to read a.md"));
        assert!(entries[1].author.is_empty());
        for invalid in [
            "feed\t1\t2\ta\tA\tbody\t\n",
            "feed\t1\t1\ta\tA\tdelivered\tbody\t\t0\tbody\tbad-owner\n",
            "feed\t1\t2\ta\tA\tworking\tb\t\t0\tb\t\ta\tB\tworking\tc\t\t0\tc\t\n",
            "feed\t2\t501\n",
            "status\tok\textra\n",
            "reading\t2\t1\t1\t2\tbad\0body\n",
            "status\tpartial",
        ] {
            assert!(matches!(
                read_reply(&mut invalid.as_bytes(), 9),
                Some(Reply::Malformed(_))
            ));
        }
        let Some(Reply::Reading(1, 3, 5, 2, s)) =
            read_reply(&mut "reading\t1\t3\t5\t2\té\u{1f}🌱\n".as_bytes(), 9)
        else {
            panic!()
        };
        assert_eq!(s, "é\r\n🌱");
    }
}
