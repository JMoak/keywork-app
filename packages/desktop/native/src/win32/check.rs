use super::{App, BACK, DETAIL, HOME, LIST, Outcome, READ, SEARCH, UPDATES, VISIT, town::HEADLINE};

const LIST_COUNT: u32 = 0x18b;
const QUERY: &str = "garden invitation";

impl App {
    pub(super) fn check_feed(&mut self) -> Outcome<bool> {
        let rows = self.window.send(LIST, LIST_COUNT, 0, 0);
        if rows != self.feed.shown.len() as isize || (self.sample && rows != 3) {
            return Err("Native list did not populate.");
        }
        if !self.sample {
            return Ok(true);
        }
        if self.feed.revision == 1 {
            if !self.town.open || self.window.value(HEADLINE) != "Garden invitation" {
                return Err("Expected a first visit with Pip.");
            }
            self.command(super::town::FIRST, 0)?;
            self.keyboard(0x27, false)?;
            if self.window.value(HEADLINE) != "Event requirements"
                || self.window.value(VISIT) != "Chat with Moss"
            {
                return Err("The next creature did not bring its own conversation and result.");
            }
            self.keyboard(0x25, false)?;
            self.command(UPDATES, 0)?;
        }
        self.window.text(SEARCH, QUERY);
        self.command(SEARCH, 0)?;
        if self.window.send(LIST, LIST_COUNT, 0, 0) != 1 {
            return Err("Native search did not filter.");
        }
        self.open()?;
        Ok(false)
    }

    pub(super) fn check_reading(&mut self, count: usize) -> Outcome<bool> {
        let text = self.window.value(DETAIL);
        let first = self.feed.revision == 1;
        if count != 2 {
            return Err("Expected both result files.");
        }
        if text.starts_with("invitation.md") {
            if text.contains("reserve a free seat") != first {
                return Err("Wrong invitation revision.");
            }
            if first {
                self.command(READ, 0)?;
                return Ok(false);
            }
        } else if !first || !text.starts_with("brief.md") || !text.contains("Copy checks") {
            return Err("Unexpected preview in the Windows reader.");
        }
        self.keyboard(0x1b, false)?;
        self.keyboard(0x1b, true)?;
        self.command(BACK, 0)?;
        if self.reading || self.feed.position() != Some(0) || self.window.value(SEARCH) != QUERY {
            return Err("Back lost the search or selection.");
        }
        if !first {
            self.command(HOME, 0)?;
            if self.window.value(VISIT) != "Chat with Pip" {
                return Err("Town lost the selected creature after refresh.");
            }
            self.command(VISIT, 0)?;
            return Ok(false);
        }
        self.window.text(SEARCH, "");
        self.command(SEARCH, 0)?;
        self.keyboard(0x74, false)?;
        self.keyboard(0x74, true)?;
        Ok(false)
    }
}
