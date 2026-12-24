//! The reader's lines as the window takes them: tab separated and strict. A line that is not
//! exactly what it says it is is refused whole, so a half of one never reaches the screen.

use std::collections::HashSet;
use std::io::{self, BufRead};
use std::str::{FromStr, Split};

pub const MAX_REPLY: u64 = 8 * 1024 * 1024;
pub const MAX_ROWS: usize = 500;
/// The pickers a message may have, in the order they are known by; the reader says which show.
pub const PICKERS: [&str; 5] = ["project", "creature", "agent", "effort", "asks"];

/// A line's fields, read left to right.
pub struct Fields<'a>(Split<'a, char>);

impl<'a> Fields<'a> {
    pub fn of(line: &'a str) -> Self {
        Self(line.split('\t'))
    }
    pub fn take(&mut self) -> Option<&'a str> {
        self.0.next()
    }
    /// No field is left.
    pub fn end(&mut self) -> Option<()> {
        self.0.next().is_none().then_some(())
    }
    pub fn more(&self) -> bool {
        self.0.clone().next().is_some()
    }
    pub fn number<T: FromStr>(&mut self) -> Option<T> {
        self.take()?.parse().ok()
    }
    pub fn positive(&mut self) -> Option<u64> {
        self.number().filter(|n| *n > 0)
    }
    /// How many of something follow, at most `limit`.
    pub fn count(&mut self, limit: usize) -> Option<usize> {
        self.number().filter(|n| *n <= limit)
    }
    pub fn flag(&mut self) -> Option<bool> {
        match self.take()? {
            "0" => Some(false),
            "1" => Some(true),
            _ => None,
        }
    }
    /// An opaque name: 64 hexadecimal digits.
    pub fn key(&mut self) -> Option<String> {
        let key = self.take()?;
        (key.len() == 64 && key.bytes().all(|b| b.is_ascii_hexdigit())).then(|| key.to_owned())
    }
    /// Words for one line of the window: at most `limit` characters and no control character.
    pub fn words(&mut self, limit: usize) -> Option<String> {
        let words = self.take()?;
        (words.chars().count() <= limit && !words.chars().any(char::is_control))
            .then(|| words.to_owned())
    }
    /// Words that must say something.
    pub fn name(&mut self, limit: usize) -> Option<String> {
        self.words(limit).filter(|name| !name.trim().is_empty())
    }
    /// Text of several lines, each after the first behind a unit separator.
    pub fn text(&mut self, limit: usize) -> Option<String> {
        let text = self.take()?;
        (text.encode_utf16().count() <= limit
            && !text.chars().any(|c| c.is_control() && c != '\u{1f}'))
        .then(|| lines(text))
    }
}

pub fn lines(text: &str) -> String {
    text.replace('\u{1f}', "\r\n")
}

/// One job in the rail and on the home page, in the reader's words.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Job {
    pub key: String,
    pub project: String,
    pub title: String,
    /// The creature's key and the short name it goes by.
    pub creature: String,
    pub short: String,
    pub state: String,
    /// What stands at the row's right in the rail: its age, with its project under Needs you.
    pub meta: String,
    /// It stands under Needs you in the rail.
    pub needs: bool,
    /// The heading it stands under in the rail.
    pub group: String,
    /// Which of the home page's lists holds it, 1 to 3, or 0; and its place in that list.
    pub home: usize,
    pub place: usize,
    pub home_meta: String,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Jobs {
    pub revision: u64,
    /// Every job there is, found or not.
    pub total: usize,
    /// What stands in the rail when no row does.
    pub empty: String,
    pub rows: Vec<Job>,
}

/// One of the home page's lists: its heading, and what it says with nothing in it.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct HomeList {
    pub heading: String,
    pub empty: String,
}

/// How much of a plan he already pays for is used, and every limit on it.
#[derive(Clone, Debug, PartialEq)]
pub struct Plan {
    pub name: String,
    pub percent: i32,
    pub amber: bool,
    pub resets: String,
    /// How old the reading is, once it is old enough to matter.
    pub read: String,
    pub limits: Vec<Limit>,
}

/// One limit of a plan: what it counts, how much of it is used and when it starts again.
#[derive(Clone, Debug, PartialEq)]
pub struct Limit {
    pub label: String,
    pub percent: i32,
    pub amber: bool,
    pub resets: String,
}

/// A card of the first minute: what it asks or tells, in the reader's words.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Gate {
    pub title: String,
    pub lines: Vec<String>,
    /// A line to write in: its hint, and what stands in it already.
    pub field: Option<(String, String)>,
    /// The creatures to pick one from, by the figure and the hue the town draws them with.
    pub figures: Vec<(String, String)>,
    pub answers: Vec<GateAnswer>,
}

/// One answer: `y` for the one that goes on, `n` for the one that leaves all as it is.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct GateAnswer {
    pub key: Option<char>,
    pub label: String,
}

/// A sign under the street: a project, its jobs, and the lots it stands beneath.
#[derive(Clone, Debug, PartialEq)]
pub struct Sign {
    pub project: String,
    pub count: usize,
    pub here: bool,
    pub lots: Vec<usize>,
}

#[derive(Clone, Default, PartialEq)]
pub struct Resident {
    pub key: String,
    pub name: String,
    pub state: String,
    pub title: String,
    pub skin: usize,
    pub coat: usize,
    /// The name the window's chrome shows; the reader keeps it unique in the workspace.
    pub short: String,
}
impl Resident {
    pub fn portrait(&self) -> usize {
        self.skin * 8 + self.coat
    }
}

/// Something he should hear of while he looks elsewhere: which job, and the words that say it.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct News {
    pub job: String,
    pub creature: String,
    /// It waits for him, rather than being over.
    pub asks: bool,
    pub words: String,
    pub title: String,
    pub project: String,
}

pub enum Reply {
    /// The folder for pictures not sent yet, and a sample's pictures to attach.
    Drafts(String, Vec<String>),
    /// A picture for a request; while the town turns, the turn and eye it shows.
    Blocks(u64, u64, Option<crate::blocks::Picture>, Option<[u32; 2]>),
    /// A picture drawn ahead for the request: its place after the first, the time to show it
    /// (ms of the town's clock), the turn and eye it shows, and the picture's bytes, kept packed
    /// until it is shown.
    Ahead(u64, u64, u32, u32, [u32; 2], Option<Vec<u8>>),
    Town(u64, Vec<Resident>),
    Talk(crate::conversation::Event),
    Jobs(Jobs),
    Lists([HomeList; 3]),
    Plans(Vec<Plan>),
    Signs(u64, Vec<Sign>),
    Status(String),
    Unavailable(u64, Option<String>),
    Workspace(String),
    /// The window's own folder chooser opens, under this title.
    Folder(String),
    /// A card of the first minute stands, or none does any more. Its answer names the serial.
    Gate(u64, Option<Gate>),
    News(News),
    /// Something the town plays changed between frames: draw it now.
    Wake(u64),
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

/// A turn (thousandths of a quarter, under four quarters) and an eye (thousandths, at most one).
fn point_of(fields: &mut Fields<'_>) -> Option<[u32; 2]> {
    let point = [fields.number()?, fields.number()?];
    (point[0] < 4000 && point[1] <= 1000).then_some(point)
}

fn parse_reply(text: &str, skins: usize) -> Option<Reply> {
    if text.contains(['\r', '\0']) {
        return None;
    }
    let mut fields = Fields::of(text);
    let f = &mut fields;
    let kind = f.take()?;
    let reply = match kind {
        "blocks" => {
            let (revision, serial) = (f.number()?, f.number()?);
            let picture = crate::blocks::Picture::read(f.take()?);
            let point = if f.more() { Some(point_of(f)?) } else { None };
            Reply::Blocks(revision, serial, picture, point)
        }
        "ahead" => {
            let (revision, serial) = (f.number()?, f.number()?);
            let k: u32 = f.number().filter(|k| (1..64).contains(k))?;
            let at = f.number()?;
            let point = point_of(f)?;
            Reply::Ahead(
                revision,
                serial,
                k,
                at,
                point,
                crate::blocks::bytes_of(f.take()?),
            )
        }
        "town" => Reply::Town(f.positive()?, residents(f, skins)?),
        "jobs" => Reply::Jobs(jobs(f)?),
        "lists" => {
            let mut list = || {
                Some(HomeList {
                    heading: f.name(60)?,
                    empty: f.name(120)?,
                })
            };
            Reply::Lists([list()?, list()?, list()?])
        }
        "plans" => Reply::Plans(
            (0..f.count(8)?)
                .map(|_| {
                    Some(Plan {
                        name: f.name(40)?,
                        percent: f.number().filter(|used| (0..=100).contains(used))?,
                        amber: f.flag()?,
                        resets: f.words(160)?,
                        read: f.words(60)?,
                        limits: (0..f.count(8)?)
                            .map(|_| {
                                Some(Limit {
                                    label: f.name(80)?,
                                    percent: f.number().filter(|used| (0..=100).contains(used))?,
                                    amber: f.flag()?,
                                    resets: f.words(160)?,
                                })
                            })
                            .collect::<Option<_>>()?,
                    })
                })
                .collect::<Option<_>>()?,
        ),
        "gate" => {
            let serial = f.positive()?;
            Reply::Gate(serial, if f.more() { Some(gate(f)?) } else { None })
        }
        "signs" => Reply::Signs(f.positive()?, signs(f)?),
        "status" => Reply::Status(f.words(1200)?),
        "unavailable" => {
            let revision = f.number()?;
            let reason = if f.more() { Some(f.text(8000)?) } else { None };
            Reply::Unavailable(revision, reason)
        }
        "workspace" => Reply::Workspace(f.name(300)?),
        "folder" => Reply::Folder(f.name(300)?),
        // Where the window saves a picture he has not sent yet; empty where none can be sent.
        // A sample names after it the pictures it stands ready to attach, for its stills.
        "drafts" => {
            let folder = f.words(1000)?;
            let mut ready = Vec::new();
            while f.more() {
                ready.push(f.name(1000)?);
            }
            Reply::Drafts(folder, ready)
        }
        "news" => Reply::News(News {
            job: f.key()?,
            creature: f.key()?,
            asks: f.flag()?,
            words: f.name(60)?,
            title: f.words(160)?,
            project: f.words(60)?,
        }),
        "wake" => Reply::Wake(f.number()?),
        _ => Reply::Talk(crate::conversation::Event::parse(kind, f)?),
    };
    fields.end()?;
    Some(reply)
}

fn gate(f: &mut Fields<'_>) -> Option<Gate> {
    let title = f.name(200)?;
    let lines = f.text(8000)?;
    let held = f.flag()?;
    let (hint, value) = (f.words(120)?, f.words(64)?);
    // Words for a field that is not there would be lost without a sign.
    if !held && !(hint.is_empty() && value.is_empty()) {
        return None;
    }
    Some(Gate {
        title,
        lines: lines
            .split("\r\n")
            .filter(|line| !line.trim().is_empty())
            .map(str::to_owned)
            .collect(),
        field: held.then_some((hint, value)),
        figures: (0..f.count(6)?)
            .map(|_| Some((f.name(40)?, f.name(40)?)))
            .collect::<Option<_>>()?,
        answers: (0..f.count(4)?)
            .map(|_| {
                Some(GateAnswer {
                    key: match f.take()? {
                        "" => None,
                        "y" => Some('y'),
                        "n" => Some('n'),
                        _ => return None,
                    },
                    label: f.name(120)?,
                })
            })
            .collect::<Option<_>>()?,
    })
}

fn residents(f: &mut Fields<'_>, skins: usize) -> Option<Vec<Resident>> {
    let mut seen = HashSet::new();
    (0..f.count(100)?)
        .map(|_| {
            Some(Resident {
                key: f.key().filter(|key| seen.insert(key.clone()))?,
                name: f.name(130)?,
                state: f.words(35)?,
                title: f.words(245)?,
                skin: f.number().filter(|skin| *skin < skins)?,
                coat: f.number().filter(|coat| *coat < 8)?,
                short: f.name(130)?,
            })
        })
        .collect()
}

fn jobs(f: &mut Fields<'_>) -> Option<Jobs> {
    let revision = f.positive()?;
    let total = f.count(MAX_ROWS)?;
    let empty = f.words(120)?;
    let mut seen = HashSet::new();
    let rows = (0..f.count(total)?)
        .map(|_| {
            Some(Job {
                key: f.key().filter(|key| seen.insert(key.clone()))?,
                project: f.name(120)?,
                title: f.name(400)?,
                creature: f.key()?,
                short: f.name(130)?,
                state: match f.take()? {
                    state @ ("working" | "needs-you" | "delivered" | "replied" | "stopped"
                    | "paused" | "idle") => state.into(),
                    _ => return None,
                },
                meta: f.words(200)?,
                needs: f.flag()?,
                group: f.name(120)?,
                home: f.count(3)?,
                place: f.count(MAX_ROWS)?,
                home_meta: f.words(200)?,
            })
        })
        .collect::<Option<Vec<_>>>()?;
    // A rail with no rows says why, and one with rows says nothing over them.
    (rows.is_empty() != empty.is_empty()).then_some(Jobs {
        revision,
        total,
        empty,
        rows,
    })
}

fn signs(f: &mut Fields<'_>) -> Option<Vec<Sign>> {
    let mut seen = HashSet::new();
    (0..f.count(100)?)
        .map(|_| {
            Some(Sign {
                project: f.name(60)?,
                count: f.count(MAX_ROWS)?,
                here: f.flag()?,
                lots: f
                    .take()?
                    .split(',')
                    .map(|lot| {
                        lot.parse()
                            .ok()
                            .filter(|lot: &usize| *lot < 100 && seen.insert(*lot))
                    })
                    .collect::<Option<_>>()?,
            })
        })
        .collect()
}

impl Jobs {
    /// Keeps a line that is not older than the one held. The same revision may come again: a find
    /// or an age changed the rows and nothing else did.
    pub fn replace(&mut self, next: Jobs) -> bool {
        if next.revision < self.revision || *self == next {
            return false;
        }
        *self = next;
        true
    }
    pub fn position(&self, key: &str) -> Option<usize> {
        self.rows.iter().position(|job| job.key == key)
    }
    pub fn get(&self, key: &str) -> Option<&Job> {
        self.rows.iter().find(|job| job.key == key)
    }
    /// The jobs of one of the home page's lists (1 to 3), in its order.
    pub fn home(&self, list: usize) -> Vec<usize> {
        let mut held: Vec<usize> = (0..self.rows.len())
            .filter(|&i| self.rows[i].home == list)
            .collect();
        held.sort_by_key(|&i| self.rows[i].place);
        held
    }
    /// A row opens a group: the one before it stands under another heading.
    pub fn heads(&self, index: usize) -> bool {
        index == 0 || self.rows[index - 1].group != self.rows[index].group
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(line: &str) -> Option<Reply> {
        read_reply(&mut line.as_bytes(), 9)
    }
    fn refused(line: &str) -> bool {
        matches!(read(line), Some(Reply::Malformed(_)))
    }
    /// A `jobs` row as the reader writes it.
    fn row(key: char, creature: char, group: &str, state: &str, needs: u8, home: &str) -> String {
        let (key, creature) = (key.to_string().repeat(64), creature.to_string().repeat(64));
        format!(
            "{key}\tgarden-site\tShow · the times\t{creature}\tPip\t{state}\t2 min\t{needs}\t{group}\t{home}\tgarden-site · 2 min"
        )
    }

    #[test]
    fn a_job_keeps_its_identity_through_any_resort_and_an_older_line_changes_nothing() {
        let line = |revision: u64, rows: &[String]| {
            let Some(Reply::Jobs(jobs)) = read(&format!(
                "jobs\t{revision}\t3\t\t{}\t{}\n",
                rows.len(),
                rows.join("\t")
            )) else {
                panic!()
            };
            jobs
        };
        let pip = row('a', 'c', "garden-site", "working", 0, "2\t0");
        let osk = row('b', 'd', "garden-site", "delivered", 0, "3\t0");
        let moss = row('e', 'f', "Needs you", "needs-you", 1, "1\t0");
        let mut held = Jobs::default();
        assert!(held.replace(line(2, &[pip.clone(), osk.clone()])));
        assert_eq!(held.position(&"b".repeat(64)), Some(1));
        // A request re-sorts the rail: the same job is found by its key where it now stands.
        assert!(held.replace(line(3, &[moss, osk.clone(), pip])));
        assert_eq!(held.position(&"b".repeat(64)), Some(1));
        assert_eq!(held.position(&"a".repeat(64)), Some(2));
        assert!(held.heads(0) && held.heads(1) && !held.heads(2));
        // Older rows are not taken back; the same revision may find fewer, and says so once.
        assert!(!held.replace(line(2, std::slice::from_ref(&osk))));
        assert_eq!(held.rows.len(), 3);
        assert!(held.replace(line(3, std::slice::from_ref(&osk))));
        assert!(!held.replace(line(3, &[osk])));
        assert_eq!((held.total, held.rows.len()), (3, 1));
        assert!(held.get(&"a".repeat(64)).is_none());
    }

    #[test]
    fn jobs_of_one_name_keep_their_own_creature_and_age() {
        let rows = [
            row('a', 'c', "garden-site", "working", 0, "2\t1").replace("2 min", "6 min"),
            row('b', 'd', "garden-site", "working", 0, "2\t0"),
        ];
        let Some(Reply::Jobs(jobs)) = read(&format!("jobs\t4\t2\t\t2\t{}\n", rows.join("\t")))
        else {
            panic!()
        };
        assert_eq!(
            (jobs.rows[0].short.as_str(), &jobs.rows[1].short[..]),
            ("Pip", "Pip")
        );
        assert_ne!(jobs.rows[0].creature, jobs.rows[1].creature);
        assert_eq!(jobs.rows[0].meta, "6 min");
        assert_eq!(jobs.rows[1].meta, "2 min");
        assert_eq!(jobs.rows[1].home_meta, "garden-site · 2 min");
        // The home page keeps its own order, whatever the rail's.
        assert_eq!(jobs.home(2), [1, 0]);
        assert!(jobs.home(1).is_empty() && jobs.home(3).is_empty());
    }

    #[test]
    fn a_jobs_line_is_taken_whole_or_not_at_all() {
        let good = row('a', 'c', "garden-site", "working", 0, "2\t0");
        assert!(matches!(
            read(&format!("jobs\t1\t1\t\t1\t{good}\n")),
            Some(Reply::Jobs(_))
        ));
        assert!(matches!(
            read("jobs\t1\t4\tNo job matches.\t0\n"),
            Some(Reply::Jobs(jobs)) if jobs.empty == "No job matches." && jobs.total == 4
        ));
        for bad in [
            format!("jobs\t0\t1\t\t1\t{good}\n"),
            // More rows than there are jobs, or words over rows that stand.
            format!("jobs\t1\t0\t\t1\t{good}\n"),
            format!("jobs\t1\t1\tNo jobs yet.\t1\t{good}\n"),
            "jobs\t1\t0\t\t0\n".into(),
            format!("jobs\t1\t2\t\t2\t{good}\t{good}\n"),
            format!("jobs\t1\t1\t\t1\t{good}\textra\n"),
            format!("jobs\t1\t1\t\t1\t{}\n", good.replace("working", "resting")),
            format!(
                "jobs\t1\t1\t\t1\t{}\n",
                good.replace(&"c".repeat(64), "pip")
            ),
            format!(
                "jobs\t1\t1\t\t1\t{}\n",
                good.replace("\t2\t0\t", "\t4\t0\t")
            ),
            format!("jobs\t1\t1\t\t1\t{}\n", good.replace("Show", " \u{1f}")),
            "jobs\t2\t501\t\t501\n".into(),
        ] {
            assert!(refused(&bad), "{bad}");
        }
    }

    #[test]
    fn lists_plans_and_signs_are_strict() {
        let Some(Reply::Lists(lists)) = read(
            "lists\tNeeds you\tNothing needs you.\tWorking\tNobody is at work.\tDelivered today\tNothing yet.\n",
        ) else {
            panic!()
        };
        assert_eq!(lists[2].heading, "Delivered today");
        assert!(refused("lists\tNeeds you\tNothing.\tWorking\tNobody.\n"));
        let Some(Reply::Plans(plans)) = read(
            "plans\t2\tClaude\t59\t0\tStarts again at 18:00\t\t2\t5 hours\t59\t0\tStarts again at 18:00\tWeekly\t31\t0\tStarts again Friday\tChatGPT\t85\t1\t\tread 3 hours ago\t0\n",
        ) else {
            panic!()
        };
        assert!(plans[1].amber && !plans[0].amber && plans[0].resets == "Starts again at 18:00");
        assert_eq!(plans[1].read, "read 3 hours ago");
        assert!(plans[0].read.is_empty() && plans[1].limits.is_empty());
        assert_eq!(
            plans[0].limits[1],
            Limit {
                label: "Weekly".into(),
                percent: 31,
                amber: false,
                resets: "Starts again Friday".into()
            }
        );
        assert!(matches!(read("plans\t0\n"), Some(Reply::Plans(plans)) if plans.is_empty()));
        for bad in [
            "plans\t1\tClaude\t101\t0\t\t\t0\n",
            "plans\t1\t\t9\t0\t\t\t0\n",
            // The old line, with neither the reading's age nor the limits.
            "plans\t1\tClaude\t9\t0\t\n",
            "plans\t1\tClaude\t9\t0\t\t\t1\tWeekly\t9\t0\n",
            "plans\t1\tClaude\t9\t0\t\t\t1\tWeekly\t101\t0\t\n",
            "plans\t1\tClaude\t9\t0\t\t\t9\n",
        ] {
            assert!(refused(bad));
        }
        let Some(Reply::Signs(3, signs)) =
            read("signs\t3\t2\tgarden-site\t3\t1\t2,0\tbooking-api\t2\t0\t1\n")
        else {
            panic!()
        };
        assert_eq!(
            (signs[0].lots.as_slice(), signs[0].here),
            (&[2, 0][..], true)
        );
        for bad in [
            "signs\t3\t1\tgarden-site\t3\t1\t\n",
            "signs\t3\t2\tgarden-site\t3\t1\t0\tbooking-api\t2\t0\t0\n",
            "signs\t3\t1\tgarden-site\t3\t2\t0\n",
        ] {
            assert!(refused(bad));
        }
        assert!(matches!(
            read("folder\tChoose a folder for Pip to work in\n"),
            Some(Reply::Folder(title)) if title == "Choose a folder for Pip to work in"
        ));
        assert!(refused("folder\n") && refused("folder\tone\ttwo\n"));
    }

    #[test]
    fn a_card_of_the_first_minute_is_read_whole_and_an_empty_one_takes_it_away() {
        let Some(Reply::Gate(1, Some(gate))) = read(
            "gate\t1\tUpdate the engine?\tThis Stead needs a newer engine.\u{1f}Everything saved is copied first.\t0\t\t\t0\t2\ty\tUpdate\tn\tNot now\n",
        ) else {
            panic!()
        };
        assert_eq!(gate.lines[1], "Everything saved is copied first.");
        assert_eq!(gate.answers[0].key, Some('y'));
        assert_eq!(
            (gate.answers[1].key, &gate.answers[1].label[..]),
            (Some('n'), "Not now")
        );
        assert!(gate.field.is_none() && gate.figures.is_empty());
        let hatch = "gate\t2\tWho should work with you?\tPick one.\t1\tIts name\tWren\t2\tnewfie\tyellow\tbeaver\tmint\t1\ty\tHatch\n";
        let Some(Reply::Gate(2, Some(gate))) = read(hatch) else {
            panic!()
        };
        assert_eq!(gate.field, Some(("Its name".into(), "Wren".into())));
        assert_eq!(gate.figures[1], ("beaver".into(), "mint".into()));
        // One that only tells has no line under its title and nothing to press.
        let telling = "gate\t4\tUpdating the engine.\t\t0\t\t\t0\t0\n";
        assert!(matches!(
            read(telling),
            Some(Reply::Gate(4, Some(gate))) if gate.lines.is_empty() && gate.answers.is_empty()
        ));
        assert!(matches!(read("gate\t5\n"), Some(Reply::Gate(5, None))));
        for bad in [
            "gate\t0\n".to_owned(),
            "gate\t1\t\t\t0\t\t\t0\t0\n".into(),
            telling.replace("\t0\t0\n", "\t0\n"),
            telling.replace("\t0\t0\n", "\t0\t0\t0\n"),
            telling.replace("\t0\t\t\t", "\t0\tIts name\t\t"),
            hatch.replace("\ty\tHatch", "\tx\tHatch"),
            hatch.replace("\tmint", "\t"),
            hatch.replace("\t2\tnewfie", "\t3\tnewfie"),
        ] {
            assert!(refused(&bad), "{bad}");
        }
    }

    #[test]
    fn town_frames_bind_a_skin_and_a_name_to_one_conversation() {
        let key = "a".repeat(64);
        let frame = format!("town\t7\t1\t{key}\tPip of the Hill\tAt home\t\t7\t7\tPip\n");
        let Some(Reply::Town(7, people)) = read(&frame) else {
            panic!()
        };
        assert_eq!(people[0].skin, 7);
        assert_eq!(people[0].name, "Pip of the Hill");
        assert_eq!(people[0].short, "Pip");
        let tenth = frame.replace("\t7\t7\t", "\t9\t7\t");
        assert!(matches!(
            read_reply(&mut tenth.as_bytes(), 10),
            Some(Reply::Town(7, _))
        ));
        for invalid in [
            frame.replace("\t7\t7\t", "\t9\t7\t"),
            frame.replace("\t7\t7\t", "\t7\t8\t"),
            frame.replace(&key, "not-a-key"),
            frame.replace("\tPip\n", "\t \n"),
            frame.replace("\tPip\n", "\n"),
            frame.replace("\tPip\n", "\tPip\textra\n"),
            // The old line, which also named a row of the feed.
            frame.replace("\t7\t7\t", "\t-1\t7\t7\t"),
        ] {
            assert!(refused(&invalid));
        }
    }
    #[test]
    fn pictures_say_where_a_turn_stands_and_pictures_ahead_say_when_to_show() {
        let hex = "01000100203040ff000000000000";
        assert!(matches!(
            read(&format!("blocks\t2\t5\t{hex}\n")),
            Some(Reply::Blocks(2, 5, Some(_), None))
        ));
        assert!(matches!(
            read(&format!("blocks\t2\t5\t{hex}\t1330\t0\n")),
            Some(Reply::Blocks(2, 5, Some(_), Some([1330, 0])))
        ));
        assert!(matches!(
            read(&format!("ahead\t2\t5\t3\t4250\t1660\t1000\t{hex}\n")),
            Some(Reply::Ahead(2, 5, 3, 4250, [1660, 1000], Some(_)))
        ));
        for invalid in [
            format!("blocks\t2\t5\t{hex}\t1330\n"),
            format!("blocks\t2\t5\t{hex}\t4000\t0\n"),
            format!("ahead\t2\t5\t0\t4250\t1660\t1000\t{hex}\n"),
            format!("ahead\t2\t5\t64\t4250\t1660\t1000\t{hex}\n"),
            format!("ahead\t2\t5\t3\t4250\t1660\t1001\t{hex}\n"),
            format!("ahead\t2\t5\t3\t4250\t1660\t{hex}\n"),
        ] {
            assert!(refused(&invalid));
        }
    }

    #[test]
    fn only_eof_ends_the_stream_after_bad_or_oversize_replies() {
        let mut data = b"jobs\tbogus\nstatus\t\xff\n".to_vec();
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
    fn a_refused_workspace_carries_its_reason_and_a_workspace_names_its_window() {
        let Some(Reply::Unavailable(4, Some(reason))) =
            read("unavailable\t4\tgarden did not open\u{1f}port 4242 is taken\n")
        else {
            panic!()
        };
        assert_eq!(reason, "garden did not open\r\nport 4242 is taken");
        assert!(matches!(
            read("unavailable\t5\n"),
            Some(Reply::Unavailable(5, None))
        ));
        assert!(matches!(
            read("workspace\tgarden · stead\n"),
            Some(Reply::Workspace(title)) if title == "garden · stead"
        ));
        for invalid in [
            "unavailable\t6\treason\textra\n".to_owned(),
            "workspace\t \n".to_owned(),
            format!("workspace\t{}\n", "a".repeat(521)),
            "status\tok\textra\n".into(),
            "status\tpartial".into(),
            "status\tbad\0words\n".into(),
        ] {
            assert!(refused(&invalid));
        }
    }
}
