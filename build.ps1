param([switch]$Distribution)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
node assets.mjs
if ($LASTEXITCODE -ne 0) { throw 'Frontend build failed' }
$version = '1.0.4402.50'
$archive = '.temp/wv.zip'
New-Item -ItemType Directory -Force -Path .temp | Out-Null
if (!(Test-Path $archive)) {
    Invoke-WebRequest -UseBasicParsing "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/microsoft.web.webview2.$version.nupkg" -OutFile $archive
}
if ((Get-FileHash $archive).Hash -ne 'CE932A5FC2E49A050839434EEC3D31F8FF0B7CB8E2FFCC79CB541B256F4B1F2B') { throw 'WebView2 package mismatch' }
Expand-Archive $archive -DestinationPath .temp/wv -Force
if ($Distribution) { $output = '.temp/binary' } else { $output = '.' }
New-Item -ItemType Directory -Force -Path $output | Out-Null
$output = (Resolve-Path $output).Path
Copy-Item .temp/wv/lib/net462/Microsoft.Web.WebView2.Core.dll, .temp/wv/lib/net462/Microsoft.Web.WebView2.WinForms.dll, .temp/wv/runtimes/win-x64/native/WebView2Loader.dll $output
Copy-Item .temp/wv/LICENSE.txt dist/WebView2-LICENSE.txt
$versionNumber = (Get-Content -Raw package.json | ConvertFrom-Json).version
if ($versionNumber -notmatch '^\d+\.\d+\.\d+$') { throw "Invalid version" }
Set-Content .temp/Version.cs -Encoding ASCII -Value "[assembly: System.Reflection.AssemblyVersion(`"$versionNumber.0`")]"
$defines = if ($Distribution) { "/define:DISTRIBUTION" } else { "/define:LOCAL" }
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /platform:x64 /win32icon:dist/Vona.ico $defines "/out:$output/Vona.exe" /reference:System.Drawing.dll /reference:System.Windows.Forms.dll "/reference:$output/Microsoft.Web.WebView2.Core.dll" "/reference:$output/Microsoft.Web.WebView2.WinForms.dll" Launcher.cs "$PSScriptRoot\.temp\Version.cs"
if ($LASTEXITCODE -ne 0) { throw 'Launcher build failed' }
