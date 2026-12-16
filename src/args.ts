// Building the clang-format command line for one document. Pure: everything it needs comes in `FormatInput`.
import * as path from 'path';

/** VS Code language ids we register, with the clang-format setting key (proto3 shares proto's settings). */
export const LANGUAGES: { id: string; key: string; enabledByDefault: boolean }[] = [
  { id: 'cpp', key: 'cpp', enabledByDefault: true },
  { id: 'c', key: 'c', enabledByDefault: true },
  { id: 'csharp', key: 'csharp', enabledByDefault: true },
  { id: 'objective-c', key: 'objective-c', enabledByDefault: true },
  { id: 'objective-cpp', key: 'objective-cpp', enabledByDefault: true },
  { id: 'java', key: 'java', enabledByDefault: true },
  { id: 'javascript', key: 'javascript', enabledByDefault: true },
  { id: 'typescript', key: 'typescript', enabledByDefault: true },
  { id: 'javascriptreact', key: 'javascriptreact', enabledByDefault: false },
  { id: 'typescriptreact', key: 'typescriptreact', enabledByDefault: false },
  { id: 'json', key: 'json', enabledByDefault: false },
  { id: 'jsonc', key: 'jsonc', enabledByDefault: false },
  { id: 'proto', key: 'proto', enabledByDefault: true },
  { id: 'proto3', key: 'proto', enabledByDefault: true },
  { id: 'textproto', key: 'textproto', enabledByDefault: true },
  { id: 'apex', key: 'apex', enabledByDefault: true },
  { id: 'glsl', key: 'glsl', enabledByDefault: true },
  { id: 'hlsl', key: 'hlsl', enabledByDefault: true },
  { id: 'cuda', key: 'cuda', enabledByDefault: true },
  { id: 'cuda-cpp', key: 'cuda-cpp', enabledByDefault: true },
  { id: 'metal', key: 'metal', enabledByDefault: true },
  { id: 'tablegen', key: 'tablegen', enabledByDefault: true },
  { id: 'verilog', key: 'verilog', enabledByDefault: false },
  { id: 'systemverilog', key: 'systemverilog', enabledByDefault: false },
];

export function settingKey(languageId: string): string {
  return LANGUAGES.find(l => l.id === languageId)?.key ?? languageId;
}

// Languages clang-format picks from the file extension. When the extension is not one it knows (all versions since
// LLVM 10), it formats the file as C++: a .tsx, .mts or .jsx would be broken (upstream #146, #150), a .txtpb too (#172).
// For those we add the canonical extension to -assume-filename, in the same folder, so .clang-format lookup is unchanged.
const KNOWN: Record<string, { exts: string[]; canonical: string }> = {
  javascript: { exts: ['.js', '.mjs', '.ts'], canonical: '.js' },
  javascriptreact: { exts: ['.js', '.mjs'], canonical: '.js' },
  typescript: { exts: ['.ts', '.js'], canonical: '.ts' },
  typescriptreact: { exts: ['.ts'], canonical: '.ts' },
  java: { exts: ['.java'], canonical: '.java' },
  csharp: { exts: ['.cs'], canonical: '.cs' },
  'objective-c': { exts: ['.m', '.mm', '.h'], canonical: '.m' },
  'objective-cpp': { exts: ['.mm', '.m', '.h'], canonical: '.mm' },
  proto: { exts: ['.proto', '.protodevel'], canonical: '.proto' },
  proto3: { exts: ['.proto', '.protodevel'], canonical: '.proto' },
  textproto: { exts: ['.textproto', '.textpb', '.pb.txt', '.asciipb'], canonical: '.textproto' },
  json: { exts: ['.json'], canonical: '.json' },
  jsonc: { exts: ['.json'], canonical: '.json' },
  tablegen: { exts: ['.td'], canonical: '.td' },
  verilog: { exts: ['.v', '.vh', '.sv', '.svh'], canonical: '.v' },
  systemverilog: { exts: ['.sv', '.svh', '.v', '.vh'], canonical: '.sv' },
};
const CPP_EXT: Record<string, string> = { c: '.c', cpp: '.cpp', cuda: '.cu', 'cuda-cpp': '.cu', glsl: '.glsl', hlsl: '.hlsl', metal: '.metal' };

export function canonicalExt(languageId: string): string {
  return KNOWN[languageId]?.canonical ?? CPP_EXT[languageId] ?? '.cpp';
}

/** The file name clang-format should assume when no clang-format.assumeFilename is set. `kind` = how the document
 *  lives: on disk, untitled (unsaved, upstream #110), or a notebook cell (#148, fileName is the .ipynb). */
export function defaultAssumeFilename(fileName: string, languageId: string, kind: 'file' | 'untitled' | 'cell',
                                      folder: string): string {
  if (kind === 'untitled') { return path.join(folder, 'untitled' + canonicalExt(languageId)); }
  if (kind === 'cell') { return path.join(path.dirname(fileName), 'notebook-cell' + canonicalExt(languageId)); }
  const known = KNOWN[languageId];
  if (!known) { return fileName; }
  const lower = fileName.toLowerCase();
  return known.exts.some(e => lower.endsWith(e)) ? fileName : fileName + known.canonical;
}

export interface FormatInput {
  style: string;
  fallbackStyle: string;
  assumeFilename: string;       // absolute
  ranges?: { offset: number; length: number }[];  // bytes
  additionalArguments?: string[];
  /** nearest .clang-format / _clang-format above assumeFilename, if any (used for a fallback style file) */
  configFile?: string;
}

const BUILTIN_STYLES = ['llvm', 'google', 'chromium', 'mozilla', 'webkit', 'microsoft', 'gnu', 'inheritparentconfig', 'none', 'clang-format'];

/** True for "file:/path/x.clang-format" (or a bare path to a file): clang-format's -fallback-style can only be a
 *  predefined style, so we apply such a "fallback style file" ourselves (upstream #166, #176). */
export function fallbackStyleFile(fallback: string): string | undefined {
  const f = fallback.trim();
  if (/^file:/i.test(f)) { return f.slice(5); }
  if (!f.startsWith('{') && !BUILTIN_STYLES.includes(f.toLowerCase()) && /[\\/]/.test(f)) { return f; }
  return undefined;
}

export function buildArgs(i: FormatInput): string[] {
  let style = i.style.trim() || 'file';
  let fallback = i.fallbackStyle.trim() || 'none';
  const fbFile = fallbackStyleFile(fallback);
  if (fbFile !== undefined) {
    if (/^file$/i.test(style) && !i.configFile) { style = 'file:' + fbFile; }
    fallback = 'none';
  }
  const args = ['-output-replacements-xml', `-style=${style}`, `-fallback-style=${fallback}`, `-assume-filename=${i.assumeFilename}`];
  for (const r of i.ranges ?? []) { args.push(`-offset=${r.offset}`, `-length=${r.length}`); }
  args.push(...(i.additionalArguments ?? []));
  return args;
}

/** Nearest .clang-format or _clang-format at or above the folder of `file`. */
export function findConfigFile(file: string, exists: (p: string) => boolean): string | undefined {
  let dir = path.dirname(file);
  for (;;) {
    for (const n of ['.clang-format', '_clang-format']) {
      const f = path.join(dir, n);
      if (exists(f)) { return f; }
    }
    const up = path.dirname(dir);
    if (up === dir) { return undefined; }
    dir = up;
  }
}

/** Relative paths in assumeFilename / style file: are taken from the workspace folder (upstream #160: clang-format
 *  would resolve them from the document's folder, which is never what the setting meant). */
export function resolveFrom(folder: string | undefined, p: string): string {
  if (!p || !folder || path.isAbsolute(p) || /^[A-Za-z]:[\\/]/.test(p)) { return p; }
  return path.join(folder, p);
}
