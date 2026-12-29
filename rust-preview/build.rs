use std::{env, fs, path::PathBuf, process::Command};
fn main() {
    println!("cargo:rerun-if-changed=../dist/Vona.ico");
    let out = PathBuf::from(env::var_os("OUT_DIR").unwrap());
    fs::write(out.join("icon.rc"), "1 ICON \"../dist/Vona.ico\"").unwrap();
    let res = out.join("vona.res");
    assert!(
        Command::new("rc.exe")
            .args(["/nologo", "/fo"])
            .arg(&res)
            .arg(out.join("icon.rc"))
            .status()
            .expect("Windows SDK rc.exe")
            .success()
    );
    println!("cargo:rustc-link-arg={}", res.display());
}
