# Clang-Format (Maintained) for VS Code

Format C, C++, CUDA, Objective-C, Java, JavaScript, TypeScript, C#, Protobuf, GLSL, HLSL, Metal and TableGen with
[clang-format](https://clang.llvm.org/docs/ClangFormat.html), using your `.clang-format` file. Format Document,
Format Selection, format on save (also "modified lines only"), unsaved files and notebook cells.

**Docs and migration guide:** https://arvtekearn.github.io/clang-format-maintained/

This is a maintained fork of [Clang-Format](https://github.com/xaverh/vscode-clang-format) by Xaver Hellauer (MIT),
whose last Marketplace release (1.9.0) dates from January 2019. It reads the **same `clang-format.*` settings**, so
your configuration keeps working. Disable the original so VS Code doesn't ask which formatter to use; the command
**Clang-Format: Use the Maintained Fork as Default Formatter** replaces `"editor.defaultFormatter": "xaver.clang-format"`
in your settings for you.

## New in 1.10 (maintained fork)

- **Windows: no more `spawn EINVAL`** when clang-format is a `.cmd`/`.bat` (npm's clang-format, wrappers) on current VS Code [#173](https://github.com/xaverh/vscode-clang-format/issues/173), [#174](https://github.com/xaverh/vscode-clang-format/issues/174)
- **`.clang-format-ignore`** is respected (clang-format skips it for editor input) [#167](https://github.com/xaverh/vscode-clang-format/issues/167)
- **.tsx, .jsx, .mts, .cts and .txtpb** are formatted in the right language: the original made clang-format treat them as C++ and broke `?.`/`??` and JSX [#146](https://github.com/xaverh/vscode-clang-format/issues/146), [#150](https://github.com/xaverh/vscode-clang-format/issues/150), [#172](https://github.com/xaverh/vscode-clang-format/issues/172)
- **Unsaved (untitled) files** and **Jupyter notebook cells** can be formatted [#110](https://github.com/xaverh/vscode-clang-format/issues/110), [#148](https://github.com/xaverh/vscode-clang-format/issues/148)
- **Fallback style file**: `"clang-format.fallbackStyle": "file:styles/team.clang-format"` applies when a project has no `.clang-format` [#166](https://github.com/xaverh/vscode-clang-format/issues/166), [#176](https://github.com/xaverh/vscode-clang-format/issues/176)
- **`clang-format.additionalArguments`** for extra flags [#138](https://github.com/xaverh/vscode-clang-format/issues/138); **`clang-format.showOutput`**: `never` keeps the Output panel closed [#145](https://github.com/xaverh/vscode-clang-format/issues/145)
- Warnings on stderr no longer block formatting; errors show a notification with *Show Output* instead of a silent failure
- `${workspaceFolder}` is the document's own folder and a valid Windows path [#177](https://github.com/xaverh/vscode-clang-format/issues/177); unset `${env.X}` is empty, not "undefined"; `${env:X}`, `${userHome}`, `~` supported [#127](https://github.com/xaverh/vscode-clang-format/issues/127)
- Relative `assumeFilename` and `file:` style paths start at the workspace folder [#160](https://github.com/xaverh/vscode-clang-format/issues/160)
- **No clang-format on PATH?** The copy bundled with Microsoft's C/C++ extension, `C:\Program Files\LLVM\bin` and Homebrew are tried [#94](https://github.com/xaverh/vscode-clang-format/issues/94); **Clang-Format: Show Executable and Version** tells you which one runs
- New languages: Metal [#168](https://github.com/xaverh/vscode-clang-format/issues/168), TableGen [#157](https://github.com/xaverh/vscode-clang-format/issues/157), JSON / JSONC [#139](https://github.com/xaverh/vscode-clang-format/issues/139) [#156](https://github.com/xaverh/vscode-clang-format/issues/156), JSX/TSX, Verilog/SystemVerilog (off by default, turn on per language)
- Enabling or disabling a language applies at once, no reload; `.clang-format` files open as YAML [#169](https://github.com/xaverh/vscode-clang-format/issues/169)
- "Format modified lines" on save sends all changed ranges in one clang-format run
- Works in Restricted Mode (executable and arguments then come from your user settings only)
- Bundled, no runtime dependencies (was sax + a 2017 TypeScript build); unit tests against a real clang-format, end-to-end tests in VS Code

## Usage

Install clang-format (`sudo apt install clang-format`, `brew install clang-format`, `winget install LLVM.LLVM` or
`pip install clang-format`), then **Format Document** (Shift+Alt+F / Ctrl+Shift+I). To format on save:

```json
{
  "editor.formatOnSave": true,
  "[cpp]": { "editor.defaultFormatter": "arvtekearn.clang-format-maintained" },
  "[c]": { "editor.defaultFormatter": "arvtekearn.clang-format-maintained" }
}
```

## Settings

| Setting | Default | |
|---|---|---|
| `clang-format.executable` (`.windows`, `.linux`, `.osx`) | `clang-format` | path or command; placeholders `${workspaceFolder}`, `${env:NAME}`, `${userHome}`, `~` |
| `clang-format.style` | `file` | `file`, `file:<path>`, `LLVM`, `Google`, `Chromium`, `Mozilla`, `WebKit`, `Microsoft`, `GNU`, or `{key: value}` |
| `clang-format.fallbackStyle` | `LLVM` | used when no `.clang-format` is found: a style name, `none`, or `file:<path>` |
| `clang-format.language.<lang>.enable / .style / .fallbackStyle` | | per language |
| `clang-format.assumeFilename` | | e.g. `${fileNoExtension}.cpp` to format `.h` as C++ |
| `clang-format.additionalArguments` | `[]` | extra flags |
| `clang-format.respectIgnoreFile` | `true` | skip files listed in `.clang-format-ignore` |
| `clang-format.showOutput` | `onError` | `never`: log only |
| `clang-format.timeout` | `10000` | ms |

## Licence

MIT, like the original. Copyright (c) 2016-2022 Xaver Hellauer, (c) 2026 ArvtekEarn. Not affiliated with LLVM.
Issues and pull requests: https://github.com/ArvtekEarn/clang-format-maintained/issues
