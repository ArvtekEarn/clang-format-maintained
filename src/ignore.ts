// .clang-format-ignore (clang-format 18+), applied by us because clang-format ignores it when the code comes on stdin
// (upstream #167). Same rules as clang-format: the nearest .clang-format-ignore up from the file's folder is used;
// blank lines and lines starting with # are skipped; a pattern is relative to the ignore file's folder (or absolute
// when it starts with /); glob syntax with * ? [...] where * does not cross / (** does); a leading ! negates. As in clang-format (checked
// against clang-format 21.1.8), a file is ignored as soon as one line decides so: a plain line that matches it, or a
// ! line that does not match it. A ! line never un-ignores a file that an earlier or later line ignores.
import * as path from 'path';

export interface IgnoreFs { exists: (p: string) => boolean; read: (p: string) => string }

function globToRegExp(glob: string): RegExp {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') { re += '.*'; i++; if (glob[i + 1] === '/') { re += '/?'; i++; } }
    else if (c === '*') { re += '[^/]*'; }
    else if (c === '?') { re += '[^/]'; }
    else if (c === '[') {
      const end = glob.indexOf(']', i + 2);
      if (end < 0) { re += '\\['; continue; }
      let cls = glob.slice(i + 1, end);
      if (cls[0] === '!') { cls = '^' + cls.slice(1); }
      re += '[' + cls.replace(/\\/g, '\\\\') + ']';
      i = end;
    } else if (c === '\\' && i + 1 < glob.length) { re += '\\' + glob[++i]; }
    else { re += c.replace(/[.+^${}()|\]\\/]/g, '\\$&'); }
  }
  return new RegExp('^' + re + '$');
}

export function findIgnoreFile(file: string, fs: IgnoreFs): string | undefined {
  let dir = path.dirname(file);
  for (;;) {
    const f = path.join(dir, '.clang-format-ignore');
    if (fs.exists(f)) { return f; }
    const up = path.dirname(dir);
    if (up === dir) { return undefined; }
    dir = up;
  }
}

/** True when the nearest .clang-format-ignore excludes `file`. Returns the ignore file that matched too. */
export function isIgnored(file: string, fs: IgnoreFs): { ignored: boolean; by?: string } {
  const ignoreFile = findIgnoreFile(file, fs);
  if (!ignoreFile) { return { ignored: false }; }
  const base = path.dirname(ignoreFile).split(path.sep).join('/');
  const target = file.split(path.sep).join('/');
  for (let line of fs.read(ignoreFile).split(/\r?\n/)) {
    line = line.trim();
    if (!line || line.startsWith('#')) { continue; }
    let neg = false;
    if (line.startsWith('!')) { neg = true; line = line.slice(1); }
    let pattern = line.startsWith('/') ? line : base.replace(/\/$/, '') + '/' + line;
    pattern = path.posix.normalize(pattern);
    if (/^[A-Za-z]:/.test(target) && pattern.startsWith('/') && !/^\/[A-Za-z]:/.test(pattern) && line.startsWith('/')) {
      pattern = target.slice(0, 2) + pattern; // "/x" on Windows = same drive
    }
    if (globToRegExp(pattern).test(target) !== neg) { return { ignored: true, by: ignoreFile }; }
  }
  return { ignored: false };
}
