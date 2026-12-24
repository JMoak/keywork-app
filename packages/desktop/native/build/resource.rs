//! What Windows shows of the program outside its window: its icon and its name. Written as the
//! compiled resource file the linker takes, so the build needs no resource compiler.

type Rgb = [u8; 3];

/// The house of the title bar, one number for each row, with its door.
const HOUSE: [u16; 11] = [96, 240, 504, 1020, 2046, 4095, 2046, 2046, 2046, 2046, 2046];
const DOOR: [u16; 11] = [0, 0, 0, 0, 0, 0, 0, 96, 240, 240, 240];
const HOUSE_WIDTH: usize = 12;
/// The sizes the house stands in by whole steps of its pixels; Windows takes the rest from them.
const SIDES: [usize; 6] = [16, 32, 48, 64, 128, 256];

/// The colours of the icon: the night it stands in, the house, and the light in its door.
pub struct Colours {
    pub night: Rgb,
    pub house: Rgb,
    pub light: Rgb,
}

/// The icon and the names, ready for the linker.
pub fn file(colours: &Colours, version: &str) -> Vec<u8> {
    const ICON: u16 = 3;
    const ICONS: u16 = 14;
    const VERSION: u16 = 16;
    let mut out = Vec::new();
    // A resource file opens with an empty entry that marks it as one.
    entry(&mut out, 0, 0, &[]);
    let mut index = words(&[0, 1, SIDES.len() as u16]);
    for (at, &side) in SIDES.iter().enumerate() {
        let picture = picture(side, colours);
        let id = at as u16 + 1;
        // 256 is written as 0.
        index.extend([side as u8, side as u8, 0, 0]);
        index.extend(words(&[1, 32]));
        index.extend((picture.len() as u32).to_le_bytes());
        index.extend(words(&[id]));
        entry(&mut out, ICON, id, &picture);
    }
    entry(&mut out, ICONS, 1, &index);
    entry(&mut out, VERSION, 1, &names(version));
    out
}

fn words(all: &[u16]) -> Vec<u8> {
    all.iter().flat_map(|word| word.to_le_bytes()).collect()
}

fn pad(out: &mut Vec<u8>) {
    out.resize(out.len().next_multiple_of(4), 0);
}

fn entry(out: &mut Vec<u8>, kind: u16, name: u16, data: &[u8]) {
    const HEADER: u32 = 32;
    const ENGLISH: u16 = 0x0409;
    out.extend((data.len() as u32).to_le_bytes());
    out.extend(HEADER.to_le_bytes());
    out.extend(words(&[0xffff, kind, 0xffff, name]));
    out.extend(0u32.to_le_bytes());
    out.extend(words(&[0, if kind == 0 { 0 } else { ENGLISH }]));
    out.extend([0; 8]);
    out.extend(data);
    pad(out);
}

/// One size of the icon: a square of night with stepped corners, the house on it in whole pixels.
fn picture(side: usize, colours: &Colours) -> Vec<u8> {
    let step = side / 16;
    let [left, top] = [
        (side - HOUSE_WIDTH * step) / 2,
        (side - HOUSE.len() * step) / 2,
    ];
    let holds = |rows: &[u16; 11], x: usize, y: usize| {
        let (Some(x), Some(y)) = (x.checked_sub(left), y.checked_sub(top)) else {
            return false;
        };
        let (x, y) = (x / step, y / step);
        x < HOUSE_WIDTH
            && rows
                .get(y)
                .is_some_and(|row| row >> (HOUSE_WIDTH - 1 - x) & 1 == 1)
    };
    let corner = |x: usize, y: usize| {
        let from = |n: usize| (n / step).min((side - 1 - n) / step);
        from(x) + from(y) < 2
    };
    let mut out = Vec::new();
    // A bitmap header whose height counts the picture and the mask under it.
    out.extend(40u32.to_le_bytes());
    out.extend((side as u32).to_le_bytes());
    out.extend((side as u32 * 2).to_le_bytes());
    out.extend(words(&[1, 32]));
    out.extend([0; 24]);
    for y in (0..side).rev() {
        for x in 0..side {
            let [r, g, b] = if corner(x, y) {
                out.extend([0; 4]);
                continue;
            } else if holds(&DOOR, x, y) {
                colours.light
            } else if holds(&HOUSE, x, y) {
                colours.house
            } else {
                colours.night
            };
            out.extend([b, g, r, 255]);
        }
    }
    out.extend(vec![0u8; side.div_ceil(32) * 4 * side]);
    out
}

/// The version and the names Windows shows for the program.
fn names(version: &str) -> Vec<u8> {
    let mut parts = version
        .split(|c: char| !c.is_ascii_digit())
        .map(|part| part.parse().unwrap_or(0u16));
    let mut next = || parts.next().unwrap_or(0);
    let [major, minor, patch] = [next(), next(), next()];
    let mut fixed = Vec::new();
    let number = [
        u32::from(major) << 16 | u32::from(minor),
        u32::from(patch) << 16,
    ];
    for word in [
        0xfeef_04bd,
        0x0001_0000,
        number[0],
        number[1],
        number[0],
        number[1],
        0x3f,
        0,
        0x0004_0004,
        1,
        0,
        0,
        0,
    ] {
        fixed.extend(u32::to_le_bytes(word));
    }
    let strings: Vec<_> = [
        ("FileDescription", "Stead Native"),
        ("ProductName", "Stead"),
        ("OriginalFilename", "Stead Native.exe"),
        ("FileVersion", version),
        ("ProductVersion", version),
    ]
    .iter()
    .map(|(name, value)| {
        let value: Vec<u16> = value.encode_utf16().chain([0]).collect();
        block(name, value.len() as u16, 1, &words(&value), &[])
    })
    .collect();
    let table = block("040904b0", 0, 1, &[], &strings);
    let language = block("Translation", 4, 0, &words(&[0x0409, 0x04b0]), &[]);
    let inner = [
        block("StringFileInfo", 0, 1, &[], &[table]),
        block("VarFileInfo", 0, 1, &[], &[language]),
    ];
    block("VS_VERSION_INFO", fixed.len() as u16, 0, &fixed, &inner)
}

/// One block of the version's tree: its length, its value's, its kind, its key, and what it holds.
fn block(key: &str, length: u16, kind: u16, value: &[u8], inner: &[Vec<u8>]) -> Vec<u8> {
    let mut out = words(&[0, length, kind]);
    out.extend(words(&key.encode_utf16().chain([0]).collect::<Vec<_>>()));
    pad(&mut out);
    out.extend(value);
    for each in inner {
        pad(&mut out);
        out.extend(each);
    }
    let whole = (out.len() as u16).to_le_bytes();
    out[..2].copy_from_slice(&whole);
    out
}
