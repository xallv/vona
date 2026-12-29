Unicode true
!include "MUI2.nsh"
!include "x64.nsh"
!include "WinVer.nsh"
!define APPKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Vona Rust Preview"
!define WVKEY "Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
Name "Vona Rust Preview"
OutFile "${OUTPUT}"
RequestExecutionLevel user
InstallDir "$LOCALAPPDATA\Programs\Vona Rust Preview"
SetCompressor /SOLID zlib
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "Vona Rust Preview"
VIAddVersionKey "FileDescription" "Vona Rust Preview Setup"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "Vona Rust Preview contributors"
!define MUI_ICON "..\dist\Vona.ico"
!define MUI_UNICON "..\dist\Vona.ico"
!define MUI_ABORTWARNING
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\Vona-Rust-Preview.exe"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Russian"



Function .onInit
  ${IfNot} ${RunningX64}
  ${OrIfNot} ${AtLeastWin10}
    MessageBox MB_ICONSTOP "Нужна Windows 10 или новее, 64-разрядная версия." /SD IDOK
    Abort
  ${EndIf}

FunctionEnd



Function WebView
  ReadRegStr $0 HKLM "${WVKEY}" "pv"
  ${If} $0 == ""
  ${OrIf} $0 == "0.0.0.0"
    ReadRegStr $0 HKCU "${WVKEY}" "pv"
  ${EndIf}
FunctionEnd

Section "Vona Rust Preview ${VERSION}" Main
  SectionIn RO
  Call WebView
  ${If} $0 == ""
  ${OrIf} $0 == "0.0.0.0"
    InitPluginsDir
    SetOutPath "$PLUGINSDIR"
    File "..\.temp\WebView2Setup.exe"
    DetailPrint "Установка Microsoft Edge WebView2 Runtime…"
    ExecWait '"$PLUGINSDIR\WebView2Setup.exe" /silent /install' $1
    Call WebView
    ${If} $0 == ""
    ${OrIf} $0 == "0.0.0.0"
      MessageBox MB_ICONSTOP "Не удалось установить WebView2. Проверь подключение к интернету." /SD IDOK
      Abort
    ${EndIf}
  ${EndIf}
  SetOutPath "$INSTDIR"
  File "..\release\Vona-Rust-Preview.exe"
  File "${WORK}\Notices.txt"
  SetOutPath "$INSTDIR"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$SMPROGRAMS\Vona Rust Preview.lnk" "$INSTDIR\Vona-Rust-Preview.exe"
  WriteRegStr HKCU "${APPKEY}" "DisplayName" "Vona Rust Preview"
  WriteRegStr HKCU "${APPKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${APPKEY}" "DisplayIcon" "$INSTDIR\Vona-Rust-Preview.exe"
  WriteRegStr HKCU "${APPKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${APPKEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${APPKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${APPKEY}" "NoRepair" 1
SectionEnd

Section /o "Ярлык на рабочем столе" Desktop
  CreateShortcut "$DESKTOP\Vona Rust Preview.lnk" "$INSTDIR\Vona-Rust-Preview.exe"
  WriteRegDWORD HKCU "${APPKEY}" "DesktopShortcut" 1
SectionEnd

Section "Uninstall"
  ReadRegDWORD $0 HKCU "${APPKEY}" "DesktopShortcut"
  ${If} $0 == 1
    Delete "$DESKTOP\Vona Rust Preview.lnk"
  ${EndIf}
  Delete "$SMPROGRAMS\Vona Rust Preview.lnk"
  DeleteRegKey HKCU "${APPKEY}"
  Delete "$INSTDIR\Vona-Rust-Preview.exe"
  Delete "$INSTDIR\Notices.txt"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
