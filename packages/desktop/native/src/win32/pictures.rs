//! Pictures: what he attaches to a message before it is sent, and the pictures of his messages
//! in the conversation. Windows' own imaging (GDI+) reads, scales and writes them; nothing else
//! is brought in. The clipboard is read in one place, `from_clipboard`, and only when he pastes.

use super::*;
use std::collections::HashMap;
use std::path::{Path, PathBuf};

/// The most pictures one message takes, and the most bytes one picture may have.
pub(super) const MOST: usize = crate::conversation::MOST_PICTURES;
pub(super) const LIMIT: u64 = 5 * 1024 * 1024;
/// The reader's own sentences for what cannot be sent.
pub(super) const TOO_MANY: &str = "A message takes 8 pictures at most.";
pub(super) const NOT_A_PICTURE: &str = "That file is not a picture Stead can send.";
pub(super) const NOWHERE: &str = "Pictures cannot be sent from here.";
/// What the note says when a picture had to be made smaller to be sent.
pub(super) const MADE_SMALLER: &str = "That picture was larger than 5 MB, so it was made smaller.";
/// What it says when pictures stay in the box because a no cannot carry them.
pub(super) const STAY: &str = "Pictures cannot go with a no. They stay here for your next message.";

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(super) enum Kind {
    Png,
    Jpeg,
    Gif,
    WebP,
}
impl Kind {
    pub(super) fn extension(self) -> &'static str {
        match self {
            Self::Png => "png",
            Self::Jpeg => "jpg",
            Self::Gif => "gif",
            Self::WebP => "webp",
        }
    }
}
/// What kind of picture a file is, by its first bytes; none where it is not one of the four.
pub(super) fn kind_of(bytes: &[u8]) -> Option<Kind> {
    match bytes {
        [0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a, ..] => Some(Kind::Png),
        [0xff, 0xd8, 0xff, ..] => Some(Kind::Jpeg),
        [b'G', b'I', b'F', b'8', b'7' | b'9', b'a', ..] => Some(Kind::Gif),
        [
            b'R',
            b'I',
            b'F',
            b'F',
            _,
            _,
            _,
            _,
            b'W',
            b'E',
            b'B',
            b'P',
            ..,
        ] => Some(Kind::WebP),
        _ => None,
    }
}

/// A draft's name in the drafts folder: this window's process, a count, and the kind's ending.
pub(super) fn draft_name(process: u32, count: u32, kind: Kind) -> String {
    format!("{process}-{count}.{}", kind.extension())
}
/// The reader's rule for a draft's name: 1 to 80 of letters, digits, dot, underscore and hyphen,
/// beginning and ending with a letter or a digit.
#[cfg(test)]
pub(super) fn name_fits(name: &str) -> bool {
    let fine = |ch: char| ch.is_ascii_alphanumeric() || matches!(ch, '.' | '_' | '-');
    let ends = |ch: Option<char>| ch.is_some_and(|ch| ch.is_ascii_alphanumeric());
    (1..=80).contains(&name.len())
        && name.chars().all(fine)
        && ends(name.chars().next())
        && ends(name.chars().last())
}

/// Paths as they go into his words: each in quotes where it holds a space, one space between.
pub(super) fn quoted(paths: &[PathBuf]) -> String {
    let one = |path: &PathBuf| {
        let text = path.to_string_lossy();
        if text.contains(' ') {
            format!("\"{text}\"")
        } else {
            text.into_owned()
        }
    };
    paths.iter().map(one).collect::<Vec<_>>().join(" ")
}

/// What a paste or a drop brought, sorted: the files that are pictures, by their first bytes,
/// which are attached; and every other file or folder, whose path goes into his words.
#[derive(Debug, PartialEq, Default)]
pub(super) struct Sorted {
    pub pictures: Vec<(PathBuf, Kind)>,
    pub paths: Vec<PathBuf>,
}
pub(super) fn sorted(files: &[(PathBuf, Option<Kind>)]) -> Sorted {
    let mut out = Sorted::default();
    for (path, kind) in files {
        match kind {
            Some(kind) => out.pictures.push((path.clone(), *kind)),
            None => out.paths.push(path.clone()),
        }
    }
    out
}
/// How many of `more` pictures a message that has `held` already can still take, and whether
/// any is turned away: never more than eight, and the first eight stay.
pub(super) fn room_for(held: usize, more: usize) -> (usize, bool) {
    let taken = more.min(MOST.saturating_sub(held));
    (taken, taken < more)
}

/// The steps a picture over the limit is tried at, in order, until it fits: how much of its
/// width and height is kept, in the hundred, and the quality it is written at as a JPEG. The
/// first writes it again whole; then it is scaled down by steps.
pub(super) const STEPS: [(u32, u32); 7] = [
    (100, 88),
    (80, 85),
    (65, 85),
    (50, 82),
    (35, 80),
    (25, 78),
    (15, 75),
];
/// The size a picture has at a step, never less than one pixel either way.
pub(super) fn stepped([wide, tall]: [u32; 2], percent: u32) -> [u32; 2] {
    [(wide * percent / 100).max(1), (tall * percent / 100).max(1)]
}

/// One picture attached to a draft: its file in the drafts folder and its size in pixels.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(super) struct Attached {
    pub path: String,
    pub size: [u32; 2],
}
/// The pictures attached to each message box's draft, by job; home's under no key. They are
/// kept as his unsent words are: leave a job and come back, and they are there, in order.
#[derive(Default)]
pub(super) struct Kept {
    by_job: HashMap<String, Vec<Attached>>,
    /// Those that went with the message on its way, and whose draft they were.
    riding: Option<(String, Vec<Attached>)>,
}
impl Kept {
    pub(super) fn of(&self, job: &str) -> &[Attached] {
        self.by_job.get(job).map_or(&[], Vec::as_slice)
    }
    pub(super) fn add(&mut self, job: &str, more: Vec<Attached>) {
        if !more.is_empty() {
            self.by_job.entry(job.to_owned()).or_default().extend(more);
        }
    }
    /// Takes one away. Its file goes with it where it is a draft of this window, directly in
    /// the drafts folder; no other file is ever removed.
    pub(super) fn take_away(&mut self, job: &str, at: usize, drafts: &str) -> Option<Attached> {
        let held = self.by_job.get_mut(job).filter(|held| at < held.len())?;
        let gone = held.remove(at);
        if held.is_empty() {
            self.by_job.remove(job);
        }
        let path = Path::new(&gone.path);
        if !drafts.is_empty() && path.parent() == Some(Path::new(drafts)) {
            let _ = std::fs::remove_file(path);
        }
        Some(gone)
    }
    /// The pictures of a box leave it with the message they go with.
    pub(super) fn ride(&mut self, job: &str) -> &[Attached] {
        self.riding = self.by_job.remove(job).map(|held| (job.to_owned(), held));
        self.riding
            .as_ref()
            .map_or(&[], |(_, held)| held.as_slice())
    }
    /// The send was taken: they are the reader's, which removes each draft once it has kept
    /// it. Or it came to nothing: they are in their box again, before anything added since.
    pub(super) fn land(&mut self, taken: bool) {
        if let Some((job, held)) = self.riding.take().filter(|_| !taken) {
            self.by_job.entry(job).or_default().splice(0..0, held);
        }
    }
    /// Home's words became a job: what was attached to them went with them.
    pub(super) fn became_a_job(&mut self) {
        self.by_job.remove("");
    }
}

/// The send line's tail: each picture's path as hexadecimal digits, a space before each.
pub(super) fn tail(attached: &[Attached]) -> String {
    attached
        .iter()
        .filter_map(|one| crate::conversation::hex(&one.path))
        .map(|path| format!(" {path}"))
        .collect()
}

/// The thumbnails of a message's pictures, laid out in rows that wrap: each `tall` high with
/// its own shape kept, between a half and three times as wide as it is high; one whose size is
/// not known is a tile four to three. Each row is the pictures in it, with where each begins
/// and how wide it is.
pub(super) fn rows(
    sizes: &[[u32; 2]],
    wide: i32,
    tall: i32,
    gap: i32,
) -> Vec<Vec<(usize, i32, i32)>> {
    let mut rows: Vec<Vec<(usize, i32, i32)>> = Vec::new();
    let mut x = 0;
    for (at, &[w, h]) in sizes.iter().enumerate() {
        let across = if w == 0 || h == 0 {
            tall * 4 / 3
        } else {
            (tall as i64 * w as i64 / h as i64).clamp(tall as i64 / 2, tall as i64 * 3) as i32
        };
        let across = across.min(wide.max(tall / 2));
        if x > 0 && x + across > wide {
            x = 0;
        }
        if x == 0 {
            rows.push(Vec::new());
        }
        rows.last_mut().unwrap().push((at, x, across));
        x += across + gap;
    }
    rows
}

// Windows' own imaging, the flat way.
#[link(name = "gdiplus")]
unsafe extern "system" {
    fn GdiplusStartup(token: *mut usize, input: *const [usize; 4], output: *mut c_void) -> i32;
    fn GdipLoadImageFromFile(name: *const u16, image: *mut *mut c_void) -> i32;
    fn GdipCreateBitmapFromGdiDib(info: *const u8, bits: *const u8, image: *mut *mut c_void)
    -> i32;
    fn GdipCreateBitmapFromScan0(
        w: i32,
        h: i32,
        stride: i32,
        format: i32,
        bits: *const u8,
        image: *mut *mut c_void,
    ) -> i32;
    fn GdipGetImageGraphicsContext(image: *mut c_void, graphics: *mut *mut c_void) -> i32;
    fn GdipCreateFromHDC(dc: Handle, graphics: *mut *mut c_void) -> i32;
    fn GdipSetInterpolationMode(graphics: *mut c_void, mode: i32) -> i32;
    fn GdipDrawImageRectI(
        graphics: *mut c_void,
        image: *mut c_void,
        x: i32,
        y: i32,
        w: i32,
        h: i32,
    ) -> i32;
    fn GdipGraphicsClear(graphics: *mut c_void, colour: u32) -> i32;
    fn GdipDeleteGraphics(graphics: *mut c_void) -> i32;
    fn GdipDisposeImage(image: *mut c_void) -> i32;
    fn GdipGetImageWidth(image: *mut c_void, width: *mut u32) -> i32;
    fn GdipGetImageHeight(image: *mut c_void, height: *mut u32) -> i32;
    fn GdipSaveImageToFile(
        image: *mut c_void,
        name: *const u16,
        encoder: *const [u32; 4],
        params: *const c_void,
    ) -> i32;
}
use std::ffi::c_void;

/// One picture held in memory. It is let go when it is dropped.
pub(super) struct Image(*mut c_void);
impl Drop for Image {
    fn drop(&mut self) {
        unsafe { GdipDisposeImage(self.0) };
    }
}
/// A thumbnail by its file and the size it was made at; none where the file cannot be read.
type Thumbs = HashMap<(String, [i32; 2]), Option<Image>>;
thread_local! {
    static STARTED: Cell<bool> = const { Cell::new(false) };
    /// The thumbnails drawn so far, by their file and the size they were made at.
    static SMALL: RefCell<Thumbs> = RefCell::default();
    /// The picture that is open large, by its file.
    static LARGE: RefCell<Option<(String, Image)>> = const { RefCell::new(None) };
}
fn started() -> bool {
    if !STARTED.get() {
        let mut token = 0usize;
        let input = [1usize, 0, 0, 0];
        let done = unsafe { GdiplusStartup(&mut token, &input, std::ptr::null_mut()) } == 0;
        STARTED.set(done);
    }
    STARTED.get()
}
const PNG: [u32; 4] = [0x557cf406, 0x11d31a04, 0x0000739a, 0x2ef31ef8];
const JPEG: [u32; 4] = [0x557cf401, 0x11d31a04, 0x0000739a, 0x2ef31ef8];
const QUALITY: [u32; 4] = [0x1d5be4b5, 0x452dfa4a, 0xb35dd99c, 0xebe70551];

impl Image {
    /// Reads a picture from a file, into memory: the file is not held afterwards.
    pub(super) fn read(path: &Path) -> Option<Self> {
        if !started() {
            return None;
        }
        let name = wide(&path.to_string_lossy());
        let mut from_file = std::ptr::null_mut();
        if unsafe { GdipLoadImageFromFile(name.as_ptr(), &mut from_file) } != 0 {
            return None;
        }
        let held = Self(from_file);
        let size = held.size();
        // A copy of its pixels, so the file is free again once this returns.
        held.scaled([size[0] as i32, size[1] as i32])
    }
    /// A picture from the bitmap a program put on the clipboard: its header, then its pixels.
    pub(super) fn from_dib(dib: &[u8]) -> Option<Self> {
        if !started() || dib.len() < 40 {
            return None;
        }
        let word = |at: usize| u32::from_le_bytes([dib[at], dib[at + 1], dib[at + 2], dib[at + 3]]);
        let (header, bits, compression, used) = (
            word(0) as usize,
            u16::from_le_bytes([dib[14], dib[15]]),
            word(16),
            word(32),
        );
        // After the header come the colour masks or the palette, and then the pixels.
        let colours = match (bits, compression) {
            (16 | 32, 3) if header == 40 => 12,
            (1..=8, _) => {
                4 * if used > 0 {
                    used as usize
                } else {
                    1usize << bits
                }
            }
            _ => 0,
        };
        let pixels = header.checked_add(colours).filter(|&at| at < dib.len())?;
        let mut image = std::ptr::null_mut();
        let done =
            unsafe { GdipCreateBitmapFromGdiDib(dib.as_ptr(), dib[pixels..].as_ptr(), &mut image) };
        // Its pixels are the caller's: a copy outlives them.
        let held = (done == 0).then_some(Self(image))?;
        let size = held.size();
        held.scaled([size[0] as i32, size[1] as i32])
    }
    pub(super) fn size(&self) -> [u32; 2] {
        let (mut wide, mut tall) = (0, 0);
        unsafe {
            GdipGetImageWidth(self.0, &mut wide);
            GdipGetImageHeight(self.0, &mut tall);
        }
        [wide, tall]
    }
    /// The same picture at another size, drawn smoothly.
    pub(super) fn scaled(&self, [wide, tall]: [i32; 2]) -> Option<Self> {
        const ARGB: i32 = 0x0026_200a;
        let mut copy = std::ptr::null_mut();
        let mut graphics = std::ptr::null_mut();
        unsafe {
            if wide <= 0
                || tall <= 0
                || GdipCreateBitmapFromScan0(wide, tall, 0, ARGB, std::ptr::null(), &mut copy) != 0
            {
                return None;
            }
            let copy = Self(copy);
            if GdipGetImageGraphicsContext(copy.0, &mut graphics) != 0 {
                return None;
            }
            GdipSetInterpolationMode(graphics, 7);
            let drawn = GdipDrawImageRectI(graphics, self.0, 0, 0, wide, tall);
            GdipDeleteGraphics(graphics);
            (drawn == 0).then_some(copy)
        }
    }
    /// Writes it as a PNG, or as a JPEG of this quality on white.
    pub(super) fn save(&self, path: &Path, jpeg: Option<u32>) -> bool {
        let name = wide(&path.to_string_lossy());
        #[repr(C)]
        struct Params {
            count: u32,
            guid: [u32; 4],
            values: u32,
            kind: u32,
            value: *const u32,
        }
        unsafe {
            match jpeg {
                None => GdipSaveImageToFile(self.0, name.as_ptr(), &PNG, std::ptr::null()) == 0,
                Some(quality) => {
                    let params = Params {
                        count: 1,
                        guid: QUALITY,
                        values: 1,
                        kind: 4,
                        value: &quality,
                    };
                    let params = &params as *const Params as *const c_void;
                    GdipSaveImageToFile(self.0, name.as_ptr(), &JPEG, params) == 0
                }
            }
        }
    }
    /// Draws it into a rectangle of a canvas.
    pub(super) fn draw(&self, dc: Handle, [x, y, wide, tall]: [i32; 4]) {
        let mut graphics = std::ptr::null_mut();
        unsafe {
            if GdipCreateFromHDC(dc, &mut graphics) == 0 {
                GdipSetInterpolationMode(graphics, 7);
                GdipDrawImageRectI(graphics, self.0, x, y, wide, tall);
                GdipDeleteGraphics(graphics);
            }
        }
    }
    /// A copy on the window's ground, for a picture with see-through parts written as a JPEG.
    fn on_white(&self) -> Option<Self> {
        const RGB: i32 = 0x0002_1808;
        let [wide, tall] = self.size();
        let mut copy = std::ptr::null_mut();
        let mut graphics = std::ptr::null_mut();
        unsafe {
            if GdipCreateBitmapFromScan0(
                wide as i32,
                tall as i32,
                0,
                RGB,
                std::ptr::null(),
                &mut copy,
            ) != 0
            {
                return None;
            }
            let copy = Self(copy);
            if GdipGetImageGraphicsContext(copy.0, &mut graphics) != 0 {
                return None;
            }
            GdipGraphicsClear(graphics, 0xffff_ffff);
            let drawn = GdipDrawImageRectI(graphics, self.0, 0, 0, wide as i32, tall as i32);
            GdipDeleteGraphics(graphics);
            (drawn == 0).then_some(copy)
        }
    }
}

/// Makes a picture fit the limit: written again whole as a JPEG, then scaled down by steps,
/// into `to`, until its file is no larger than `limit`. True when one of the steps fits.
pub(super) fn fitted(image: &Image, to: &Path, limit: u64) -> bool {
    let size = image.size();
    for (percent, quality) in STEPS {
        let [wide, tall] = stepped(size, percent);
        let step = image
            .scaled([wide as i32, tall as i32])
            .and_then(|scaled| scaled.on_white());
        if step.is_some_and(|step| step.save(to, Some(quality)))
            && std::fs::metadata(to).is_ok_and(|file| file.len() <= limit)
        {
            return true;
        }
    }
    let _ = std::fs::remove_file(to);
    false
}

/// A file's first bytes, for telling what it is.
pub(super) fn first_bytes(path: &Path) -> Vec<u8> {
    use std::io::Read;
    let mut bytes = [0u8; 16];
    let read = std::fs::File::open(path)
        .and_then(|mut file| file.read(&mut bytes))
        .unwrap_or(0);
    bytes[..read].to_vec()
}

/// Draws a picture's thumbnail in a rectangle, cut to it from its middle; or, while its file
/// is not there or cannot be read, a quiet tile of that shape with the picture's size in it.
pub(super) fn draw_small(c: &paint::Canvas, area: [i32; 4], file: &str, size: [u32; 2]) {
    let k = paint::kit();
    let [_, _, wide, tall] = area;
    let drawn = !file.is_empty()
        && SMALL.with_borrow_mut(|small| {
            let made = small
                .entry((file.to_owned(), [wide, tall]))
                .or_insert_with(|| {
                    let image = Image::read(Path::new(file))?;
                    let [w, h] = image.size();
                    // As large as fills the rectangle; what stands over is cut away evenly.
                    let scale = (wide as f32 / w.max(1) as f32).max(tall as f32 / h.max(1) as f32);
                    let (sw, sh) = (
                        (w as f32 * scale).ceil() as i32,
                        (h as f32 * scale).ceil() as i32,
                    );
                    let whole = image.scaled([sw.max(1), sh.max(1)])?;
                    const ARGB: i32 = 0x0026_200a;
                    let mut cut = std::ptr::null_mut();
                    let mut graphics = std::ptr::null_mut();
                    unsafe {
                        if GdipCreateBitmapFromScan0(
                            wide,
                            tall,
                            0,
                            ARGB,
                            std::ptr::null(),
                            &mut cut,
                        ) != 0
                        {
                            return None;
                        }
                        let cut = Image(cut);
                        if GdipGetImageGraphicsContext(cut.0, &mut graphics) != 0 {
                            return None;
                        }
                        GdipDrawImageRectI(
                            graphics,
                            whole.0,
                            (wide - sw) / 2,
                            (tall - sh) / 2,
                            sw,
                            sh,
                        );
                        GdipDeleteGraphics(graphics);
                        Some(cut)
                    }
                });
            match made {
                Some(image) => {
                    image.draw(c.dc, area);
                    true
                }
                None => false,
            }
        });
    if drawn {
        c.rounded(area, 2, None, k.edge);
        return;
    }
    c.boxed(area, k.well, k.rule);
    if size != [0, 0] {
        let words = format!("{} × {}", size[0], size[1]);
        c.write(area, &words, paint::SMALL, k.quiet, paint::Align::Centre);
    }
}
/// Draws a picture large, fitted into a rectangle with its shape kept. False where its file
/// cannot be read.
pub(super) fn draw_large(c: &paint::Canvas, area: [i32; 4], file: &str) -> bool {
    LARGE.with_borrow_mut(|large| {
        if large.as_ref().is_none_or(|(held, _)| held != file) {
            *large = Image::read(Path::new(file)).map(|image| (file.to_owned(), image));
        }
        let Some((_, image)) = large.as_ref() else {
            return false;
        };
        let [w, h] = image.size();
        let [x, y, wide, tall] = area;
        let scale = (wide as f32 / w.max(1) as f32)
            .min(tall as f32 / h.max(1) as f32)
            .min(4.);
        let (sw, sh) = ((w as f32 * scale) as i32, (h as f32 * scale) as i32);
        image.draw(
            c.dc,
            [
                x + (wide - sw) / 2,
                y + (tall - sh) / 2,
                sw.max(1),
                sh.max(1),
            ],
        );
        true
    })
}
/// The large picture is let go when it is closed.
pub(super) fn close_large() {
    LARGE.set(None);
}
/// A thumbnail whose file went is forgotten, so memory holds only what is on show.
pub(super) fn forget(file: &str) {
    SMALL.with_borrow_mut(|small| small.retain(|(held, _), _| held != file));
}

/// What a paste brought, besides text: a bitmap, as its header and pixels, or copied files.
pub(super) enum Brought {
    Bitmap(Vec<u8>),
    Files(Vec<PathBuf>),
}
#[link(name = "user32")]
unsafe extern "system" {
    fn OpenClipboard(owner: Handle) -> i32;
    fn CloseClipboard() -> i32;
    fn GetClipboardData(format: u32) -> Handle;
    fn IsClipboardFormatAvailable(format: u32) -> i32;
}
#[link(name = "kernel32")]
unsafe extern "system" {
    fn GlobalLock(memory: Handle) -> *mut u16;
    fn GlobalUnlock(memory: Handle) -> i32;
    fn GlobalSize(memory: Handle) -> usize;
}
#[link(name = "shell32")]
unsafe extern "system" {
    fn DragQueryFileW(drop: Handle, index: u32, name: *mut u16, room: u32) -> u32;
    fn DragFinish(drop: Handle);
    pub(super) fn DragAcceptFiles(w: Handle, accept: i32);
}
const FILES: u32 = 15;
const DIB: u32 = 8;
const TEXT: [u32; 2] = [13, 1];
/// Whether a paste is the window's to take in, by the kinds that are on the clipboard. Copied
/// files always are. Otherwise text wins: a spreadsheet or a page puts a picture of what was
/// copied beside its words, and it is the words he pastes. Only a bitmap with no text beside
/// it becomes a picture.
pub(super) fn paste_is_ours(files: bool, text: bool, bitmap: bool) -> bool {
    files || bitmap && !text
}
/// The same, of the clipboard as it stands. It asks which kinds are there and reads nothing.
pub(super) fn clipboard_has_more_than_text() -> bool {
    let has = |kind: u32| unsafe { IsClipboardFormatAvailable(kind) != 0 };
    paste_is_ours(has(FILES), TEXT.into_iter().any(has), has(DIB))
}
/// Reads the clipboard: copied files, else a bitmap. This is the only place that reads it, and
/// it is called only when he pastes into the message box.
pub(super) fn from_clipboard(owner: Handle) -> Option<Brought> {
    unsafe {
        if OpenClipboard(owner) == 0 {
            return None;
        }
        let files = GetClipboardData(FILES);
        let brought = if files != 0 {
            Some(Brought::Files(dropped(files, false)))
        } else {
            let dib = GetClipboardData(DIB);
            let bytes = if dib == 0 {
                std::ptr::null()
            } else {
                GlobalLock(dib) as *const u8
            };
            (!bytes.is_null()).then(|| {
                let copy = std::slice::from_raw_parts(bytes, GlobalSize(dib)).to_vec();
                GlobalUnlock(dib);
                Brought::Bitmap(copy)
            })
        };
        CloseClipboard();
        brought
    }
}
/// The files of a drop, or of a copy in Explorer.
pub(super) fn dropped(drop: Handle, finish: bool) -> Vec<PathBuf> {
    use std::os::windows::ffi::OsStringExt;
    let mut files = Vec::new();
    unsafe {
        let count = DragQueryFileW(drop, u32::MAX, std::ptr::null_mut(), 0);
        for at in 0..count.min(256) {
            let mut name =
                vec![0u16; DragQueryFileW(drop, at, std::ptr::null_mut(), 0) as usize + 1];
            let taken = DragQueryFileW(drop, at, name.as_mut_ptr(), name.len() as u32) as usize;
            files.push(PathBuf::from(std::ffi::OsString::from_wide(&name[..taken])));
        }
        if finish {
            DragFinish(drop);
        }
    }
    files
}

#[repr(C)]
struct OpenFile {
    size: u32,
    owner: Handle,
    instance: Handle,
    filter: *const u16,
    custom: *mut u16,
    custom_max: u32,
    filter_index: u32,
    file: *mut u16,
    file_max: u32,
    title_file: *mut u16,
    title_max: u32,
    initial: *const u16,
    title: *const u16,
    flags: u32,
    offset: u16,
    extension: u16,
    default_extension: *const u16,
    data: isize,
    hook: usize,
    template: *const u16,
    reserved: usize,
    reserved_too: u32,
    flags_ex: u32,
}
#[link(name = "comdlg32")]
unsafe extern "system" {
    fn GetOpenFileNameW(open: *mut OpenFile) -> i32;
    fn CommDlgExtendedError() -> u32;
}
#[link(name = "kernel32")]
unsafe extern "system" {
    fn OutputDebugStringW(words: *const u16);
}
/// Windows' own file picker, for pictures, several at once. Empty when he closes it.
pub(super) fn choose(owner: Handle) -> Vec<PathBuf> {
    use std::os::windows::ffi::OsStringExt;
    const EXPLORER: u32 = 0x0008_0000;
    const SEVERAL: u32 = 0x200;
    const MUST_EXIST: u32 = 0x1800;
    const NO_CHANGE_DIR: u32 = 8;
    let filter: Vec<u16> = "Pictures\0*.png;*.jpg;*.jpeg;*.gif;*.webp\0All files\0*.*\0\0"
        .encode_utf16()
        .collect();
    let title = wide("Add pictures");
    let mut names = vec![0u16; 32_768];
    let mut open = OpenFile {
        size: size_of::<OpenFile>() as u32,
        owner,
        instance: 0,
        filter: filter.as_ptr(),
        custom: std::ptr::null_mut(),
        custom_max: 0,
        filter_index: 1,
        file: names.as_mut_ptr(),
        file_max: names.len() as u32,
        title_file: std::ptr::null_mut(),
        title_max: 0,
        initial: std::ptr::null(),
        title: title.as_ptr(),
        flags: EXPLORER | SEVERAL | MUST_EXIST | NO_CHANGE_DIR,
        offset: 0,
        extension: 0,
        default_extension: std::ptr::null(),
        data: 0,
        hook: 0,
        template: std::ptr::null(),
        reserved: 0,
        reserved_too: 0,
        flags_ex: 0,
    };
    if unsafe { GetOpenFileNameW(&mut open) } == 0 {
        // Closed without a choice, it says nothing. Not opened at all, it has a reason, which
        // a build made for looking into things writes down.
        let why = unsafe { CommDlgExtendedError() };
        if why != 0 && cfg!(debug_assertions) {
            // The window has no console: the words go to the error stream, for a run that
            // keeps it in a file, and to a debugger that listens.
            let words = format!("The file picker did not open: {why:#06x}");
            eprintln!("{words}");
            unsafe { OutputDebugStringW(wide(&words).as_ptr()) };
        }
        return Vec::new();
    }
    // One file: its whole path. Several: their folder, then each name, a nought between them.
    let parts: Vec<std::ffi::OsString> = names
        .split(|&unit| unit == 0)
        .take_while(|part| !part.is_empty())
        .map(std::ffi::OsString::from_wide)
        .collect();
    chosen(&parts)
}
/// The picker's answer as paths: one whole path, or a folder and the names in it.
pub(super) fn chosen(parts: &[std::ffi::OsString]) -> Vec<PathBuf> {
    match parts {
        [] => Vec::new(),
        [one] => vec![PathBuf::from(one)],
        [folder, names @ ..] => names
            .iter()
            .map(|name| Path::new(folder).join(name))
            .collect(),
    }
}

thread_local! {
    /// What is attached to the message box that shows, and which of them the keyboard is on.
    static STRIP: RefCell<Vec<Attached>> = const { RefCell::new(Vec::new()) };
    static RING: Cell<usize> = const { Cell::new(0) };
}
pub(super) fn strip(attached: Vec<Attached>) {
    STRIP.set(attached);
}
pub(super) fn ring(at: usize) {
    RING.set(at);
}
pub(super) fn ringed() -> usize {
    RING.get()
}
/// Where each attached picture stands in a strip this wide and high: squares side by side,
/// as large as the strip is high, and smaller where eight would not fit.
pub(super) fn squares(count: usize, wide: i32, tall: i32, gap: i32) -> Vec<[i32; 4]> {
    let count = count.min(MOST) as i32;
    if count == 0 {
        return Vec::new();
    }
    let side = tall
        .min((wide - gap * (MOST as i32 - 1)) / MOST as i32)
        .max(8);
    (0..count)
        .map(|i| [i * (side + gap), (tall - side) / 2, side, side])
        .collect()
}
/// The corner of a square where a press takes its picture away.
fn corner([x, y, side, _]: [i32; 4], reach: i32) -> [i32; 4] {
    let reach = reach.min(side);
    [x + side - reach, y, reach, reach]
}
/// Which attached picture is at a point of the strip, and whether the point is on its corner.
pub(super) fn strip_at(child: Handle, [px, py]: [i32; 2]) -> Option<(usize, bool)> {
    let dpi = unsafe { GetDpiForWindow(child) }.max(96) as i32;
    let mut r = Rect::default();
    unsafe { GetClientRect(child, &mut r) };
    let inside = |[x, y, w, h]: [i32; 4]| (x..x + w).contains(&px) && (y..y + h).contains(&py);
    let count = STRIP.with_borrow(Vec::len);
    squares(count, r.right, r.bottom, 6 * dpi / 96)
        .into_iter()
        .enumerate()
        .find(|(_, square)| inside(*square))
        .map(|(at, square)| (at, inside(corner(square, 22 * dpi / 96))))
}
/// Draws the attached pictures: each a small square with a cross in its corner to take it
/// away, and the keyboard's ring on one while the strip has the keyboard.
pub(super) fn draw_strip(c: &paint::Canvas, press: paint::Press) {
    let k = paint::kit();
    STRIP.with_borrow(|held| {
        let squares = squares(held.len(), c.w, c.h, c.px(6));
        for (at, (one, square)) in held.iter().zip(squares).enumerate() {
            draw_small(c, square, &one.path, one.size);
            // The cross stands on a dark patch, so it shows on any picture.
            let [x, y, side, _] = corner(square, c.px(18));
            c.boxed([x, y, side, side], k.well, k.edge);
            let (mid, arm) = ([x + side / 2, y + side / 2], c.px(4));
            for step in -arm..=arm {
                c.fill(
                    mid[0] + step,
                    mid[1] + step,
                    c.px(1).max(2),
                    c.px(1).max(2),
                    k.glyph,
                );
                c.fill(
                    mid[0] + step,
                    mid[1] - step,
                    c.px(1).max(2),
                    c.px(1).max(2),
                    k.glyph,
                );
            }
            if press.focused && at == RING.get().min(held.len() - 1) {
                c.focus(square);
            }
        }
    });
}
/// Draws the press that adds a picture: a plus in the kit's own lines.
pub(super) fn draw_add(c: &paint::Canvas, press: paint::Press) {
    let k = paint::kit();
    let area = c.full();
    if press.hot || press.pressed {
        c.boxed(area, if press.pressed { k.well } else { k.on }, k.edge_hi);
    }
    let ink = if press.hot || press.focused {
        k.ink
    } else {
        k.label
    };
    let (mid, arm, thick) = ([c.w / 2, c.h / 2], c.px(6), c.px(2).max(2));
    c.fill(mid[0] - arm, mid[1] - thick / 2, 2 * arm, thick, ink);
    c.fill(mid[0] - thick / 2, mid[1] - arm, thick, 2 * arm, ink);
    if press.focused {
        c.focus(area);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A bitmap as a program puts one on the clipboard: a header of forty bytes and then its
    /// pixels, four bytes each, from its last row up.
    fn dib(wide: u32, tall: u32) -> Vec<u8> {
        let mut dib = Vec::new();
        for field in [40, wide, tall] {
            dib.extend(field.to_le_bytes());
        }
        dib.extend([1, 0, 32, 0]);
        dib.extend([0u8; 24]);
        for y in 0..tall {
            for x in 0..wide {
                // Nothing flat: every pixel its own colour, so it does not pack to nothing.
                let v = (x * 7919 + y * 104_729 + x * y * 31) as u8;
                dib.extend([v, v.wrapping_mul(3), v.wrapping_mul(7), 255]);
            }
        }
        dib
    }
    fn folder(name: &str) -> PathBuf {
        let folder = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join("test-pictures")
            .join(name);
        std::fs::create_dir_all(&folder).unwrap();
        folder
    }

    #[test]
    fn each_of_the_four_kinds_is_known_by_its_first_bytes_and_nothing_else_is_a_picture() {
        assert_eq!(kind_of(b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR"), Some(Kind::Png));
        assert_eq!(kind_of(&[0xff, 0xd8, 0xff, 0xe0, 0, 16]), Some(Kind::Jpeg));
        assert_eq!(kind_of(b"GIF89a\x01\0"), Some(Kind::Gif));
        assert_eq!(kind_of(b"GIF87a\x01\0"), Some(Kind::Gif));
        assert_eq!(kind_of(b"RIFF\x24\0\0\0WEBPVP8 "), Some(Kind::WebP));
        // A name says nothing: these are not pictures, whatever they are called.
        for not in [
            &b"RIFF\x24\0\0\0WAVEfmt "[..],
            b"%PDF-1.7",
            b"plain words",
            b"",
            b"\x89PN",
        ] {
            assert_eq!(kind_of(not), None);
        }
        assert_eq!(
            [Kind::Png, Kind::Jpeg, Kind::Gif, Kind::WebP].map(Kind::extension),
            ["png", "jpg", "gif", "webp"]
        );
    }

    #[test]
    fn pictures_are_attached_and_every_other_file_gives_its_path_in_quotes_where_it_has_a_space() {
        let files = [
            (PathBuf::from(r"C:\shots\form wide.png"), Some(Kind::Png)),
            (PathBuf::from(r"C:\work\notes.md"), None),
            (PathBuf::from(r"C:\shots\phone.webp"), Some(Kind::WebP)),
            (PathBuf::from(r"C:\work\my drafts"), None),
        ];
        let sorted = sorted(&files);
        assert_eq!(
            sorted.pictures,
            [
                (PathBuf::from(r"C:\shots\form wide.png"), Kind::Png),
                (PathBuf::from(r"C:\shots\phone.webp"), Kind::WebP)
            ]
        );
        // As a terminal writes dropped files: one space between, quotes round a space.
        assert_eq!(
            quoted(&sorted.paths),
            r#"C:\work\notes.md "C:\work\my drafts""#
        );
        assert_eq!(quoted(&[]), "");
    }

    #[test]
    fn a_message_takes_eight_pictures_and_the_ninth_is_turned_away_while_the_first_eight_stay() {
        assert_eq!(room_for(0, 1), (1, false));
        assert_eq!(room_for(0, 8), (8, false));
        assert_eq!(room_for(7, 1), (1, false));
        // The ninth, alone or among several: none of what is held is given up for it.
        assert_eq!(room_for(8, 1), (0, true));
        assert_eq!(room_for(7, 3), (1, true));
        assert_eq!(room_for(0, 12), (8, true));
        assert_eq!(TOO_MANY, "A message takes 8 pictures at most.");
    }

    #[test]
    fn a_drafts_name_is_one_the_reader_takes_and_the_send_tail_is_its_path_in_hexadecimal() {
        for kind in [Kind::Png, Kind::Jpeg, Kind::Gif, Kind::WebP] {
            assert!(name_fits(&draft_name(4812, 1, kind)));
            assert!(name_fits(&draft_name(u32::MAX, u32::MAX, kind)));
        }
        assert_eq!(draft_name(4812, 2, Kind::Jpeg), "4812-2.jpg");
        assert!(!name_fits("-a.png") && !name_fits("a b.png") && !name_fits(""));
        let attached = |path: &str| Attached {
            path: path.to_owned(),
            size: [640, 360],
        };
        // The reader's own example: each path's bytes as lower-case digits, a space before.
        assert_eq!(tail(&[]), "");
        assert_eq!(tail(&[attached("C:\\a.png")]), " 433a5c612e706e67");
        assert_eq!(
            tail(&[attached("C:\\a.png"), attached("C:\\b.jpg")]),
            " 433a5c612e706e67 433a5c622e6a7067"
        );
    }

    #[test]
    fn a_copied_bitmap_becomes_a_png_the_reader_takes() {
        let image = Image::from_dib(&dib(40, 30)).expect("a bitmap in memory");
        assert_eq!(image.size(), [40, 30]);
        let to = folder("png").join(draft_name(1, 1, Kind::Png));
        assert!(image.save(&to, None));
        // What the reader checks: its first bytes, and that it is not over the limit.
        assert_eq!(kind_of(&first_bytes(&to)), Some(Kind::Png));
        assert!(std::fs::metadata(&to).unwrap().len() <= LIMIT);
        // It reads back as the same picture, and the file is not held afterwards.
        assert_eq!(Image::read(&to).unwrap().size(), [40, 30]);
        std::fs::remove_file(&to).unwrap();
        // Something that is no bitmap is none.
        assert!(Image::from_dib(&[0u8; 12]).is_none());
        assert!(
            Image::read(
                Path::new(env!("CARGO_MANIFEST_DIR"))
                    .join("Cargo.toml")
                    .as_path()
            )
            .is_none()
        );
    }

    #[test]
    fn a_picture_over_the_limit_is_written_again_and_then_scaled_down_by_steps_until_it_fits() {
        // The steps: first whole, then smaller each time, never to nothing.
        assert_eq!(STEPS[0].0, 100);
        assert!(STEPS.windows(2).all(|pair| pair[1].0 < pair[0].0));
        assert_eq!(stepped([4000, 3000], 50), [2000, 1500]);
        assert_eq!(stepped([3, 2], 15), [1, 1]);
        let image = Image::from_dib(&dib(240, 180)).unwrap();
        let whole = folder("fit").join("whole.png");
        assert!(image.save(&whole, None));
        let large = std::fs::metadata(&whole).unwrap().len();
        // A limit it is over as it stands, with room for it once it is smaller.
        let limit = large / 6;
        let to = folder("fit").join(draft_name(1, 2, Kind::Jpeg));
        assert!(fitted(&image, &to, limit));
        let made = std::fs::metadata(&to).unwrap().len();
        assert!(made <= limit, "{made} of {limit}");
        assert_eq!(kind_of(&first_bytes(&to)), Some(Kind::Jpeg));
        // It is the same picture, smaller or as large, in its own shape.
        let [wide, tall] = Image::read(&to).unwrap().size();
        assert!(wide <= 240 && tall <= 180 && wide * 3 == tall * 4);
        // Under no limit that even its smallest step is over, nothing is left behind.
        let none = folder("fit").join("none.jpg");
        assert!(!fitted(&image, &none, 16));
        assert!(!none.exists());
        for file in [whole, to] {
            std::fs::remove_file(file).unwrap();
        }
    }

    #[test]
    fn a_messages_pictures_stand_in_rows_that_wrap_each_in_its_own_shape() {
        let (wide, tall, phone, unknown) = ([640, 360], [270, 585], [360, 780], [0, 0]);
        // A wide one and a tall one side by side: both as high, each as wide as its shape.
        let rows = rows(&[wide, tall], 600, 96, 8);
        assert_eq!(rows, [vec![(0, 0, 170), (1, 178, 48)]]);
        // Eight of them wrap where the column ends, in their order.
        let many = super::rows(&[wide; 8], 600, 96, 8);
        assert_eq!(many.iter().map(Vec::len).collect::<Vec<_>>(), [3, 3, 2]);
        assert_eq!(
            many.concat().iter().map(|one| one.0).collect::<Vec<_>>(),
            [0, 1, 2, 3, 4, 5, 6, 7]
        );
        assert!(
            many.iter()
                .flatten()
                .all(|&(_, x, across)| x + across <= 600)
        );
        // One whose size is not known is a tile four to three; a very tall one is not a sliver.
        assert_eq!(
            super::rows(&[unknown, phone], 600, 96, 8),
            [vec![(0, 0, 128), (1, 136, 48)]]
        );
        // In a column narrower than one picture it is as wide as the column.
        assert_eq!(super::rows(&[[2000, 500]], 200, 96, 8), [vec![(0, 0, 200)]]);
        assert!(super::rows(&[], 600, 96, 8).is_empty());
    }

    #[test]
    fn the_attached_pictures_are_squares_side_by_side_and_eight_always_fit() {
        assert!(squares(0, 600, 60, 6).is_empty());
        assert_eq!(squares(1, 600, 60, 6), [[0, 0, 60, 60]]);
        for wide in [1260, 760, 500, 380, 300] {
            let all = squares(8, wide, 60, 6);
            assert_eq!(all.len(), 8);
            // All of one size, in a row, none past the strip's end, one clear of the next.
            assert!(
                all.iter()
                    .all(|one| one[2] == all[0][2] && one[3] == one[2])
            );
            assert!(
                all.last().is_some_and(|last| last[0] + last[2] <= wide),
                "{wide}"
            );
            assert!(
                all.windows(2)
                    .all(|pair| pair[0][0] + pair[0][2] < pair[1][0])
            );
        }
        // A ninth is never laid out.
        assert_eq!(squares(9, 1260, 60, 6).len(), 8);
        // The corner that takes a picture away lies inside its square.
        let [x, y, wide, tall] = corner([100, 4, 60, 60], 22);
        assert!(x >= 100 && x + wide == 160 && y == 4 && tall == 22);
    }

    #[test]
    #[cfg(target_pointer_width = "64")]
    fn the_file_pickers_structure_is_the_size_windows_knows() {
        // `GetOpenFileNameW` refuses a structure of any other size and opens nothing.
        assert_eq!(size_of::<OpenFile>(), 152);
        assert_eq!(std::mem::offset_of!(OpenFile, flags_ex), 148);
    }

    #[test]
    fn copied_files_are_the_windows_text_wins_over_a_picture_of_it_and_a_bare_bitmap_is_a_picture()
    {
        // files, text, bitmap
        assert!(paste_is_ours(true, false, false));
        assert!(paste_is_ours(true, true, true));
        // A few cells or a paragraph: their words, though a picture of them lies beside.
        assert!(!paste_is_ours(false, true, true));
        assert!(!paste_is_ours(false, true, false));
        // A screenshot: only a bitmap.
        assert!(paste_is_ours(false, false, true));
        assert!(!paste_is_ours(false, false, false));
    }

    #[test]
    fn the_files_of_a_drop_come_back_whole_with_a_space_and_a_letter_outside_ascii() {
        #[link(name = "kernel32")]
        unsafe extern "system" {
            fn GlobalAlloc(flags: u32, bytes: usize) -> Handle;
            fn GlobalFree(memory: Handle) -> Handle;
        }
        let paths = [r"C:\shots\form wide.png", r"C:\Bilder\Gärtnerei.jpg"];
        // What Explorer hands over: where the names begin, a point, two flags, and then the
        // names, each ended by a nought and the list by one more.
        let mut block: Vec<u8> = Vec::new();
        for field in [20u32, 0, 0, 0, 1] {
            block.extend(field.to_le_bytes());
        }
        for path in paths {
            for unit in path.encode_utf16().chain([0]) {
                block.extend(unit.to_le_bytes());
            }
        }
        block.extend([0, 0]);
        let files = unsafe {
            let memory = GlobalAlloc(2, block.len());
            assert!(memory != 0);
            let to = GlobalLock(memory) as *mut u8;
            std::ptr::copy_nonoverlapping(block.as_ptr(), to, block.len());
            GlobalUnlock(memory);
            let files = dropped(memory, false);
            GlobalFree(memory);
            files
        };
        assert_eq!(files, paths.map(PathBuf::from));
    }

    #[test]
    fn pictures_stay_with_their_draft_and_only_what_is_taken_away_loses_its_file() {
        let drafts = folder("kept");
        let saved = |name: &str| {
            let path = drafts.join(name);
            std::fs::write(&path, b"\x89PNG\r\n\x1a\n").unwrap();
            Attached {
                path: path.to_string_lossy().into_owned(),
                size: [4, 3],
            }
        };
        let here = drafts.to_string_lossy().into_owned();
        let on_disk = |held: &Attached| Path::new(&held.path).exists();
        let [one, two, three] = ["1-1.png", "1-2.png", "1-3.png"].map(saved);
        let mut kept = Kept::default();
        // Two in a job's box. He opens another job, which has one of its own, and comes back:
        // both are there, in order, with their files. Home's box has none of them.
        kept.add("garden", vec![one.clone(), two.clone()]);
        kept.add("notes", vec![three.clone()]);
        assert_eq!(kept.of("notes"), std::slice::from_ref(&three));
        assert_eq!(kept.of("garden"), [one.clone(), two.clone()]);
        assert!(kept.of("").is_empty());
        assert!(kept.of("garden").iter().all(on_disk));
        // He sends. The line names both files in order, for the reader, which is the one that
        // takes a draft's file away once the engine has the picture (`pictures.test.ts`); the
        // box is empty at once, and the other job's is as it was.
        let hex = |held: &Attached| crate::conversation::hex(&held.path).unwrap();
        let line = tail(kept.of("garden"));
        assert_eq!(line, format!(" {} {}", hex(&one), hex(&two)));
        assert_eq!(kept.ride("garden"), [one.clone(), two.clone()]);
        assert!(kept.of("garden").is_empty());
        assert_eq!(kept.of("notes"), std::slice::from_ref(&three));
        // Refused, they are in the box again, before one attached meanwhile, files and all.
        let four = saved("1-4.png");
        kept.add("garden", vec![four.clone()]);
        kept.land(false);
        assert_eq!(kept.of("garden"), [one.clone(), two.clone(), four.clone()]);
        assert!(kept.of("garden").iter().all(on_disk));
        // Taken, they are gone from the box for good; nothing comes back later.
        kept.ride("garden");
        kept.land(true);
        assert!(kept.of("garden").is_empty());
        kept.land(false);
        assert!(kept.of("garden").is_empty());
        // One is taken away: it leaves the box and its file goes; no other file does.
        kept.add("garden", vec![one.clone(), two.clone()]);
        assert_eq!(kept.take_away("garden", 0, &here), Some(one.clone()));
        assert_eq!(kept.of("garden"), std::slice::from_ref(&two));
        assert!(!on_disk(&one));
        assert!(on_disk(&two) && on_disk(&three) && on_disk(&four));
        assert_eq!(kept.take_away("garden", 5, &here), None);
        assert_eq!(kept.take_away("nowhere", 0, &here), None);
        // A file that is no draft of this window is let go and never removed.
        let elsewhere = folder("kept-elsewhere").join("his.png");
        std::fs::write(&elsewhere, b"his").unwrap();
        let his = Attached {
            path: elsewhere.to_string_lossy().into_owned(),
            size: [1, 1],
        };
        kept.add("", vec![his]);
        assert!(kept.take_away("", 0, &here).is_some());
        assert!(kept.of("").is_empty());
        assert!(elsewhere.exists());
        // Home's words became a job: what was attached went with them.
        kept.add("", vec![three.clone()]);
        kept.became_a_job();
        assert!(kept.of("").is_empty());
        for file in [two, three, four] {
            let _ = std::fs::remove_file(file.path);
        }
        let _ = std::fs::remove_file(elsewhere);
    }

    #[test]
    fn the_pickers_answer_is_one_path_or_a_folder_and_the_names_in_it() {
        use std::ffi::OsString;
        let parts = |parts: &[&str]| parts.iter().map(OsString::from).collect::<Vec<_>>();
        assert!(chosen(&[]).is_empty());
        assert_eq!(
            chosen(&parts(&[r"C:\shots\a.png"])),
            [PathBuf::from(r"C:\shots\a.png")]
        );
        assert_eq!(
            chosen(&parts(&[r"C:\shots", "a.png", "b b.jpg"])),
            [
                PathBuf::from(r"C:\shots\a.png"),
                PathBuf::from(r"C:\shots\b b.jpg")
            ]
        );
    }
}
