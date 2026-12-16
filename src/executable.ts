// Finding the clang-format binary and spawning it safely on every platform.
import * as path from 'path';

export interface ExecEnv {
  platform: NodeJS.Platform;
  env: Record<string, string | undefined>;
  exists: (p: string) => boolean;
}

function candidates(name: string, platform: NodeJS.Platform): string[] {
  if (platform !== 'win32' || /\.(exe|bat|cmd|com)$/i.test(name)) { return [name]; }
  return [name + '.exe', name + '.cmd', name + '.bat', name];
}

/** Absolute path of `name` (a path or a bare command looked up in PATH), or undefined when not found. */
export function which(name: string, e: ExecEnv): string | undefined {
  const pathMod = e.platform === 'win32' ? path.win32 : path.posix;
  const hasDir = name.includes('/') || (e.platform === 'win32' && name.includes('\\'));
  const list = candidates(name, e.platform);
  if (hasDir || pathMod.isAbsolute(name)) {
    return list.find(c => e.exists(c));
  }
  const PATH = e.env.PATH ?? e.env.Path ?? '';
  for (const dir of PATH.split(e.platform === 'win32' ? ';' : ':')) {  // PATH order first, then extensions, as cmd.exe
    if (!dir) { continue; }
    for (const c of list) {
      const full = pathMod.join(dir.replace(/^"|"$/g, ''), c);
      if (e.exists(full)) { return full; }
    }
  }
  return undefined;
}

/** Where else clang-format is often found when it is not on PATH: the copy bundled with Microsoft's C/C++
 *  extension, and the default LLVM install folder on Windows / Homebrew on macOS. */
export function fallbackLocations(platform: NodeJS.Platform, cpptoolsPath?: string): string[] {
  const exe = platform === 'win32' ? 'clang-format.exe' : 'clang-format';
  const out: string[] = [];
  if (cpptoolsPath) { out.push(path.join(cpptoolsPath, 'LLVM', 'bin', exe)); }
  if (platform === 'win32') {
    out.push('C:\\Program Files\\LLVM\\bin\\clang-format.exe', 'C:\\Program Files (x86)\\LLVM\\bin\\clang-format.exe');
  } else if (platform === 'darwin') {
    out.push('/opt/homebrew/bin/clang-format', '/usr/local/bin/clang-format', '/opt/homebrew/opt/llvm/bin/clang-format');
  }
  return out;
}

export interface SpawnSpec { command: string; args: string[]; shell: boolean }

// cmd.exe metacharacters: quote and escape them so a .bat/.cmd wrapper gets the argument unchanged.
function cmdQuote(a: string): string {
  if (a === '') { return '""'; }
  if (!/[\s"&|<>^%(),;!]/.test(a)) { return a; }
  return '"' + a.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1').replace(/([%^&|<>!])/g, '^$1') + '"';
}

/** Since Node 18.20.2 / 20.12.2 (CVE-2024-27980) spawning a .bat or .cmd without a shell throws EINVAL (upstream #173).
 *  Those go through cmd.exe with every argument quoted; real executables are spawned directly, no shell. */
export function spawnSpec(command: string, args: string[], platform: NodeJS.Platform): SpawnSpec {
  if (platform === 'win32' && /\.(bat|cmd)$/i.test(command)) {
    return { command: cmdQuote(command), args: args.map(cmdQuote), shell: true };
  }
  return { command, args, shell: false };
}
