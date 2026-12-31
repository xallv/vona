# Vona

вайбкод плеер для soundcloud и яндекс музыки

## Rust Preview 0.1.2

В настройках можно включить HyperGlass. Эффект вдохновлён [RustyFiles](https://github.com/gelenmedya/rustyfiles) и преломляет фон внутри окна средствами WebView2. Выбор из предыдущей версии сохраняется.

Выбери «Везде» или «Только плеер» и открой «Настроить стекло». Размытие, затемнение, преломление, насыщенность и плотность панелей меняются сразу. Сброс возвращает значения RustyFiles и сохраняет выбранный режим.

В разделе Discord Rich Presence отображается ответ настольного клиента. Если Discord не отвечает, Vona повторит подключение через 12 секунд. Можно нажать «Повторить сейчас». Если проблема повторяется, полностью закрой Discord через значок в трее и запусти снова.

При ошибке, преждевременном завершении или 18 секундах без прогресса Vona показывает причину и через 2,5 секунды переходит к следующей записи. Если все записи недоступны, очередь остановится. В настройках можно отключить автопропуск, посмотреть последние 40 ошибок и очистить локальный журнал.

После запуска трека Vona запрашивает у Windows медиаклавиши паузы, следующего и предыдущего трека до закрытия приложения. Если клавиша занята другой программой, в фоне она может не сработать.

## Сборка Vona Rust Preview

Для сборки под Windows 10 или 11 x64 установи

- [Node.js 24 x64](https://nodejs.org/) с npm
- [Rust](https://rustup.rs/) со стабильным набором инструментов `x86_64-pc-windows-msvc`
- [Visual Studio Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) с компонентами «Разработка классических приложений на C++», MSVC x64 и Windows 10 или 11 SDK

Для первой сборки нужен интернет. Закрой Vona Rust Preview и открой PowerShell в корне проекта.

### Установщик и переносимая версия

```powershell
npm.cmd ci
npm.cmd run release:rust
```

Сценарий собирает интерфейс, запускает тесты Rust и создаёт установщик с помощью NSIS. NSIS и загрузчик WebView2 скачиваются автоматически. Версия берётся из `rust-preview/Cargo.toml`.

В папке `release` появятся три файла

- `Vona-Rust-<версия>-Setup-x64.exe` — установщик для текущего пользователя
- `Vona-Rust-Preview.exe` — переносимый плеер
- `Vona-Rust-<версия>-SHA256SUMS.txt` — контрольные суммы SHA-256 обоих EXE

### Быстрая сборка без установщика

```powershell
npm.cmd ci
npm.cmd run build
.\rust-preview\build.ps1
.\release\Vona-Rust-Preview.exe
```

Для запуска нужен [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/). Если его нет, установщик скачает его через интернет. Node.js и Rust нужны только для сборки.

## Credits

[Liner](https://github.com/tryliner/desktop), [Riff](https://github.com/rootscripts/riff), [Beautiful Lyrics](https://github.com/sobrycen/beautiful-lyrics).
