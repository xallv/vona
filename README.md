# Vona

вайбкод плеер для soundcloud и яндекс музыки

## Сборка

Для сборки нужны Windows 10 или 11 x64, Node.js 24 x64 с npm, Windows PowerShell 5.1, .NET Framework 4.8 и системный tar.exe. Для первого запуска сборки нужен интернет.

В корне проекта выполни в PowerShell

```powershell
npm.cmd ci
npm.cmd run release
```

Команда запускает модульные тесты, собирает интерфейс и нативное окно, затем создаёт `release\Vona-<версия>-Setup-x64.exe` и файл контрольной суммы SHA-256. Номер версии берётся из `package.json`. WebView2 SDK, NSIS и файлы для установки загружаются автоматически. В комплект входит Node.js. Если WebView2 Runtime отсутствует, при установке потребуется интернет.

Для локальной сборки без установщика закрой запущенную Vona и выполни

```powershell
npm.cmd ci
.\build.ps1
.\Vona.exe
```

Для запуска локальной сборки нужен Microsoft Edge WebView2 Runtime. Оставь `Vona.exe` в корне проекта рядом с остальными файлами.

Для проверки собранного проекта выполни

```powershell
npm.cmd test
npm.cmd run check
```

Вторая команда использует Microsoft Edge с отдельным временным профилем, порт 38765 и доступ к музыкальным сервисам.

## Credits

[Liner](https://github.com/tryliner/desktop), [Riff](https://github.com/rootscripts/riff), [Beautiful Lyrics](https://github.com/sobrycen/beautiful-lyrics).
