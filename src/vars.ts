// Placeholder substitution for settings (executable, style, fallbackStyle, assumeFilename, additionalArguments).
import * as path from 'path';

export interface VarContext {
  workspaceFolder?: string;     // fs path of the document's workspace folder (or the first folder)
  file?: string;                // fs path of the document
  cwd: string;
  env: Record<string, string | undefined>;
  home?: string;
}

/** Replaces ${workspaceFolder} ${workspaceRoot} ${workspaceFolderBasename} ${file} ${fileDirname} ${fileNoExtension}
 *  ${fileBasename} ${fileBasenameNoExtension} ${fileExtname} ${cwd} ${userHome} ${env.X} ${env:X} and a leading ~.
 *  Unset values become empty strings, never "undefined" (upstream PR #188). */
export function substitute(value: string, ctx: VarContext): string {
  const p = ctx.file ? path.parse(ctx.file) : undefined;
  const map: Record<string, string | undefined> = {
    workspaceFolder: ctx.workspaceFolder,
    workspaceRoot: ctx.workspaceFolder,
    workspaceFolderBasename: ctx.workspaceFolder ? path.basename(ctx.workspaceFolder) : undefined,
    file: ctx.file,
    fileDirname: p?.dir,
    fileNoExtension: p ? path.join(p.dir, p.name) : undefined,
    fileBasename: p?.base,
    fileBasenameNoExtension: p?.name,
    fileExtname: p?.ext,
    cwd: ctx.cwd,
    userHome: ctx.home,
  };
  let out = value.replace(/\$\{env[.:]([^}]+)\}/g, (_m, name: string) => ctx.env[name] ?? '');
  out = out.replace(/\$\{([A-Za-z]+)\}/g, (m, name: string) => (name in map ? map[name] ?? '' : m));
  if (ctx.home && (out === '~' || out.startsWith('~/') || out.startsWith('~\\'))) {
    out = ctx.home + out.slice(1);
  }
  return out;
}
