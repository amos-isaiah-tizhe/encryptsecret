// Dependency-free syntax highlighter for pastes (no library needed, nothing loaded from a CDN).
//   tokenize(text, lang) → [[cls|null, text], …]   — concatenating the texts always gives back `text`
//   renderCode(el, text, lang)                       — builds DOM with textContent only (never innerHTML)
//   detectLanguage(text)                             — heuristic used for "Auto-detect"
// It is a lexer, not a parser: good enough to make code readable, deliberately small and fast.

export const LANGUAGES = [
  { id: "auto", label: "Auto-detect" }, { id: "plain", label: "Plain text" },
  { id: "javascript", label: "JavaScript" }, { id: "typescript", label: "TypeScript" }, { id: "python", label: "Python" },
  { id: "json", label: "JSON" }, { id: "html", label: "HTML / XML" }, { id: "css", label: "CSS" },
  { id: "bash", label: "Shell / Bash" }, { id: "sql", label: "SQL" }, { id: "php", label: "PHP" },
  { id: "java", label: "Java" }, { id: "csharp", label: "C#" }, { id: "c", label: "C" }, { id: "cpp", label: "C++" },
  { id: "go", label: "Go" }, { id: "rust", label: "Rust" }, { id: "yaml", label: "YAML" },
];
const KNOWN = new Set(LANGUAGES.map((l) => l.id).filter((id) => id !== "auto" && id !== "plain"));
export const isKnownLanguage = (id) => KNOWN.has(id) || id === "plain";

const W = (s) => new Set(s.split(/\s+/).filter(Boolean));
const JS_KW = "break case catch class const continue debugger default delete do else export extends finally for from function if import in instanceof let new of return static super switch throw try typeof var void while with yield async await get set";
const C_KW = "auto break case char const continue default do double else enum extern float for goto if inline int long register restrict return short signed sizeof static struct switch typedef union unsigned void volatile while";
const KW = {
  javascript: W(JS_KW), typescript: W(JS_KW + " interface type enum implements namespace declare abstract readonly private protected public as is keyof infer satisfies"),
  python: W("and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case"),
  java: W("abstract assert break case catch class continue default do else enum extends final finally for if implements import instanceof interface native new package private protected public return static super switch synchronized this throw throws transient try void volatile while var record"),
  csharp: W("abstract as base break case catch class const continue default delegate do else enum event explicit extern finally fixed for foreach goto if implicit in interface internal is lock namespace new operator out override params private protected public readonly ref return sealed sizeof static struct switch this throw try typeof unsafe using virtual void volatile while var async await record"),
  c: W(C_KW), cpp: W(C_KW + " class namespace template typename using virtual new delete public private protected operator try catch throw constexpr nullptr this bool override final explicit friend mutable noexcept"),
  go: W("break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var"),
  rust: W("as async await break const continue crate dyn else enum extern fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait type unsafe use where while"),
  php: W("abstract and array as break callable case catch class clone const continue declare default do echo else elseif empty extends final finally fn for foreach function global if implements include include_once instanceof interface isset list namespace new or print private protected public require require_once return static switch throw trait try unset use var while xor yield"),
  bash: W("if then else elif fi for while until do done case esac in function select time return exit break continue export local readonly unset set shift source alias cd echo printf read test eval exec trap"),
  sql: W("select from where and or not in is null like between join inner left right outer full cross on group by order having limit offset insert into values update set delete create table alter drop index view primary key foreign references unique default check constraint distinct union all as case when then else end exists asc desc with begin commit rollback truncate add column database if cascade returning"),
};
const LIT = {
  javascript: W("true false null undefined NaN Infinity this"), typescript: W("true false null undefined NaN Infinity this"),
  python: W("True False None self cls"), java: W("true false null this"), csharp: W("true false null"), c: W("NULL true false"), cpp: W("NULL true false nullptr"),
  go: W("true false nil iota"), rust: W("true false"), php: W("true false null TRUE FALSE NULL"), sql: W("true false null"), yaml: W("true false null yes no on off ~"),
};
const SLASH = { line: ["//"], block: [["/*", "*/"]] };
const CFG = {
  javascript: { ...SLASH, str: ["`", '"', "'"] }, typescript: { ...SLASH, str: ["`", '"', "'"] },
  python: { line: ["#"], str: ['"""', "'''", '"', "'"], deco: true }, java: { ...SLASH, str: ['"', "'"], deco: true }, csharp: { ...SLASH, str: ['"', "'"] },
  c: { ...SLASH, str: ['"', "'"] }, cpp: { ...SLASH, str: ['"', "'"] }, go: { ...SLASH, str: ["`", '"', "'"] }, rust: { ...SLASH, str: ['"'] },
  php: { line: ["//", "#"], block: [["/*", "*/"]], str: ['"', "'"], vars: true }, bash: { line: ["#"], str: ['"', "'", "`"], vars: true, flags: true },
  sql: { line: ["--"], block: [["/*", "*/"]], str: ["'", '"'], ci: true }, yaml: { line: ["#"], str: ['"', "'"] },
};
const NUM = /(?:0[xX][0-9a-fA-F_]+|0[bB][01_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?)[A-Za-z]*/y;
const IDENT = /[A-Za-z_$][\w$]*/y;
const sticky = (re, text, i) => { re.lastIndex = i; return re.exec(text); };

function makeOut() {
  const out = [];
  return { out, add(cls, s) { if (!s) return; const last = out[out.length - 1]; if (last && last[0] === cls) last[1] += s; else out.push([cls, s]); } };
}
function readString(text, i, q, add) {
  const multi = q.length === 3 || q === "`";
  let j = i + q.length;
  while (j < text.length) {
    const ch = text[j];
    if (ch === "\\") { j += 2; continue; }
    if (text.startsWith(q, j)) { j += q.length; break; }
    if (ch === "\n" && !multi) break;        // unterminated single-line string: stop at end of line
    j++;
  }
  j = Math.min(j, text.length);
  add("str", text.slice(i, j));
  return j;
}

function scanGeneric(text, lang) {
  const kw = KW[lang] ?? new Set(), lit = LIT[lang] ?? new Set(), cfg = CFG[lang] ?? {};
  const { out, add } = makeOut(); const n = text.length; let i = 0;
  while (i < n) {
    const c = text[i];
    const lc = cfg.line?.find((t) => text.startsWith(t, i));
    if (lc) { let j = text.indexOf("\n", i); if (j < 0) j = n; add("com", text.slice(i, j)); i = j; continue; }
    const bc = cfg.block?.find(([o]) => text.startsWith(o, i));
    if (bc) { let j = text.indexOf(bc[1], i + bc[0].length); j = j < 0 ? n : j + bc[1].length; add("com", text.slice(i, j)); i = j; continue; }
    const q = cfg.str?.find((t) => text.startsWith(t, i));
    if (q) { i = readString(text, i, q, add); continue; }
    if (cfg.vars && c === "$") { const m = sticky(/\$(?:\{[^}\n]*\}|[A-Za-z_]\w*|[0-9@#?*$!-])/y, text, i); if (m) { add("attr", m[0]); i += m[0].length; continue; } }
    if (cfg.deco && c === "@") { const m = sticky(/@[\w.]+/y, text, i); if (m) { add("type", m[0]); i += m[0].length; continue; } }
    if (cfg.flags && c === "-" && /\s/.test(text[i - 1] ?? " ")) { const m = sticky(/--?[A-Za-z][\w-]*/y, text, i); if (m) { add("type", m[0]); i += m[0].length; continue; } }
    if (c >= "0" && c <= "9" && !/[\w$]/.test(text[i - 1] ?? " ")) { const m = sticky(NUM, text, i); if (m) { add("num", m[0]); i += m[0].length; continue; } }
    if (/[A-Za-z_$]/.test(c)) {
      const w = sticky(IDENT, text, i)[0], k = cfg.ci ? w.toLowerCase() : w;
      let cls = null;
      if (kw.has(k)) cls = "kw"; else if (lit.has(w)) cls = "lit";
      else if (/^\s*\(/.test(text.slice(i + w.length, i + w.length + 40))) cls = "fn";
      else if (lang !== "bash" && lang !== "sql" && /^[A-Z][a-z]/.test(w)) cls = "type";
      add(cls, w); i += w.length; continue;
    }
    add(null, c); i++;
  }
  return out;
}

function scanJson(text) {
  const { out, add } = makeOut(); const n = text.length; let i = 0;
  while (i < n) {
    const c = text[i];
    if (c === '"') {
      const m = sticky(/"(?:[^"\\\n]|\\.)*"?/y, text, i);
      const isKey = /^\s*:/.test(text.slice(i + m[0].length, i + m[0].length + 20));
      add(isKey ? "attr" : "str", m[0]); i += m[0].length; continue;
    }
    const num = c === "-" || (c >= "0" && c <= "9") ? sticky(/-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/y, text, i) : null;
    if (num) { add("num", num[0]); i += num[0].length; continue; }
    const lit = /[tfn]/.test(c) ? sticky(/true|false|null/y, text, i) : null;
    if (lit) { add("lit", lit[0]); i += lit[0].length; continue; }
    add(null, c); i++;
  }
  return out;
}

function scanMarkup(text) {
  const { out, add } = makeOut(); const n = text.length; let i = 0;
  while (i < n) {
    if (text.startsWith("<!--", i)) { let j = text.indexOf("-->", i + 4); j = j < 0 ? n : j + 3; add("com", text.slice(i, j)); i = j; continue; }
    if (text[i] === "<" && /[A-Za-z/!?]/.test(text[i + 1] ?? "")) {
      const open = sticky(/<\/?|<[!?]/y, text, i)[0]; add("kw", open); i += open.length;
      const name = sticky(/[A-Za-z][\w:.-]*/y, text, i); if (name) { add("kw", name[0]); i += name[0].length; }
      while (i < n && text[i] !== ">") {
        const ws = sticky(/\s+/y, text, i); if (ws) { add(null, ws[0]); i += ws[0].length; continue; }
        const q = text[i] === '"' || text[i] === "'" ? sticky(text[i] === '"' ? /"[^"]*"?/y : /'[^']*'?/y, text, i) : null;
        if (q) { add("str", q[0]); i += q[0].length; continue; }
        if (text[i] === "=" || text[i] === "/" || text[i] === "?") { add(null, text[i]); i++; continue; }
        const a = sticky(/[^\s=/>"']+/y, text, i); if (a) { add("attr", a[0]); i += a[0].length; } else { add(null, text[i]); i++; }
      }
      if (i < n) { add("kw", ">"); i++; }
      continue;
    }
    const ent = text[i] === "&" ? sticky(/&#?\w+;/y, text, i) : null;
    if (ent) { add("num", ent[0]); i += ent[0].length; continue; }
    add(null, text[i]); i++;
  }
  return out;
}

function scanCss(text) {
  const { out, add } = makeOut(); const n = text.length; let i = 0, depth = 0;
  while (i < n) {
    const c = text[i];
    if (text.startsWith("/*", i)) { let j = text.indexOf("*/", i + 2); j = j < 0 ? n : j + 2; add("com", text.slice(i, j)); i = j; continue; }
    if (c === '"' || c === "'") { i = readString(text, i, c, add); continue; }
    if (c === "{") { depth++; add(null, c); i++; continue; }
    if (c === "}") { depth = Math.max(0, depth - 1); add(null, c); i++; continue; }
    if (c === "@") { const m = sticky(/@[\w-]+/y, text, i); if (m) { add("kw", m[0]); i += m[0].length; continue; } }
    if (c === "!") { const m = sticky(/!\s*important/y, text, i); if (m) { add("kw", m[0]); i += m[0].length; continue; } }
    if (c === "#" && depth > 0) { const m = sticky(/#[0-9a-fA-F]{3,8}\b/y, text, i); if (m) { add("num", m[0]); i += m[0].length; continue; } }
    if (/[\d.]/.test(c) || (c === "-" && /[\d.]/.test(text[i + 1] ?? ""))) { const m = sticky(/-?(?:\d+\.?\d*|\.\d+)(?:%|[A-Za-z]+)?/y, text, i); if (m) { add("num", m[0]); i += m[0].length; continue; } }
    if (/[A-Za-z_-]/.test(c)) {
      const w = sticky(/-{0,2}[A-Za-z_][\w-]*/y, text, i); if (!w) { add(null, c); i++; continue; }
      const after = text.slice(i + w[0].length, i + w[0].length + 30);
      let cls = null;
      if (depth === 0) cls = "type";
      else if (/^\s*:(?!:)/.test(after)) cls = "attr";
      else if (/^\(/.test(after)) cls = "fn";
      add(cls, w[0]); i += w[0].length; continue;
    }
    add(null, c); i++;
  }
  return out;
}

function scanYaml(text) {
  const { out, add } = makeOut();
  text.split(/(?<=\n)/).forEach((line) => {
    const m = line.match(/^(\s*(?:-\s+)*)("[^"]*"|'[^']*'|[^\s:#'"-][^:#]*?|-[^\s:#][^:#]*?)(\s*:)(?=\s|$)/);
    let rest = line;
    if (m) { add(null, m[1]); add("attr", m[2]); add(null, m[3]); rest = line.slice(m[0].length); }
    for (const [cls, s] of scanGeneric(rest, "yaml")) add(cls, s);
  });
  return out;
}

export function tokenize(text, lang) {
  if (!text) return [];
  if (text.length > 300_000 || !KNOWN.has(lang)) return [[null, text]];
  if (lang === "json") return scanJson(text);
  if (lang === "html") return scanMarkup(text);
  if (lang === "css") return scanCss(text);
  if (lang === "yaml") return scanYaml(text);
  return scanGeneric(text, lang);
}

export function detectLanguage(text) {
  const t = String(text).trim();
  if (!t) return "plain";
  const head = t.slice(0, 4000);
  if (/^<\?php/.test(head)) return "php";
  if (/^#!.*\b(ba|z|da)?sh\b/.test(head)) return "bash";
  if (/^#!.*python/.test(head)) return "python";
  if (/^[[{]/.test(head)) { try { JSON.parse(t); return "json"; } catch { /* not JSON */ } }
  if (/^\s*<(?:!doctype|html|head|body|\?xml|svg)\b/i.test(head) || (head.match(/<\/?[a-z][\w-]*(?:\s[^>]*)?>/gi) || []).length >= 3) return "html";
  if (/^\s*(select|insert\s+into|update|delete\s+from|create\s+(table|index|view)|alter\s+table|drop\s+table|with)\b[\s\S]*\b(from|into|table|set|values|where|as)\b/i.test(head)) return "sql";
  if (/^\s*package\s+\w+/m.test(head) || /\bfunc\s+(\(\w+\s+\*?\w+\)\s*)?\w+\(/.test(head)) return "go";
  if (/\bfn\s+\w+\s*[(<]|\blet\s+mut\b|\buse\s+std::|\bimpl\b.*\{/.test(head)) return "rust";
  if (/^\s*using\s+System\b|\bnamespace\s+\w+|Console\.Write/m.test(head)) return "csharp";
  if (/\bpublic\s+(static\s+)?(class|void|interface)\b|System\.out\.print/.test(head)) return "java";
  if (/#include\s*<[^>]+>/.test(head)) return /\bstd::|\bcout\b|\bclass\b|\btemplate\s*</.test(head) ? "cpp" : "c";
  if (/^\s*(def\s+\w+\s*\(|class\s+\w+.*:\s*$|import\s+\w+|from\s+[\w.]+\s+import\b|print\()/m.test(head) && !/[;{]\s*$/m.test(head)) return "python";
  if (/:\s*(string|number|boolean|void|any)\b|\binterface\s+\w+\s*\{|\btype\s+\w+\s*=/.test(head) && /\b(const|let|function|=>|import|export)\b/.test(head)) return "typescript";
  if (/\b(const|let|var|function)\b|=>|console\.\w+\(|require\(|module\.exports/.test(head)) return "javascript";
  if (/^\s*[^{}\n]+\{[^{}]*:[^{}]*;?\s*\}/m.test(head) && !/\b(function|return)\b/.test(head)) return "css";
  if ((head.match(/^\s*(-\s+)?[\w."'-]+:(\s|$)/gm) || []).length >= 2 && !/[;{}]/.test(head)) return "yaml";
  if (/^\s*(sudo|apt(-get)?|npm|npx|pip3?|git|cd|ls|echo|export|curl|wget|docker|chmod|mkdir)\b|\$\(/m.test(head)) return "bash";
  return "plain";
}

/** Builds <pre><code> with one block-level <span class="code-line"> per line (CSS draws the line numbers). */
export function renderCode(container, text, lang) {
  const pre = document.createElement("pre"); pre.className = "code-view";
  const code = document.createElement("code");
  const newLine = () => Object.assign(document.createElement("span"), { className: "code-line" });
  let line = newLine();
  for (const [cls, s] of tokenize(String(text).replace(/\r\n?/g, "\n"), lang)) {
    s.split("\n").forEach((part, idx) => {
      if (idx > 0) { code.append(line); line = newLine(); }
      if (!part) return;
      if (cls) { const sp = document.createElement("span"); sp.className = `tok-${cls}`; sp.textContent = part; line.append(sp); }
      else line.append(part);
    });
  }
  code.append(line); pre.append(code);
  container.replaceChildren(pre);
}
