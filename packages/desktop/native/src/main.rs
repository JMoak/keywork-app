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
    let sample_request =
        matches!(args,[sample,request] if sample=="--sample" && request=="--request");
    let busy = matches!(args,[sample,flag] if sample=="--sample" && flag=="--busy");
    let folder = match args {
        [] => None,
        _ if sample_request || busy => None,
        [sample] if sample == "--sample" => None,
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
    if let Err(message) = win32::run(folder, check, sample_request, busy) {
        if check {
            eprintln!("{message}");
        } else {
            win32::error(message);
        }
        std::process::exit(1);
    }
}
