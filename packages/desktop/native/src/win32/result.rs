use super::*;

pub(super) const PREV_FILE: i32 = 107;
pub(super) const FILE_INDEX: i32 = 108;
pub(super) const BYLINE: i32 = 109;
pub(super) const REVISION: i32 = 114;
pub(super) const PREV_REV: i32 = 118;
pub(super) const NEXT_REV: i32 = 127;
pub(super) const FILENAME: i32 = 128;
pub(super) const RULE: i32 = 129;

#[derive(Default)]
pub(super) struct Page {
    pub files: usize,
    pub revisions: usize,
    file: usize,
    pub steps: usize,
    pub reopen: Option<String>,
    pub restore_file: Option<usize>,
}

pub(super) fn controls(t: &mut Template) {
    for (id, name) in [
        (PREV_FILE, "Previous file"),
        (PREV_REV, "Previous revision"),
        (NEXT_REV, "Next revision"),
    ] {
        t.add(id, 0x80, name, 0x10000, false);
    }
    for id in [BYLINE, FILENAME, FILE_INDEX, REVISION, RULE] {
        t.add(id, 0x82, "", 13, false);
    }
}

pub(super) fn revision(title: &str) -> Option<(&str, usize, usize)> {
    let (title, tail) = title.rsplit_once("   ·   ")?;
    let (n, total) = counter(tail)?;
    Some((title, n, total))
}
fn counter(text: &str) -> Option<(usize, usize)> {
    let (n, total) = text.split_once(" of ")?;
    let n = n.parse().ok()?;
    let total = total.parse().ok()?;
    (n > 0 && n <= total).then_some((n, total))
}

impl App {
    pub(super) fn change_revision(&mut self, forward: bool) -> Outcome {
        if !self.sample || self.loading || self.page.revisions < 2 || !self.may_leave() {
            return Ok(());
        }
        let Some(index) = self.feed.selected else {
            return Ok(());
        };
        let key = self.feed.entries[index].key.clone();
        let file = self.page.file;
        let steps = if forward { 1 } else { self.page.revisions - 1 };
        self.refresh()?;
        self.page.reopen = Some(key);
        self.page.restore_file = Some(file);
        self.page.steps = steps;
        Ok(())
    }

    pub(super) fn read_page(&mut self, index: usize, count: usize, body: &str) -> Outcome {
        let entry = &self.feed.entries[index];
        let name = self.feed.name(entry);
        scene::bind_portrait(BYLINE, self.feed.portrait(entry));
        let state = entry.state_text();
        let title = entry.title.as_str();
        let (title, version, versions) = if self.sample {
            revision(title).unwrap_or((title, 1, 1))
        } else {
            (title, 1, 1)
        };
        let mut text = body;
        let mut filename = title;
        let mut file = 1;
        let mut truncated = false;
        if count > 0
            && let Some((header, content)) = body.split_once("\r\n\r\n")
            && let Some((path, tail)) = header.rsplit_once("   ·   File ")
        {
            let (position, limit) = tail.split_once("   ·   ").unwrap_or((tail, ""));
            if let Some((n, total)) = counter(position)
                && total == count
            {
                filename = path;
                file = n;
                text = content;
                truncated = !limit.is_empty();
            }
        }
        if self
            .page
            .restore_file
            .take()
            .is_some_and(|n| n > 1 && n <= count && file == 1)
        {
            self.result_command("next")?;
            return Ok(());
        }
        self.page.file = file;
        self.page.files = count;
        self.page.revisions = versions;
        self.window.text(BYLINE, name);
        self.window.text(FILENAME, filename);
        self.window
            .text(FILE_INDEX, &format!("file {file} of {count}"));
        self.window
            .text(REVISION, &format!("revision {version} of {versions}"));
        self.window.enable(PREV_FILE, file > 1);
        self.window.enable(READ, count > 1);
        let age = self
            .feed
            .dates
            .get(index)
            .copied()
            .map(age)
            .unwrap_or_default();
        self.window.text(
            STATUS,
            &format!(
                "{state}{age}{} · read only",
                if truncated { " · first 64 KiB" } else { "" }
            ),
        );
        if let Err(reason) = self
            .names
            .label(DETAIL, &format!("{name}, {filename}, read only"))
        {
            self.window.text(STATUS, reason);
        }
        self.compose();
        let doc = if count == 0
            || filename.to_ascii_lowercase().ends_with(".md")
            || filename.to_ascii_lowercase().ends_with(".markdown")
        {
            transcript::Document::prose(text)
        } else if filename.to_ascii_lowercase().ends_with(".txt") || filename == title {
            transcript::Document::plain(text)
        } else {
            transcript::Document::code(text)
        };
        self.window.document(doc);
        Ok(())
    }
}

fn age(timestamp: u64) -> String {
    use std::time::{SystemTime, UNIX_EPOCH};
    let Ok(now) = SystemTime::now().duration_since(UNIX_EPOCH) else {
        return String::new();
    };
    if timestamp == 0 {
        return String::new();
    }
    let seconds = now.as_secs().saturating_sub(timestamp);
    match seconds {
        0..60 => " just now".into(),
        60..3600 => format!(" {} min ago", seconds / 60),
        3600..86400 => format!(" {} h ago", seconds / 3600),
        86400..172800 => " 1 day ago".into(),
        _ => format!(" {} days ago", seconds / 86400),
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn future_delivery_uses_the_same_age_as_a_new_arrival() {
        assert_eq!(super::age(u64::MAX), " just now");
    }
}
