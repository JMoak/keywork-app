//! What leaves the window: a file or a folder in his editor, a folder or a file's place in
//! Explorer, a web address in his browser. The reader settles what may leave, where the job's
//! folder is known; the window starts it, because it is the one in front when he presses.
//!
//! Everything that is started goes through one seam (`Seam::start`), which in a sample and in
//! the build's check only notes what it would have started. Nothing is ever given its own
//! "open": an editor's own program is started with its arguments, Explorer is given a folder
//! to show or a file to show selected, and Windows is handed a web address and nothing else.

use super::*;
use crate::conversation::{Leave, Out};
use std::path::{Path, PathBuf};

/// How an editor takes a file with a line.
#[derive(Clone, Copy, PartialEq, Debug)]
enum Family {
    /// VS Code and what is built on it: `--goto path:line`.
    Code,
    /// Zed: `path:line`.
    Zed,
}
/// The editors' own programs, by file name in small letters. Nothing else is ever started as
/// an editor, whatever the reader names.
const EDITORS: [(&str, Family); 5] = [
    ("cursor.exe", Family::Code),
    ("code.exe", Family::Code),
    ("code - insiders.exe", Family::Code),
    ("windsurf.exe", Family::Code),
    ("zed.exe", Family::Zed),
];

/// One argument of a program. A plain one is quoted the way programs read their arguments;
/// Explorer reads its own line, so what it is given goes as it is written here.
#[derive(Debug, Clone, PartialEq)]
pub(super) enum Arg {
    Plain(String),
    AsWritten(String),
}
/// What is started: a program with its arguments, each its own, or a web address handed to
/// Windows.
#[derive(Debug, Clone, PartialEq)]
pub(super) enum Start {
    Program { program: PathBuf, args: Vec<Arg> },
    Link(String),
}

/// A whole path on one of this machine's own disks, with nothing in it that a command line
/// reads as more than a path: no network place, no device, no stream, no quote.
fn whole(path: &str) -> bool {
    let bytes = path.as_bytes();
    bytes.len() >= 3
        && bytes.len() <= 1000
        && bytes[0].is_ascii_alphabetic()
        && bytes[1] == b':'
        && matches!(bytes[2], b'\\' | b'/')
        && !path[2..].contains([':', '"', '<', '>', '|', '?', '*'])
        && !path.chars().any(char::is_control)
}
fn family(exe: &str) -> Option<Family> {
    let name = exe.rsplit(['\\', '/']).next()?.to_lowercase();
    EDITORS
        .iter()
        .find(|(file, _)| *file == name)
        .map(|(_, family)| *family)
}
/// A path as Explorer is given it: in quotes, which a path never holds. A disk's own top
/// stands bare, since a quote after its slash would be read as part of it.
fn quoted(path: &str) -> String {
    let path = path.replace('/', "\\");
    if path.len() <= 3 {
        return path;
    }
    format!("\"{}\"", path.trim_end_matches('\\'))
}
/// A web address as a URL parser writes one: its scheme, and nothing but visible ASCII.
fn web(href: &str) -> bool {
    (href.starts_with("https://") || href.starts_with("http://"))
        && href.len() <= 2048
        && href.bytes().all(|b| b.is_ascii_graphic() && b != b'"')
}

/// What to start for something the reader settled; none where it is not what may be started.
/// `windows` is Windows' own folder, where Explorer is.
pub(super) fn plan(leave: &Leave, windows: &Path) -> Option<Start> {
    let explorer = || windows.join("explorer.exe");
    Some(match leave {
        Leave::Editor { exe, path, line } => {
            if !whole(exe) || !whole(path) {
                return None;
            }
            let at = format!("{path}:{line}");
            let args = match (family(exe)?, *line) {
                (_, 0) => vec![Arg::Plain(path.clone())],
                (Family::Code, _) => vec![Arg::Plain("--goto".into()), Arg::Plain(at)],
                (Family::Zed, _) => vec![Arg::Plain(at)],
            };
            Start::Program {
                program: PathBuf::from(exe),
                args,
            }
        }
        Leave::Folder(path) if whole(path) => Start::Program {
            program: explorer(),
            args: vec![Arg::AsWritten(quoted(path))],
        },
        Leave::Select(path) if whole(path) => Start::Program {
            program: explorer(),
            args: vec![Arg::AsWritten(format!("/select,{}", quoted(path)))],
        },
        Leave::Link(href) if web(href) => Start::Link(href.clone()),
        _ => return None,
    })
}

/// The one place anything is started from.
pub(super) struct Seam {
    /// A sample and the build's check start nothing: they note what they would have started.
    notes: bool,
    noted: Vec<Start>,
}
impl Seam {
    pub(super) fn new(notes: bool) -> Self {
        Self {
            notes,
            noted: Vec::new(),
        }
    }
    /// Starts it, or only notes it. True when it started, or would have.
    pub(super) fn start(&mut self, start: Start) -> bool {
        if self.notes {
            self.noted.truncate(15);
            self.noted.insert(0, start);
            return true;
        }
        begin(&start)
    }
    /// What was last noted, where this seam only notes.
    pub(super) fn last(&self) -> Option<&Start> {
        self.noted.first()
    }
    pub(super) fn notes(&self) -> bool {
        self.notes
    }
}

/// Starts a program by its own file with its arguments, or hands Windows a web address.
fn begin(start: &Start) -> bool {
    match start {
        Start::Program { program, args } => {
            let mut command = Command::new(program);
            for arg in args {
                match arg {
                    Arg::Plain(arg) => command.arg(arg),
                    Arg::AsWritten(arg) => command.raw_arg(arg),
                };
            }
            command
                // An editor built as these are runs as a bare script engine where this is set,
                // as it is in a terminal of such an editor: it must come up as itself.
                .env_remove("ELECTRON_RUN_AS_NODE")
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .spawn()
                .is_ok()
        }
        Start::Link(href) => unsafe {
            const SHOW: i32 = 1;
            let done = ShellExecuteW(
                0,
                wide("open").as_ptr(),
                wide(href).as_ptr(),
                std::ptr::null(),
                std::ptr::null(),
                SHOW,
            );
            done > 32
        },
    }
}

/// Windows' own folder.
fn windows_folder() -> PathBuf {
    let mut path = [0u16; 260];
    let length = unsafe { GetWindowsDirectoryW(path.as_mut_ptr(), path.len() as u32) } as usize;
    if length == 0 || length >= path.len() {
        return PathBuf::from(r"C:\Windows");
    }
    PathBuf::from(String::from_utf16_lossy(&path[..length]))
}

const CURRENT_USER: Handle = 0x80000001u32 as i32 as Handle;
const LOCAL_MACHINE: Handle = 0x80000002u32 as i32 as Handle;
const READ: u32 = 0x20019;
const VIEW_64: u32 = 0x100;
const VIEW_32: u32 = 0x200;
const STRING: u32 = 0x2 | 0x4;

/// A string of a key; none where it has none.
fn value(key: Handle, sub: &str, name: &str, view: u32) -> Option<String> {
    let mut text = [0u16; 600];
    let mut bytes = (text.len() * 2) as u32;
    // The 32-bit and the 64-bit records are read each by its own view.
    let flags = STRING | (view << 8);
    let status = unsafe {
        RegGetValueW(
            key,
            wide(sub).as_ptr(),
            wide(name).as_ptr(),
            flags,
            std::ptr::null_mut(),
            text.as_mut_ptr().cast(),
            &mut bytes,
        )
    };
    if status != 0 {
        return None;
    }
    let length = text.iter().position(|unit| *unit == 0)?;
    Some(String::from_utf16_lossy(&text[..length]))
}

/// The program an installed program's icon is taken from: its path without quotes and without
/// the icon's number after it.
fn icon_program(icon: &str) -> &str {
    let icon = icon.trim();
    if let Some(rest) = icon.strip_prefix('"') {
        return rest.split('"').next().unwrap_or(rest);
    }
    match icon.rsplit_once(',') {
        Some((path, number))
            if number
                .trim()
                .trim_start_matches('-')
                .bytes()
                .all(|b| b.is_ascii_digit()) =>
        {
            path.trim()
        }
        _ => icon,
    }
}
/// Where one installed program's record says an editor's own program is: its icon's file
/// where that is one, and its folder where that looks like an editor's.
fn candidates(icon: Option<&str>, location: Option<&str>) -> Vec<String> {
    let mut found = Vec::new();
    if let Some(program) = icon.map(icon_program)
        && family(program).is_some()
    {
        found.push(program.to_owned());
    }
    if let Some(folder) = location.map(|folder| folder.trim().trim_matches('"'))
        && !folder.is_empty()
    {
        let last = folder
            .trim_end_matches(['\\', '/'])
            .rsplit(['\\', '/'])
            .next()
            .unwrap_or_default()
            .to_lowercase();
        if ["cursor", "code", "windsurf", "zed"]
            .iter()
            .any(|name| last.contains(name))
        {
            let folder = folder.trim_end_matches(['\\', '/']);
            found.extend(EDITORS.iter().map(|(file, _)| format!("{folder}\\{file}")));
        }
    }
    found
}

/// The names of the keys under a key, in one view of the record; none where it cannot be read.
fn subkeys(root: Handle, path: &str, view: u32) -> Vec<String> {
    let mut key = 0;
    let opened = unsafe { RegOpenKeyExW(root, wide(path).as_ptr(), 0, READ | view, &mut key) };
    if opened != 0 {
        return Vec::new();
    }
    let mut names = Vec::new();
    for index in 0..4000 {
        let mut name = [0u16; 256];
        let mut length = name.len() as u32;
        let status = unsafe {
            RegEnumKeyExW(
                key,
                index,
                name.as_mut_ptr(),
                &mut length,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
            )
        };
        match status {
            0 => names.push(String::from_utf16_lossy(&name[..length as usize])),
            // That there are no more.
            259 => break,
            // A name too long for the room is passed over.
            234 => {}
            _ => break,
        }
    }
    unsafe { RegCloseKey(key) };
    names
}

/// Where Windows' own record of installed programs says the editors are: each program's own
/// entry by its file name, and what every installed program names as its icon and its folder.
/// Only files that are there are told. The reader decides what any of them is worth.
pub(super) fn installed() -> Vec<String> {
    const APP_PATHS: &str = r"Software\Microsoft\Windows\CurrentVersion\App Paths";
    const UNINSTALL: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall";
    let mut found: Vec<String> = Vec::new();
    let mut tell = |path: String| {
        let known = found.iter().any(|one| one.eq_ignore_ascii_case(&path));
        if !known && found.len() < 32 && whole(&path) && Path::new(&path).is_file() {
            found.push(path);
        }
    };
    for (root, view) in [
        (CURRENT_USER, 0),
        (LOCAL_MACHINE, VIEW_64),
        (LOCAL_MACHINE, VIEW_32),
    ] {
        for (file, _) in EDITORS {
            if let Some(path) = value(root, &format!(r"{APP_PATHS}\{file}"), "", view) {
                tell(icon_program(&path).to_owned());
            }
        }
        for name in subkeys(root, UNINSTALL, view) {
            let entry = format!(r"{UNINSTALL}\{name}");
            let icon = value(root, &entry, "DisplayIcon", view);
            let location = value(root, &entry, "InstallLocation", view);
            for path in candidates(icon.as_deref(), location.as_deref()) {
                tell(path);
            }
        }
    }
    found
}

impl App {
    /// Something of the open job leaves the window: it is started through the seam, and the
    /// line by the message box says what opened and in what, or that it did not.
    pub(super) fn leave(&mut self, out: Out) {
        let started =
            plan(&out.leave, &windows_folder()).is_some_and(|start| self.outside.start(start));
        let words = if started { &out.done } else { &out.failed };
        // The line is read out as it changes, as every note is.
        self.window.note(words);
        self.say_by_the_panel(words);
    }
    /// A narrow window that shows the side panel has the line by the message box out of sight:
    /// what happened to a file he opened from there is said under the press he opened it with,
    /// until he presses, types or moves away.
    pub(super) fn say_by_the_panel(&self, words: &str) {
        let w = self.window.0;
        if words.is_empty() || town::shown(w, chat::NOTE) || !town::shown(w, OPEN) {
            return;
        }
        let mut area = Rect::default();
        unsafe { GetWindowRect(self.window.child(OPEN), &mut area) };
        tips::say_at(words, [area.left, area.bottom]);
    }
    /// Tells the reader, once in its life, where Windows' record says the editors are. A sample
    /// and the build's check look at no record.
    pub(super) fn tell_installed(&mut self) -> Outcome {
        if self.outside.notes() || std::mem::replace(&mut self.told_installed, true) {
            return Ok(());
        }
        let hex: Vec<String> = installed()
            .iter()
            .filter_map(|path| crate::conversation::hex(path))
            .collect();
        if hex.is_empty() {
            return Ok(());
        }
        self.reader.send(format!("out-installed {}", hex.join(" ")))
    }
    /// A link in the conversation was pressed: the reader settles where it leads.
    pub(super) fn open_link(&mut self, to: &str) -> Outcome {
        let Some(hex) = crate::conversation::hex(to).filter(|hex| !hex.is_empty()) else {
            return Ok(());
        };
        if !self.connected || hex.len() > 8000 {
            return Ok(());
        }
        self.tell_installed()?;
        self.reader
            .send(format!("out-link {} {hex}", self.chat.turn()))
    }
}

#[link(name = "shell32")]
unsafe extern "system" {
    fn ShellExecuteW(
        owner: Handle,
        verb: *const u16,
        file: *const u16,
        parameters: *const u16,
        folder: *const u16,
        show: i32,
    ) -> isize;
}
#[link(name = "kernel32")]
unsafe extern "system" {
    fn GetWindowsDirectoryW(path: *mut u16, room: u32) -> u32;
}
#[link(name = "advapi32")]
unsafe extern "system" {
    fn RegOpenKeyExW(
        key: Handle,
        path: *const u16,
        options: u32,
        access: u32,
        opened: *mut Handle,
    ) -> i32;
    fn RegEnumKeyExW(
        key: Handle,
        index: u32,
        name: *mut u16,
        length: *mut u32,
        reserved: *mut u32,
        class: *mut u16,
        class_length: *mut u32,
        written: *mut u64,
    ) -> i32;
    fn RegGetValueW(
        key: Handle,
        path: *const u16,
        name: *const u16,
        flags: u32,
        kind: *mut u32,
        value: *mut u32,
        bytes: *mut u32,
    ) -> i32;
    fn RegCloseKey(key: Handle) -> i32;
}

#[cfg(test)]
mod tests {
    use super::*;

    const CURSOR: &str = r"C:\Users\keeper\AppData\Local\Programs\cursor\Cursor.exe";
    const FILE: &str = r"C:\work\garden site\src\a.ts";

    fn windows() -> PathBuf {
        PathBuf::from(r"C:\Windows")
    }
    fn editor(exe: &str, path: &str, line: u32) -> Leave {
        Leave::Editor {
            exe: exe.into(),
            path: path.into(),
            line,
        }
    }
    fn plain(args: &[&str]) -> Vec<Arg> {
        args.iter().map(|arg| Arg::Plain((*arg).into())).collect()
    }
    fn program(leave: &Leave) -> Option<(String, Vec<Arg>)> {
        match plan(leave, &windows())? {
            Start::Program { program, args } => Some((program.to_string_lossy().into(), args)),
            Start::Link(_) => None,
        }
    }

    #[test]
    fn an_editor_is_started_by_its_own_program_with_the_file_and_its_line() {
        // VS Code and what is built on it take `--goto path:line`, each its own argument.
        for exe in [
            CURSOR,
            r"C:\Program Files\Microsoft VS Code\Code.exe",
            r"C:\Programs\Microsoft VS Code Insiders\Code - Insiders.exe",
            r"D:\tools\Windsurf\windsurf.EXE",
        ] {
            assert_eq!(
                program(&editor(exe, FILE, 42)),
                Some((
                    exe.into(),
                    plain(&["--goto", r"C:\work\garden site\src\a.ts:42"])
                )),
                "{exe}"
            );
            // Without a line, and for a folder, the path alone.
            assert_eq!(
                program(&editor(exe, FILE, 0)),
                Some((exe.into(), plain(&[FILE])))
            );
        }
        // Zed takes the line after the path, in one argument.
        let zed = r"C:\Programs\Zed\Zed.exe";
        assert_eq!(
            program(&editor(zed, FILE, 7)),
            Some((zed.into(), plain(&[r"C:\work\garden site\src\a.ts:7"])))
        );
        assert_eq!(
            program(&editor(zed, r"C:\work\garden", 0)),
            Some((zed.into(), plain(&[r"C:\work\garden"])))
        );
    }

    #[test]
    fn nothing_is_started_as_an_editor_but_an_editors_own_program() {
        for exe in [
            r"C:\Windows\System32\cmd.exe",
            r"C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe",
            r"C:\Programs\cursor\resources\app\bin\cursor.cmd",
            r"C:\Programs\Microsoft VS Code\bin\code.cmd",
            r"C:\Programs\cursor\Cursor.bat",
            r"C:\work\garden\run.exe",
            r"C:\Windows\explorer.exe",
            // Not a whole path on this machine's disks.
            "Cursor.exe",
            r"cursor\Cursor.exe",
            r"\\server\share\Cursor.exe",
            r"\\?\C:\Programs\cursor\Cursor.exe",
            r"C:Cursor.exe",
            r"C:\Programs\cursor\Cursor.exe:stream",
            "",
        ] {
            assert_eq!(plan(&editor(exe, FILE, 1), &windows()), None, "{exe}");
        }
        // Nor is anything opened in one that is not a whole path of this machine's own.
        for path in [
            "src/a.ts",
            r"\\server\share\a.ts",
            r"\\.\pipe\a",
            r"C:a.ts",
            r"C:\work\a.ts:stream",
            "C:\\work\\a\".ts\" --new-window",
            "C:\\work\\a.ts\n--wait",
            "--goto",
            "file:///C:/work/a.ts",
            "https://example.org/",
            "",
        ] {
            assert_eq!(plan(&editor(CURSOR, path, 1), &windows()), None, "{path}");
            assert_eq!(plan(&Leave::Folder(path.into()), &windows()), None);
            assert_eq!(plan(&Leave::Select(path.into()), &windows()), None);
        }
    }

    #[test]
    fn explorer_is_given_a_folder_to_show_or_a_file_to_show_selected_and_never_a_file_to_open() {
        let explorer = r"C:\Windows\explorer.exe".to_owned();
        let written = |arg: &str| vec![Arg::AsWritten(arg.into())];
        assert_eq!(
            program(&Leave::Folder(r"C:\work\garden site".into())),
            Some((explorer.clone(), written(r#""C:\work\garden site""#)))
        );
        // A comma is no end of the path for Explorer while it stands in quotes.
        assert_eq!(
            program(&Leave::Folder(r"C:\work\a,b\".into())),
            Some((explorer.clone(), written(r#""C:\work\a,b""#)))
        );
        assert_eq!(
            program(&Leave::Folder("C:/work/garden".into())),
            Some((explorer.clone(), written(r#""C:\work\garden""#)))
        );
        assert_eq!(
            program(&Leave::Folder(r"D:\".into())),
            Some((explorer.clone(), written(r"D:\")))
        );
        // A file goes to Explorer only to be shown selected in its folder: a script is never
        // handed to it as a thing to open.
        assert_eq!(
            program(&Leave::Select(r"C:\work\garden\run.cmd".into())),
            Some((
                explorer.clone(),
                written(r#"/select,"C:\work\garden\run.cmd""#)
            ))
        );
    }

    #[test]
    fn windows_is_handed_a_web_address_and_nothing_else() {
        for href in [
            "https://example.org/a%20b?q=1#top",
            "http://localhost:3000/",
        ] {
            assert_eq!(
                plan(&Leave::Link(href.into()), &windows()),
                Some(Start::Link(href.into()))
            );
        }
        for other in [
            r"C:\work\garden\run.cmd",
            "file:///C:/work/garden/run.cmd",
            "mailto:keeper@example.org",
            "ms-settings:display",
            "javascript:alert(1)",
            "HTTPS://example.org/",
            " https://example.org/",
            "https://example.org/a b",
            "https://example.org/\"& calc",
            "https://example.org/é",
            "https://example.org/\u{202e}",
            "",
        ] {
            assert_eq!(
                plan(&Leave::Link(other.into()), &windows()),
                None,
                "{other}"
            );
        }
        let long = format!("https://example.org/{}", "a".repeat(2048));
        assert_eq!(plan(&Leave::Link(long), &windows()), None);
    }

    #[test]
    fn a_seam_that_notes_starts_nothing_and_keeps_what_it_would_have_started() {
        // A program that is not there: a seam that started anything would say it failed.
        let nowhere = editor(r"Q:\nowhere\Cursor.exe", r"Q:\nowhere\a.ts", 3);
        let start = plan(&nowhere, &windows()).unwrap();
        let mut seam = Seam::new(true);
        assert!(seam.notes() && seam.last().is_none());
        assert!(seam.start(start.clone()));
        assert_eq!(seam.last(), Some(&start));
        let link = Start::Link("https://example.org/".into());
        assert!(seam.start(link.clone()));
        assert_eq!(seam.last(), Some(&link));
        for _ in 0..40 {
            seam.start(start.clone());
        }
        assert!(seam.noted.len() <= 16);
        // One that starts things says so when a program is not there to start.
        let mut real = Seam::new(false);
        assert!(!real.notes());
        assert!(!real.start(start));
        assert!(real.last().is_none());
    }

    #[test]
    fn an_installed_programs_record_names_an_editor_by_its_icon_or_its_folder() {
        assert_eq!(
            icon_program(r#""C:\P\cursor\Cursor.exe",0"#),
            r"C:\P\cursor\Cursor.exe"
        );
        assert_eq!(icon_program(r"C:\P\Zed\Zed.exe,-101"), r"C:\P\Zed\Zed.exe");
        assert_eq!(icon_program(r" C:\P\a,b\Code.exe "), r"C:\P\a,b\Code.exe");
        assert_eq!(
            candidates(Some(r"C:\P\Microsoft VS Code\Code.exe,0"), None),
            [r"C:\P\Microsoft VS Code\Code.exe"]
        );
        // Another program's icon is nobody's editor, and neither is its folder.
        assert!(candidates(Some(r"C:\P\Git\git-bash.exe"), Some(r"C:\P\Git\")).is_empty());
        assert!(candidates(None, None).is_empty() && candidates(Some(""), Some(" ")).is_empty());
        // A folder that looks like an editor's is asked for each editor's own program.
        let asked = candidates(None, Some(r#""C:\P\cursor\""#));
        assert_eq!(asked.len(), EDITORS.len());
        assert_eq!(asked[0], r"C:\P\cursor\cursor.exe");
        assert!(asked.iter().all(|path| family(path).is_some()));
    }

    /// The record is read as Windows keeps it: a string of a key, in the view that is asked
    /// for, and the names of the keys under one. What is read here is Windows' own, and no
    /// program he installed.
    #[test]
    fn windows_record_is_read_by_its_keys_and_their_strings() {
        const VERSION: &str = r"Software\Microsoft\Windows NT\CurrentVersion";
        let root = value(LOCAL_MACHINE, VERSION, "SystemRoot", VIEW_64).expect("a string");
        assert!(root.eq_ignore_ascii_case(&windows_folder().to_string_lossy()));
        assert_eq!(
            value(LOCAL_MACHINE, VERSION, "No such value", VIEW_64),
            None
        );
        assert_eq!(
            value(CURRENT_USER, r"Software\No such key of Stead", "", 0),
            None
        );
        let under = subkeys(LOCAL_MACHINE, VERSION, VIEW_64);
        assert!(
            under.iter().any(|name| name.eq_ignore_ascii_case("Fonts")),
            "{under:?}"
        );
        assert!(subkeys(CURRENT_USER, r"Software\No such key of Stead", 0).is_empty());
    }

    /// The real way out, end to end, with a stand-in for the editor: a program of the test's
    /// own under a made-up home that writes its arguments to a file. It starts a program, so
    /// it runs only when asked for by name, with the line the reader gave in `STEAD_OUT_LINE`
    /// and the file the stand-in writes in `STEAD_OUT_WROTE`.
    #[test]
    #[ignore = "starts a stand-in program: run by hand with STEAD_OUT_LINE and STEAD_OUT_WROTE"]
    fn the_stand_in_editor_is_started_with_the_file_and_its_line() {
        use crate::model::{Reply, read_reply};
        let line = std::env::var("STEAD_OUT_LINE").expect("the reader's line");
        let wrote = PathBuf::from(std::env::var("STEAD_OUT_WROTE").expect("where it writes"));
        let _ = std::fs::remove_file(&wrote);
        let Some(Reply::Talk(crate::conversation::Event::Out(_, out))) =
            read_reply(&mut format!("{line}\n").as_bytes(), 9)
        else {
            panic!("not a line that tells what to start: {line}");
        };
        let start = plan(&out.leave, &windows_folder()).expect("something to start");
        assert!(Seam::new(false).start(start.clone()), "{start:?}");
        let until = Instant::now() + Duration::from_secs(10);
        while !wrote.exists() && Instant::now() < until {
            thread::sleep(Duration::from_millis(50));
        }
        thread::sleep(Duration::from_millis(100));
        let said = std::fs::read_to_string(&wrote).expect("the stand-in's arguments");
        println!("started: {start:?}\nthe stand-in was given:\n{said}");
        let Leave::Editor { path, line, .. } = &out.leave else {
            panic!("not an editor");
        };
        let lines: Vec<&str> = said.lines().collect();
        if *line > 0 {
            assert_eq!(lines, ["--goto", &format!("{path}:{line}")]);
        } else {
            assert_eq!(lines, [path.as_str()]);
        }
    }
}
