#![cfg_attr(windows, windows_subsystem = "windows")]
#![deny(unsafe_op_in_unsafe_fn)]
#[cfg(any(windows, test))]
mod blocks;
#[cfg(any(windows, test))]
mod conversation;
#[cfg(any(windows, test))]
mod model;
#[cfg(windows)]
mod verify;
#[cfg(windows)]
mod win32;

#[cfg(not(windows))]
fn main() {
    eprintln!("The native Stead preview currently requires Windows x64.");
    std::process::exit(1);
}

#[cfg(windows)]
fn main() {
    let args: Vec<_> = std::env::args_os().skip(1).collect();
    let check = args.first().is_some_and(|arg| arg == "--check");
    let args = if check { &args[1..] } else { &args[..] };
    // The samples: a quiet day, one with a question and a request, a crowded one, a first one, and
    // the first minute from one of its cards on, and one whose engine goes away and comes back. One
    // may stand at a screen's scale other than this
    // screen's.
    let (sample, scale) = match args {
        [flag, rest @ ..] if flag == "--sample" => {
            let words: Vec<_> = rest.iter().filter_map(|word| word.to_str()).collect();
            let (kind, scale) = match words[..] {
                [.., "--scale", percent] => (
                    &words[..words.len() - 2],
                    percent.parse().ok().filter(|n| (100..=400).contains(n)),
                ),
                _ => (&words[..], None),
            };
            let sample = match kind {
                [] => Some(win32::Sample::Quiet),
                ["--request"] => Some(win32::Sample::Request),
                ["--busy"] => Some(win32::Sample::Busy),
                ["--empty"] => Some(win32::Sample::Empty),
                ["--away"] => Some(win32::Sample::Away),
                ["--first", card] => win32::FIRST
                    .into_iter()
                    .find(|&known| known == *card)
                    .map(win32::Sample::First),
                _ => None,
            };
            (sample, scale)
        }
        _ => (None, None),
    };
    let last = args.is_empty() && !check;
    let folder = match args {
        [] => None,
        _ if sample.is_some() => None,
        [flag, path] if flag == "--workspace" && std::path::Path::new(path).is_absolute() => {
            Some(path.as_os_str())
        }
        _ => {
            if !check {
                win32::error("Use --sample or --workspace followed by an absolute folder path.");
            }
            std::process::exit(2);
        }
    };
    if let Err(message) = win32::run(folder, last, check, sample.unwrap_or_default(), scale) {
        if check {
            eprintln!("{message}");
        } else {
            win32::error(message);
        }
        std::process::exit(1);
    }
}
