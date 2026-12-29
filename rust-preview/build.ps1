param([switch]$Smoke)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
# Use an existing developer shell, or discover the local MSVC and Windows SDK.
if (!(Get-Command link.exe -ErrorAction SilentlyContinue) -or !$env:LIB) {
    $finder = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
    $vs = & $finder -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
    if (!$vs) { throw 'MSVC Build Tools x64 not found' }
    $vc = (Get-ChildItem "$vs\VC\Tools\MSVC" -Directory | Sort-Object Name -Descending | Select-Object -First 1).FullName
    $sdk = "${env:ProgramFiles(x86)}\Windows Kits\10"
    $lib = Get-ChildItem "$sdk\Lib" -Directory -ErrorAction SilentlyContinue | Where-Object {Test-Path "$($_.FullName)\um\x64\kernel32.lib"} | Sort-Object Name -Descending | Select-Object -First 1
    if ($lib) {
        $version = $lib.Name
        $libs = $lib.FullName
    } elseif ($env:VONA_SDK_LIB -and (Test-Path "$env:VONA_SDK_LIB\um\x64\kernel32.lib")) {
        $sdk = $env:VONA_SDK_LIB
        $version = "10.0.26100.0"
        $libs = $sdk
    } elseif (Test-Path '.temp\sdk\c\um\x64\kernel32.lib') {
        $sdk = (Resolve-Path '.temp\sdk\c').Path
        $version = '10.0.26100.0'
        $libs = $sdk
    } else { throw 'Install Windows SDK with Visual Studio Build Tools' }
    $env:LIB = "$vc\lib\x64;$libs\um\x64;$libs\ucrt\x64"
    $env:INCLUDE = "$vc\include;$sdk\Include\$version\um;$sdk\Include\$version\shared;$sdk\Include\$version\ucrt"
    $env:PATH = "$vc\bin\Hostx64\x64;$sdk\bin\$version\x64;$env:PATH"
}
if (!(Test-Path 'dist/app.js')) { throw 'Run npm ci and npm run build in the project root first' }
$common = @('--manifest-path','rust-preview/Cargo.toml','--release','--locked','--target-dir','target')
cargo test @common
if ($LASTEXITCODE) { throw 'Rust tests failed' }
if ($Smoke) {
    cargo run @common --features smoke
    if ($LASTEXITCODE) { throw 'Native smoke test failed' }
} else {
    cargo build @common
    if ($LASTEXITCODE) { throw 'Rust build failed' }
    New-Item -ItemType Directory -Force release | Out-Null
    Copy-Item target/release/vona-rust.exe release/Vona-Rust-Preview.exe
}
