// Unit tests for the pure modules (no VS Code needed). The `clang-format` tests run the real binary when one is found
// (PATH or $CLANG_FORMAT; pip install clang-format gives one) and are skipped otherwise.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');
const { parseReplacements, toCharOffsets, applyReplacements, byteOffset, decodeXml } = require('../out-test/replacements');
const { substitute } = require('../out-test/vars');
const { which, spawnSpec, fallbackLocations } = require('../out-test/executable');
const { isIgnored, findIgnoreFile } = require('../out-test/ignore');
const { buildArgs, defaultAssumeFilename, fallbackStyleFile, findConfigFile, resolveFrom, settingKey, LANGUAGES } = require('../out-test/args');

const CF = process.env.CLANG_FORMAT || ['clang-format', path.join(os.homedir(), '.local/bin/clang-format')]
  .find(c => { try { cp.execFileSync(c, ['--version'], { stdio: 'pipe' }); return true; } catch { return false; } });

const CF_MAJOR = CF ? parseInt(/version (\d+)/.exec(cp.execFileSync(CF, ['--version'], { encoding: 'utf8' }))[1], 10) : 0;

test('XML entities decoded, numeric and named', () => {
  assert.strictEqual(decodeXml('&#10;&#13;&lt;a&gt; &amp;&apos;&quot; &#x1F600;'), '\n\r<a> &\'" 😀');
});

test('parse replacements: attributes in any order, self-closing, empty text', () => {
  const xml = "<?xml version='1.0'?>\n<replacements xml:space='preserve' incomplete_format='false'>\n" +
    "<replacement offset='3' length='2'>&#10;  </replacement>\n<replacement length='1' offset='9'></replacement>\n<replacement offset='12' length='0'/>\n</replacements>\n";
  assert.deepStrictEqual(parseReplacements(xml), [
    { offset: 3, length: 2, text: '\n  ' }, { offset: 9, length: 1, text: '' }, { offset: 12, length: 0, text: '' }]);
  assert.deepStrictEqual(parseReplacements("<replacements xml:space='preserve'>\n</replacements>"), []);
  assert.throws(() => parseReplacements('error: something'));
});

test('byte offsets → UTF-16 offsets with accents, CJK and emoji (surrogate pairs)', () => {
  const code = 'é😀中 x';
  // bytes: é=2, 😀=4, 中=3, ' '=1 → 'x' at byte 10; UTF-16: é=1, 😀=2, 中=1, ' '=1 → 'x' at 5
  const [r] = toCharOffsets(code, [{ offset: 10, length: 1, text: 'y' }]);
  assert.deepStrictEqual(r, { offset: 5, length: 1, text: 'y' });
  assert.strictEqual(applyReplacements(code, [r]), 'é😀中 y');
  assert.strictEqual(byteOffset(code, 5), 10);
});

test('placeholders: workspace, file parts, env (both syntaxes), unset env is empty, ~', () => {
  const ctx = { workspaceFolder: '/w/proj', file: '/w/proj/src/a.cpp', cwd: '/c', env: { LLVM: '/opt/llvm' }, home: '/home/u' };
  assert.strictEqual(substitute('${workspaceFolder}/bin/clang-format', ctx), '/w/proj/bin/clang-format');
  assert.strictEqual(substitute('${workspaceRoot}|${workspaceFolderBasename}', ctx), '/w/proj|proj');
  assert.strictEqual(substitute('${env.LLVM}/bin|${env:LLVM}/bin', ctx), '/opt/llvm/bin|/opt/llvm/bin');
  assert.strictEqual(substitute('${env.NOPE}clang-format', ctx), 'clang-format'); // upstream PR #188: was "undefinedclang-format"
  assert.strictEqual(substitute('${fileDirname}|${fileBasename}|${fileBasenameNoExtension}|${fileExtname}|${fileNoExtension}', ctx),
    '/w/proj/src|a.cpp|a|.cpp|/w/proj/src/a');
  assert.strictEqual(substitute('~/llvm/bin/clang-format', ctx), '/home/u/llvm/bin/clang-format');
  assert.strictEqual(substitute('${unknownVar}', ctx), '${unknownVar}');
  assert.strictEqual(substitute('${workspaceFolder}/x', { cwd: '/', env: {} }), '/x'); // no folder open: never "undefined"
});

test('which: PATH lookup, absolute path, Windows .exe/.cmd candidates', () => {
  const files = new Set(['/usr/bin/clang-format', 'C:\\LLVM\\bin\\clang-format.exe', 'C:\\npm\\clang-format.cmd']);
  const exists = p => files.has(p);
  assert.strictEqual(which('clang-format', { platform: 'linux', env: { PATH: '/bin:/usr/bin' }, exists }), '/usr/bin/clang-format');
  assert.strictEqual(which('/usr/bin/clang-format', { platform: 'linux', env: {}, exists }), '/usr/bin/clang-format');
  assert.strictEqual(which('/opt/none', { platform: 'linux', env: {}, exists }), undefined);
  assert.strictEqual(which('clang-format', { platform: 'win32', env: { Path: 'C:\\npm;C:\\LLVM\\bin' }, exists }), 'C:\\npm\\clang-format.cmd');
  assert.strictEqual(which('C:\\LLVM\\bin\\clang-format', { platform: 'win32', env: {}, exists }), 'C:\\LLVM\\bin\\clang-format.exe');
});

test('fallback locations: cpptools bundled copy first, LLVM folder on Windows, Homebrew on macOS', () => {
  assert.deepStrictEqual(fallbackLocations('linux', '/ext/ms-vscode.cpptools-1.2'), ['/ext/ms-vscode.cpptools-1.2/LLVM/bin/clang-format']);
  assert.ok(fallbackLocations('win32').includes('C:\\Program Files\\LLVM\\bin\\clang-format.exe'));
  assert.ok(fallbackLocations('darwin').includes('/opt/homebrew/bin/clang-format'));
});

test('spawn: .exe direct without shell; .cmd/.bat through cmd.exe, quoted (upstream #173 EINVAL)', () => {
  assert.deepStrictEqual(spawnSpec('C:\\LLVM\\clang-format.exe', ['-style=file'], 'win32'),
    { command: 'C:\\LLVM\\clang-format.exe', args: ['-style=file'], shell: false });
  const s = spawnSpec('C:\\Program Files\\npm\\clang-format.cmd', ['-style={BasedOnStyle: Google, IndentWidth: 4}', '-assume-filename=C:\\my dir\\a&b.cpp', '-x'], 'win32');
  assert.strictEqual(s.shell, true);
  assert.strictEqual(s.command, '"C:\\Program Files\\npm\\clang-format.cmd"');
  assert.deepStrictEqual(s.args, ['"-style={BasedOnStyle: Google, IndentWidth: 4}"', '"-assume-filename=C:\\my dir\\a^&b.cpp"', '-x']);
  assert.strictEqual(spawnSpec('/usr/bin/clang-format.cmd', [], 'linux').shell, false);
});

function tmpTree(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cfm-'));
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  }
  return root;
}
const realFs = { exists: p => fs.existsSync(p) && fs.statSync(p).isFile(), read: p => fs.readFileSync(p, 'utf8') };

const IGNORE_TREE = {
  '.clang-format-ignore': '# generated code\nthird_party/*\n*.pb.cc\ngen/**\n\nsrc/legacy?.cpp\n/abs-never-matches/*\n',
  'third_party/x.cpp': 'int  x;\n', 'third_party/deep/y.cpp': 'int  y;\n', 'a.pb.cc': 'int  a;\n', 'sub/b.pb.cc': 'int  b;\n',
  'gen/k/z.cpp': 'int  z;\n', 'gen/keep.cpp': 'int  k;\n', 'src/legacy1.cpp': 'int  l;\n', 'src/legacy10.cpp': 'int  m;\n',
  'src/main.cpp': 'int  main();\n', 'other/.clang-format-ignore': '', 'other/c.pb.cc': 'int  c;\n',
  'neg/.clang-format-ignore': '# only keep.cpp is formatted\n!keep.cpp\n', 'neg/keep.cpp': 'int  k;\n', 'neg/other.cpp': 'int  o;\n',
};

test('.clang-format-ignore: nearest file, comments, negation, ? and * not crossing /, relative to its folder (#167)', () => {
  const root = tmpTree(IGNORE_TREE);
  const ig = rel => isIgnored(path.join(root, rel), realFs).ignored;
  assert.strictEqual(ig('third_party/x.cpp'), true);
  assert.strictEqual(ig('third_party/deep/y.cpp'), false); // * does not cross /
  assert.strictEqual(ig('a.pb.cc'), true);
  assert.strictEqual(ig('sub/b.pb.cc'), false);            // pattern is relative to the ignore file's folder
  assert.strictEqual(ig('gen/k/z.cpp'), true);             // ** crosses /
  assert.strictEqual(ig('gen/keep.cpp'), true);
  assert.strictEqual(ig('neg/keep.cpp'), false);           // ! line: what it matches is kept...
  assert.strictEqual(ig('neg/other.cpp'), true);           // ...and everything else is ignored, as clang-format does
  assert.strictEqual(ig('src/legacy1.cpp'), true);
  assert.strictEqual(ig('src/legacy10.cpp'), false);
  assert.strictEqual(ig('src/main.cpp'), false);
  assert.strictEqual(ig('other/c.pb.cc'), false);          // nearest (empty) ignore file wins
  assert.strictEqual(findIgnoreFile(path.join(root, 'other/c.pb.cc'), realFs), path.join(root, 'other/.clang-format-ignore'));
});

test('.clang-format-ignore: same answers as clang-format itself on files given on its command line', { skip: CF_MAJOR < 18 && 'needs clang-format 18+' }, () => {
  const root = tmpTree(IGNORE_TREE);
  for (const rel of Object.keys(IGNORE_TREE).filter(r => /\.(cpp|cc)$/.test(r))) {
    const out = cp.execFileSync(CF, [path.join(root, rel)], { encoding: 'utf8' });
    assert.strictEqual(isIgnored(path.join(root, rel), realFs).ignored, out === '', rel);
  }
});

test('assume-filename: keeps known extensions, fixes .tsx/.jsx/.mts/.cts/.txtpb, untitled and notebook cells', () => {
  assert.strictEqual(defaultAssumeFilename('/p/a.cpp', 'cpp', 'file', '/p'), '/p/a.cpp');
  assert.strictEqual(defaultAssumeFilename('/p/a.h', 'objective-c', 'file', '/p'), '/p/a.h');
  assert.strictEqual(defaultAssumeFilename('/p/App.tsx', 'typescriptreact', 'file', '/p'), '/p/App.tsx.ts');
  assert.strictEqual(defaultAssumeFilename('/p/x.mts', 'typescript', 'file', '/p'), '/p/x.mts.ts');
  assert.strictEqual(defaultAssumeFilename('/p/x.cjs', 'javascript', 'file', '/p'), '/p/x.cjs.js');
  assert.strictEqual(defaultAssumeFilename('/p/c.txtpb', 'textproto', 'file', '/p'), '/p/c.txtpb.textproto');
  assert.strictEqual(defaultAssumeFilename('/p/settings.jsonc', 'jsonc', 'file', '/p'), '/p/settings.jsonc.json');
  assert.strictEqual(defaultAssumeFilename('Untitled-1', 'cpp', 'untitled', '/w'), path.join('/w', 'untitled.cpp'));
  assert.strictEqual(defaultAssumeFilename('Untitled-2', 'java', 'untitled', '/w'), path.join('/w', 'untitled.java'));
  assert.strictEqual(defaultAssumeFilename('/n/book.ipynb', 'cpp', 'cell', '/w'), path.join('/n', 'notebook-cell.cpp'));
});

test('args: same command line as the original by default, ranges, extra args', () => {
  assert.deepStrictEqual(buildArgs({ style: 'file', fallbackStyle: 'LLVM', assumeFilename: '/p/a.cpp' }),
    ['-output-replacements-xml', '-style=file', '-fallback-style=LLVM', '-assume-filename=/p/a.cpp']);
  assert.deepStrictEqual(buildArgs({ style: '', fallbackStyle: '', assumeFilename: '/a.c', ranges: [{ offset: 1, length: 2 }, { offset: 9, length: 3 }], additionalArguments: ['--sort-includes=false'] }),
    ['-output-replacements-xml', '-style=file', '-fallback-style=none', '-assume-filename=/a.c', '-offset=1', '-length=2', '-offset=9', '-length=3', '--sort-includes=false']);
});

test('fallback style file (#166 #176): used only when no .clang-format is found', () => {
  assert.strictEqual(fallbackStyleFile('file:/s/team.clang-format'), '/s/team.clang-format');
  assert.strictEqual(fallbackStyleFile('/s/team.clang-format'), '/s/team.clang-format');
  assert.strictEqual(fallbackStyleFile('Google'), undefined);
  assert.strictEqual(fallbackStyleFile('{BasedOnStyle: LLVM}'), undefined);
  assert.deepStrictEqual(buildArgs({ style: 'file', fallbackStyle: 'file:/s/t', assumeFilename: '/p/a.cpp' }).slice(1, 3), ['-style=file:/s/t', '-fallback-style=none']);
  assert.deepStrictEqual(buildArgs({ style: 'file', fallbackStyle: 'file:/s/t', assumeFilename: '/p/a.cpp', configFile: '/p/.clang-format' }).slice(1, 3), ['-style=file', '-fallback-style=none']);
  const root = tmpTree({ 'a/.clang-format': 'BasedOnStyle: LLVM\n', 'a/b/c.cpp': '', 'z/_clang-format': '', 'z/d.cpp': '' });
  assert.strictEqual(findConfigFile(path.join(root, 'a/b/c.cpp'), realFs.exists), path.join(root, 'a/.clang-format'));
  assert.strictEqual(findConfigFile(path.join(root, 'z/d.cpp'), realFs.exists), path.join(root, 'z/_clang-format'));
});

test('relative assumeFilename / style file start at the workspace folder (#160)', () => {
  assert.strictEqual(resolveFrom('/w', 'cfg/dummy.cpp'), path.join('/w', 'cfg/dummy.cpp'));
  assert.strictEqual(resolveFrom('/w', '/abs/x.cpp'), '/abs/x.cpp');
  assert.strictEqual(resolveFrom(undefined, 'x.cpp'), 'x.cpp');
});

test('language table: proto3 shares proto settings; every id has a key', () => {
  assert.strictEqual(settingKey('proto3'), 'proto');
  assert.strictEqual(settingKey('cpp'), 'cpp');
  const pkg = require('../package.json');
  for (const l of LANGUAGES) {
    assert.ok(pkg.contributes.configuration.properties[`clang-format.language.${l.key}.enable`], l.key);
    assert.strictEqual(pkg.contributes.configuration.properties[`clang-format.language.${l.key}.enable`].default, l.enabledByDefault, l.key);
    assert.ok(pkg.activationEvents.includes(`onLanguage:${l.id}`), l.id);
  }
});

// Real clang-format: our edits applied to the text must equal what clang-format prints when it formats the file itself.
function viaReplacements(code, args) {
  const xml = cp.execFileSync(CF, args, { input: code, encoding: 'utf8' });
  return applyReplacements(code, toCharOffsets(code, parseReplacements(xml)));
}

test('real clang-format: edits == direct output, with UTF-8 multi-byte text', { skip: !CF && 'no clang-format' }, () => {
  const code = 'int   main( ){\n  const char*s="é😀中";   int x=1;\n// ünïcödé comment   \nreturn   x ;}\n';
  const direct = cp.execFileSync(CF, ['-style=Google', '-assume-filename=a.cpp'], { input: code, encoding: 'utf8' });
  const ours = viaReplacements(code, buildArgs({ style: 'Google', fallbackStyle: 'LLVM', assumeFilename: 'a.cpp' }));
  assert.strictEqual(ours, direct);
});

test('real clang-format: range formatting touches only the selected line (byte offsets after emoji)', { skip: !CF && 'no clang-format' }, () => {
  const code = 'int a="😀😀";\nint   b  =  2;\nint   c  =  3;\n';
  const start = code.indexOf('int   b'), end = code.indexOf('\n', start);
  const args = buildArgs({ style: 'LLVM', fallbackStyle: 'none', assumeFilename: 'a.cpp',
    ranges: [{ offset: byteOffset(code, start), length: byteOffset(code, end) - byteOffset(code, start) }] });
  assert.strictEqual(viaReplacements(code, args), 'int a="😀😀";\nint b = 2;\nint   c  =  3;\n');
});

test('real clang-format: a .tsx file is formatted as TypeScript, not C++ (#146)', { skip: !CF && 'no clang-format' }, () => {
  const code = 'const f = (a: number) => {return a?.b ?? 1;};\nlet x = <div>{f(1)}</div>;\n';
  const fixed = viaReplacements(code, buildArgs({ style: 'Google', fallbackStyle: 'none', assumeFilename: defaultAssumeFilename('/p/App.tsx', 'typescriptreact', 'file', '/p') }));
  const asCpp = viaReplacements(code, buildArgs({ style: 'Google', fallbackStyle: 'none', assumeFilename: '/p/App.tsx' }));
  assert.ok(fixed.includes('a?.b ?? 1'), fixed);          // TS operators intact
  assert.ok(!asCpp.includes('a?.b ?? 1'), asCpp);         // the original's C++ mode breaks them ("a ?.b ? ? 1")
});

test('real clang-format: fallback style file applies when no .clang-format exists', { skip: !CF && 'no clang-format' }, () => {
  const root = tmpTree({ 'styles/team.clang-format': 'BasedOnStyle: LLVM\nIndentWidth: 8\n', 'p/a.cpp': '' });
  const fb = path.join(root, 'styles/team.clang-format');
  const assume = path.join(root, 'p/a.cpp');
  const out = viaReplacements('void f(){\nint x;\nint y;}\n', buildArgs({ style: 'file', fallbackStyle: 'file:' + fb, assumeFilename: assume, configFile: findConfigFile(assume, realFs.exists) }));
  assert.strictEqual(out, 'void f() {\n        int x;\n        int y;\n}\n');
});
