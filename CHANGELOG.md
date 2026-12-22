# Change Log
All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](http://keepachangelog.com/) and this project adheres to [Semantic Versioning](http://semver.org/).

## [1.10.1] - 2026-12-22
- Store listing: clearer name, description and keywords, so the extension is easier to find. No code change.

## [1.10.0] - 2026-12-16 (maintained fork, arvtekearn.clang-format-maintained)
### Fixed
- Windows: `spawn EINVAL` with a `.cmd`/`.bat` clang-format on Node 18.20.2+ / 20.12.2+ (#173)
- .tsx/.jsx/.mts/.cts/.txtpb were formatted as C++ (#146, #150, #172)
- warnings on stderr made formatting fail; failures were silent
- `${workspaceFolder}` used the active editor's folder and a `/c:/` path on Windows (#177); unset `${env.X}` became "undefined"
- relative `assumeFilename` resolved from the file's folder (#160)
- `fallbackStyle` default could become `file` (invalid as a fallback)
- JSON was listed but could never be enabled (#139, #156)
### Added
- `.clang-format-ignore` (#167), untitled files (#110), notebook cells (#148), fallback style file (#166, #176)
- `additionalArguments` (#138), `showOutput` (#145), `respectIgnoreFile`, `timeout`
- clang-format from the C/C++ extension, LLVM folder or Homebrew when not on PATH; Show Executable and Version command
- Metal, TableGen, JSONC, JSX/TSX, Verilog/SystemVerilog languages; `.clang-format` as YAML (#169)
- multi-range formatting (format modified lines on save); Restricted Mode support; language toggles without reload
- command to replace `xaver.clang-format` as default formatter; one-time notice when the original is also installed
### Changed
- bundled with esbuild, no runtime dependencies; engine VS Code 1.88+

## [1.9.0] - 2019-01-22
### Fixed
- Fixed buffer overflow error while formatting huge files (by [VPeruS](https://github.com/VPeruS))
### Added
- add support for CUDA language (by [xandox](https://github.com/xandox))

## [1.8.0] - 2018-11-29
### Fixed
- Upgrade dependencies due to security vulnerabilities
- Upgrade to TypeScript ^3.1.6

## [1.6.2] - 2018-05-08
### Fixed
- Upgrade dependencies due to security vulnerability in hoek

## [1.6.1] - 2017-11-11
### Fixed
- Correct default keybindins in README.md

## [1.6.0] - 2017-10-06
### Added
- Support for glsl (by [cadenasgmbh](https://github.com/cadenasgmbh/))

## [1.5.0] - 2017-05-25
### Added
- Support for proto3 (by [OWenT](https://github.com/owt5008137))

## [1.4.0] - 2017-04-20
### Added
- Output console shows syntax errors in `.clang-format` files
- Extension works on Apex now

## [1.3.0] - 2017-04-20
### Added
- ```-assume-filename=``` option configurable as ```clang-format.assumeFilename``` in user/workspace settings

## [1.2.1] - 2017-03-04
### Added
- Extension works on Objective-C++ now (by [mjbvz](https://github.com/mjbvz))

## [1.1.1]
### Fixed
- Handling of clang-format binaries on Windows without .exe file-endings (by [Rizadh Nizam](https://github.com/rizadh))

## [1.0.0]
### Added
- ```clang-format.executable``` setting to choose clang-format binary (by [iainmcgin](https://github.com/iainmcgin))

## [0.11.2]
### Changed
- remove changelog from readme
- change Marketplace category to "Formatter"

## [0.11.0]
### Removed
- this extension no longer provides its own formatOnSave feature since Visual Studio Code ^1.6.0 provides this out of the box. In order to still use *format on save* you have to put ```"editor.formatOnSave": true``` in your ```settings.json```

## [0.10.3]
### Fixed
- fix info message for when executable is not found (by [prideout](https://github.com/prideout))

## [0.10.2]
### Added
- Marketplace appearance

## [0.10.1]
### Fixed
- minor fixes

## [0.10.0]
- enabling of individual languages with ```clang-format.language.javascript.enable```, etc.*—requires reloading Visual Studio Code*

## [0.9.0]
- add protobuf support (work with https://marketplace.visualstudio.com/items?itemName=peterj.proto)
- add javascript/typescript support
- allow different style & fallback style option for different languages
- format on save is available now (just like https://github.com/Microsoft/vscode-go/blob/master/src/goMain.ts)

## [0.6.1]
- clean up dependencies #9

## [0.6.0]
- fixed multibyte character handling #7 (by [OWenT](https://github.com/owt5008137))
- fixed "clang-format is ignoring the -style setting because of invalid value" #6 (by [OWenT](https://github.com/owt5008137))
- LLVM style is now the default fallback style (fixes #1)
- changed dependency to VS Code 1.0.0 or higher

## [0.5.0]
- Included [OWenT](https://github.com/owt5008137)'s changes:
  - add setting of clang-format executable
  - add style setting
  - add fallback style setting

## [0.1.2]
- Included [ioachim](https://github.com/ioachim/)'s changes:
  > it doesn't require saving the file, works by doing partial edits (instead of replacing the whole buffer), and enables range formatting.
