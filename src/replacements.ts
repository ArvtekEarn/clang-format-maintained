// Parses `clang-format -output-replacements-xml` and turns byte offsets into UTF-16 offsets (what VS Code uses).
// No XML library: clang-format's output is a flat list of <replacement offset='' length=''>text</replacement>.

export interface Replacement { offset: number; length: number; text: string }

const ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', apos: "'", quot: '"' };

export function decodeXml(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-z]+);/g, (m, e: string) => {
    if (e[0] === '#') {
      const cp = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : m;
    }
    return ENTITIES[e] ?? m;
  });
}

function attr(attrs: string, name: string): number {
  const m = new RegExp(`\\b${name}\\s*=\\s*(['"])(\\d+)\\1`).exec(attrs);
  if (!m) { throw new Error(`replacement without ${name}`); }
  return parseInt(m[2], 10);
}

/** Byte-offset replacements, in the order clang-format printed them. Throws on output it does not understand. */
export function parseReplacements(xml: string): Replacement[] {
  if (!/<replacements\b/.test(xml)) { throw new Error('clang-format printed no <replacements> element'); }
  const out: Replacement[] = [];
  const re = /<replacement\b([^>]*?)(\/>|>([\s\S]*?)<\/replacement>)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    out.push({ offset: attr(m[1], 'offset'), length: attr(m[1], 'length'), text: decodeXml(m[3] ?? '') });
  }
  return out;
}

/** Converts byte offsets in the UTF-8 encoding of `code` to UTF-16 offsets into `code`. */
export function toCharOffsets(code: string, reps: Replacement[]): Replacement[] {
  const buf = Buffer.from(code, 'utf8');
  const charAt = (byte: number) => buf.subarray(0, Math.min(byte, buf.length)).toString('utf8').length;
  return reps.map(r => {
    const start = charAt(r.offset);
    return { offset: start, length: charAt(r.offset + r.length) - start, text: r.text };
  });
}

/** Applies replacements (UTF-16 offsets) to a string: used by tests and by the CLI-free check. */
export function applyReplacements(code: string, reps: Replacement[]): string {
  let out = code;
  for (const r of [...reps].sort((a, b) => b.offset - a.offset)) {
    out = out.slice(0, r.offset) + r.text + out.slice(r.offset + r.length);
  }
  return out;
}

/** UTF-8 byte offset of a UTF-16 offset into `code` (for -offset / -length). */
export function byteOffset(code: string, charOffset: number): number {
  return Buffer.byteLength(code.slice(0, charOffset), 'utf8');
}
