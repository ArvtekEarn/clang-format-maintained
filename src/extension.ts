import * as vscode from 'vscode';
import * as cp from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { LANGUAGES, settingKey, defaultAssumeFilename, buildArgs, findConfigFile, resolveFrom, fallbackStyleFile } from './args';
import { which, fallbackLocations, spawnSpec } from './executable';
import { isIgnored } from './ignore';
import { parseReplacements, toCharOffsets, byteOffset } from './replacements';
import { substitute, VarContext } from './vars';

export const ORIGINAL_ID = 'xaver.clang-format';
export const OUR_ID = 'arvtekearn.clang-format-maintained';
const SCHEMES = ['file', 'untitled', 'vscode-notebook-cell', 'vscode-remote', 'vscode-userdata'];

let output: vscode.OutputChannel;
const log = (s: string) => output?.appendLine(`[${new Date().toISOString().slice(11, 19)}] ${s}`);

function platformKey(): string {
  return ({ win32: 'windows', linux: 'linux', darwin: 'osx' } as Record<string, string>)[process.platform] ?? 'unknown';
}

function folderOf(doc: vscode.TextDocument): string | undefined {
  const f = vscode.workspace.getWorkspaceFolder(doc.uri) ?? vscode.workspace.workspaceFolders?.[0];
  return f?.uri.scheme === 'file' ? f.uri.fsPath : undefined;
}

function varContext(doc: vscode.TextDocument): VarContext {
  return { workspaceFolder: folderOf(doc), file: doc.isUntitled ? undefined : doc.uri.fsPath, cwd: process.cwd(), env: process.env, home: os.homedir() };
}

const notFoundShown = new Set<string>();

/** Resolved executable path, or undefined (with a one-time message) when none can be found. */
export function resolveExecutable(doc: vscode.TextDocument | undefined): { path?: string; configured: string; tried: string[] } {
  const cfg = vscode.workspace.getConfiguration('clang-format', doc);
  const configured = (cfg.get<string>('executable.' + platformKey()) || cfg.get<string>('executable') || 'clang-format').trim();
  const name = doc ? substitute(configured, varContext(doc)) : configured;
  const env = { platform: process.platform, env: process.env, exists: (p: string) => { try { return fs.statSync(p).isFile(); } catch { return false; } } };
  const tried = [name];
  const found = which(name, env);
  if (found) { return { path: found, configured, tried }; }
  if (configured === 'clang-format') {  // default: also look where clang-format usually is when not on PATH
    const cpptools = vscode.extensions.getExtension('ms-vscode.cpptools')?.extensionPath;
    for (const p of fallbackLocations(process.platform, cpptools)) {
      tried.push(p);
      if (env.exists(p)) { return { path: p, configured, tried }; }
    }
  }
  return { configured, tried };
}

function languageSetting(doc: vscode.TextDocument, what: 'style' | 'fallbackStyle'): string {
  const cfg = vscode.workspace.getConfiguration('clang-format', doc);
  const perLang = (cfg.get<string>(`language.${settingKey(doc.languageId)}.${what}`) ?? '').trim();
  return perLang || (cfg.get<string>(what) ?? '').trim();
}

function documentKind(doc: vscode.TextDocument): 'file' | 'untitled' | 'cell' {
  if (doc.uri.scheme === 'vscode-notebook-cell') { return 'cell'; }
  return doc.isUntitled || doc.uri.scheme === 'untitled' ? 'untitled' : 'file';
}

class Formatter implements vscode.DocumentFormattingEditProvider, vscode.DocumentRangeFormattingEditProvider {
  provideDocumentFormattingEdits(doc: vscode.TextDocument, _o: vscode.FormattingOptions, token: vscode.CancellationToken) {
    return this.format(doc, undefined, token);
  }
  provideDocumentRangeFormattingEdits(doc: vscode.TextDocument, range: vscode.Range, _o: vscode.FormattingOptions, token: vscode.CancellationToken) {
    return this.format(doc, [range], token);
  }
  // "Format modified lines" on save (editor.formatOnSaveMode: modifications) sends all changed ranges at once
  provideDocumentRangesFormattingEdits(doc: vscode.TextDocument, ranges: vscode.Range[], _o: vscode.FormattingOptions, token: vscode.CancellationToken) {
    return this.format(doc, ranges, token);
  }

  async format(doc: vscode.TextDocument, ranges: vscode.Range[] | undefined, token?: vscode.CancellationToken): Promise<vscode.TextEdit[]> {
    const cfg = vscode.workspace.getConfiguration('clang-format', doc);
    const ctx = varContext(doc);
    const folder = ctx.workspaceFolder;
    const kind = documentKind(doc);
    const fileName = doc.uri.scheme === 'file' || kind === 'cell' ? doc.uri.fsPath : doc.fileName;
    const baseFolder = folder ?? (kind === 'file' ? path.dirname(fileName) : os.homedir());

    const exists = (p: string) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
    if (kind === 'file' && cfg.get<boolean>('respectIgnoreFile', true)) {
      const ig = isIgnored(fileName, { exists, read: p => fs.readFileSync(p, 'utf8') });
      if (ig.ignored) { log(`${fileName}: skipped, listed in ${ig.by}`); return []; }
    }

    const exe = resolveExecutable(doc);
    if (!exe.path) {
      const key = exe.configured;
      log(`clang-format not found; tried: ${exe.tried.join(', ')}`);
      if (!notFoundShown.has(key)) {
        notFoundShown.add(key);
        void vscode.window.showWarningMessage(
          `Clang-Format: '${key}' was not found. Install clang-format (LLVM) or set clang-format.executable.`,
          'Open Settings', 'Show Output').then(a => {
          if (a === 'Open Settings') { void vscode.commands.executeCommand('workbench.action.openSettings', 'clang-format.executable'); }
          if (a === 'Show Output') { output.show(true); }
        });
      }
      return [];
    }

    const assumeSetting = substitute((cfg.get<string>('assumeFilename') ?? '').trim(), ctx);
    const assumeFilename = assumeSetting ? resolveFrom(folder, assumeSetting) : defaultAssumeFilename(fileName, doc.languageId, kind, baseFolder);
    let style = substitute(languageSetting(doc, 'style'), ctx);
    if (/^file:/i.test(style)) { style = 'file:' + resolveFrom(folder, style.slice(5)); }
    let fallback = substitute(languageSetting(doc, 'fallbackStyle'), ctx);
    const fbFile = fallbackStyleFile(fallback);
    if (fbFile !== undefined) { fallback = 'file:' + resolveFrom(folder, fbFile); }

    const code = doc.getText();
    const args = buildArgs({
      style, fallbackStyle: fallback, assumeFilename,
      ranges: ranges?.map(r => {
        const s = doc.offsetAt(r.start), e = doc.offsetAt(r.end);
        return { offset: byteOffset(code, s), length: byteOffset(code, e) - byteOffset(code, s) };
      }),
      additionalArguments: (cfg.get<string[]>('additionalArguments') ?? []).map(a => substitute(a, ctx)),
      configFile: fbFile !== undefined ? findConfigFile(assumeFilename, exists) : undefined,
    });
    const cwd = kind === 'file' ? path.dirname(fileName) : (folder ?? os.homedir());
    const spec = spawnSpec(exe.path, args, process.platform);
    log(`${exe.path} ${args.join(' ')}  (cwd ${cwd})`);

    const timeoutMs = Math.max(1000, cfg.get<number>('timeout', 10000));
    const result = await new Promise<{ code: number | null; stdout: string; stderr: string; error?: Error }>(resolve => {
      let stdout = '', stderr = '', done = false;
      const finish = (r: { code: number | null; error?: Error }) => { if (!done) { done = true; clearTimeout(timer); resolve({ ...r, stdout, stderr }); } };
      let child: cp.ChildProcess;
      try {
        child = cp.spawn(spec.command, spec.args, { cwd: fs.existsSync(cwd) ? cwd : undefined, shell: spec.shell, windowsHide: true });
      } catch (e) {
        return finish({ code: null, error: e as Error });
      }
      const timer = setTimeout(() => { child.kill(); finish({ code: null, error: new Error(`timed out after ${timeoutMs} ms (clang-format.timeout)`) }); }, timeoutMs);
      child.stdout!.setEncoding('utf8').on('data', c => stdout += c);
      child.stderr!.setEncoding('utf8').on('data', c => stderr += c);
      child.on('error', err => finish({ code: null, error: err }));
      child.on('close', c => finish({ code: c }));
      child.stdin!.on('error', () => { /* reported through close/error */ });
      child.stdin!.end(code, 'utf8');
      token?.onCancellationRequested(() => { child.kill(); finish({ code: null, error: new Error('cancelled') }); });
    });

    if (token?.isCancellationRequested) { return []; }
    if (result.stderr.trim()) { log(result.stderr.trim()); }
    if (result.error || result.code !== 0) {
      const why = result.error?.message ?? (result.stderr.trim().split('\n')[0] || `exit code ${result.code}`);
      this.reportError(doc, why);
      return [];
    }
    try {
      const reps = toCharOffsets(code, parseReplacements(result.stdout));
      return reps.map(r => vscode.TextEdit.replace(new vscode.Range(doc.positionAt(r.offset), doc.positionAt(r.offset + r.length)), r.text));
    } catch (e) {
      this.reportError(doc, (e as Error).message);
      return [];
    }
  }

  private reportError(doc: vscode.TextDocument, why: string) {
    log(`error formatting ${doc.uri.toString(true)}: ${why}`);
    const mode = vscode.workspace.getConfiguration('clang-format', doc).get<string>('showOutput', 'onError');
    if (mode === 'never') { return; }
    void vscode.window.showWarningMessage(`Clang-Format: ${why}`, 'Show Output').then(a => { if (a) { output.show(true); } });
  }
}

/** Replaces "editor.defaultFormatter": "xaver.clang-format" by ours, globally, per language, user and workspace. */
export async function adoptDefaultFormatter(): Promise<number> {
  let changed = 0;
  const targets: [string, vscode.ConfigurationTarget][] = [
    ['globalValue', vscode.ConfigurationTarget.Global], ['workspaceValue', vscode.ConfigurationTarget.Workspace]];
  const langIds = [undefined, ...LANGUAGES.map(l => l.id)];
  for (const lang of langIds) {
    const cfg = vscode.workspace.getConfiguration('editor', lang ? { languageId: lang } : undefined);
    const ins = cfg.inspect<string>('defaultFormatter') as any;
    for (const [key, target] of targets) {
      const v = lang ? ins?.[key.replace('Value', 'LanguageValue')] : ins?.[key];
      if (v === ORIGINAL_ID) {
        if (target === vscode.ConfigurationTarget.Workspace && !vscode.workspace.workspaceFolders) { continue; }
        await cfg.update('defaultFormatter', OUR_ID, target, !!lang);
        changed++;
      }
    }
  }
  return changed;
}

async function noticeIfOriginalInstalled(ctx: vscode.ExtensionContext) {
  if (!vscode.extensions.getExtension(ORIGINAL_ID) || ctx.globalState.get('originalNoticeShown')) { return; }
  await ctx.globalState.update('originalNoticeShown', true);
  const a = await vscode.window.showInformationMessage(
    'Clang-Format (Maintained) is installed next to the original Clang-Format (xaver). Your clang-format.* settings carry over. ' +
    'Make the maintained one your default formatter and disable the original?', 'Switch', 'Not now');
  if (a === 'Switch') {
    const n = await adoptDefaultFormatter();
    void vscode.window.showInformationMessage(`Default formatter switched in ${n} place(s). Disable "${ORIGINAL_ID}" in the Extensions view.`);
    void vscode.commands.executeCommand('workbench.extensions.search', ORIGINAL_ID);
  }
}

export function activate(ctx: vscode.ExtensionContext) {
  output = vscode.window.createOutputChannel('Clang-Format');
  ctx.subscriptions.push(output);
  const formatter = new Formatter();
  let registrations: vscode.Disposable[] = [];
  const register = () => {
    registrations.forEach(d => d.dispose());
    const cfg = vscode.workspace.getConfiguration('clang-format');
    const langs = LANGUAGES.filter(l => cfg.get<boolean>(`language.${l.key}.enable`, l.enabledByDefault)).map(l => l.id);
    const selector = langs.flatMap(language => SCHEMES.map(scheme => ({ language, scheme })));
    registrations = [
      vscode.languages.registerDocumentFormattingEditProvider(selector, formatter),
      vscode.languages.registerDocumentRangeFormattingEditProvider(selector, formatter),
    ];
    log(`formatting enabled for: ${langs.join(', ')}`);
  };
  register();
  ctx.subscriptions.push({ dispose: () => registrations.forEach(d => d.dispose()) });
  // enabling a language no longer needs a reload
  ctx.subscriptions.push(vscode.workspace.onDidChangeConfiguration(e => { if (e.affectsConfiguration('clang-format')) { register(); } }));

  ctx.subscriptions.push(vscode.commands.registerCommand('clang-format.showExecutable', async () => {
    const doc = vscode.window.activeTextEditor?.document;
    const exe = resolveExecutable(doc);
    output.show(true);
    if (!exe.path) { log(`not found; tried: ${exe.tried.join(', ')}`); return; }
    const spec = spawnSpec(exe.path, ['--version'], process.platform);
    cp.execFile(spec.command, spec.args, { shell: spec.shell, timeout: 10000, windowsHide: true }, (err, out, errOut) => {
      log(`executable: ${exe.path}`);
      log(err ? `--version failed: ${err.message} ${errOut}` : out.trim());
    });
  }));
  ctx.subscriptions.push(vscode.commands.registerCommand('clang-format.useAsDefaultFormatter', async () => {
    const n = await adoptDefaultFormatter();
    void vscode.window.showInformationMessage(n ? `Replaced ${ORIGINAL_ID} by ${OUR_ID} as default formatter in ${n} place(s).`
      : `No "editor.defaultFormatter": "${ORIGINAL_ID}" found in your settings.`);
  }));
  void noticeIfOriginalInstalled(ctx);
  return { formatter };
}

export function deactivate() { /* disposables do the work */ }
