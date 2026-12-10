import test from "node:test";
import assert from "node:assert/strict";
import { formatBytes, safeFileName } from "../web/assets/js/files.js";
import { tokenize, detectLanguage, LANGUAGES, isKnownLanguage } from "../web/assets/js/highlight.js";

test("formatBytes", () => {
  assert.deepEqual([0, 1023, 1024, 1536, 20_480, 3 * 1024 * 1024].map(formatBytes), ["0 B", "1023 B", "1.0 KB", "1.5 KB", "20 KB", "3.0 MB"]);
});

test("safeFileName neutralises path tricks, bidi spoofing, reserved names and long names", () => {
  assert.equal(safeFileName("../../etc/passwd"), "_.._etc_passwd");
  assert.equal(safeFileName("C:\\Windows\\evil.exe"), "C__Windows_evil.exe");
  assert.equal(safeFileName("invoice\u202Efdp.exe"), "invoicefdp.exe");          // RTL override removed
  assert.equal(safeFileName(".bashrc"), "bashrc");
  assert.equal(safeFileName("CON.txt"), "_CON.txt");
  assert.equal(safeFileName("name \u0000with\u0007ctrl.txt"), "name withctrl.txt");
  assert.equal(safeFileName("   ..  "), "attachment");
  assert.equal(safeFileName(""), "attachment"); assert.equal(safeFileName(null, "x"), "x");
  const long = safeFileName("a".repeat(300) + ".pdf"); assert.equal(long.length, 120); assert.ok(long.endsWith(".pdf"));
  assert.equal(safeFileName("Q3 report — final (2).pdf"), "Q3 report — final (2).pdf");
});

const SAMPLES = {
  javascript: 'const x = `a ${b}` + "s\\"q" + \'t\'; // c\n/* b */ function f(a){ return a ? 0x1F : 1.5e3 } class Foo {}',
  typescript: "interface A { x: number }\nconst y: string = 'z' as const;",
  python: '@dec\ndef f(self):\n    """doc\n    string"""\n    return None  # c\nx = 0b101',
  json: '{"a": [1, -2.5e3, true, null], "b": {"c": "d\\"e"}}',
  html: '<!-- c --><!DOCTYPE html><div class="a" id=b data-x=\'1\'>&amp;text<br/></div>',
  css: '@media (min-width: 10px) { .a > b:hover { color: #fff !important; margin: -1.5rem; background: var(--x) } } /* c */',
  bash: '#!/bin/bash\nif [ -f "$HOME/x" ]; then echo ${VAR} --flag -v; fi # c',
  sql: "SELECT a, COUNT(*) FROM t WHERE x = 'it''s' -- c\nGROUP BY a;",
  php: '<?php $x = "s"; // c\nif ($x) { echo $x; }',
  java: '@Override public class A { void f() { System.out.println("x"); } }',
  csharp: 'using System; namespace A { class B { int x = 1; } }', c: '#include <stdio.h>\nint main(void){ char c = \'a\'; return 0; }',
  cpp: 'template<typename T> class A { public: virtual void f() = 0; };', go: 'package main\nfunc main() { x := `raw`; defer f() }',
  rust: "fn main<'a>(x: &'a str) { let mut y = 1; }", yaml: "# c\nkey: value\nlist:\n  - a: 1\n  - \"b\": true\nurl: http://x.y/#z",
};

test("every language: tokens always concatenate back to the exact input (lossless)", () => {
  for (const { id } of LANGUAGES) {
    const text = SAMPLES[id] ?? "plain text\nline 2";
    assert.equal(tokenize(text, id).map((t) => t[1]).join(""), text, id);
  }
});

test("lossless under hostile/garbage input (fuzz)", () => {
  const alphabet = "\"'`\\/*#<>!=-{}()[]$@:;. \n\tabcXYZ019&%?";
  let seed = 42; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
  for (let n = 0; n < 400; n++) {
    const text = Array.from({ length: 1 + Math.floor(rnd() * 120) }, () => alphabet[Math.floor(rnd() * alphabet.length)]).join("");
    for (const { id } of LANGUAGES) assert.equal(tokenize(text, id).map((t) => t[1]).join(""), text, `${id}: ${JSON.stringify(text)}`);
  }
});

const cls = (text, lang) => tokenize(text, lang).filter((t) => t[0]).map((t) => `${t[0]}:${t[1]}`);
test("token classes (spot checks)", () => {
  assert.deepEqual(cls('const a = "s" // c', "javascript"), ["kw:const", 'str:"s"', "com:// c"]);
  assert.deepEqual(cls('{"k": 1, "v": "x", "n": null}', "json"), ["attr:\"k\"", "num:1", "attr:\"v\"", 'str:"x"', 'attr:"n"', "lit:null"]);
  assert.ok(cls("def f(self): return None", "python").includes("kw:def") && cls("def f(self): return None", "python").includes("lit:None"));
  assert.ok(cls("select 1 from t", "sql").includes("kw:select"), "SQL keywords are case-insensitive");
  assert.ok(cls("SELECT 1 FROM t", "sql").includes("kw:FROM"));
  assert.ok(cls('<a href="x">y</a>', "html").includes("attr:href") && cls('<a href="x">y</a>', "html").includes('str:"x"'));
  assert.ok(cls("a { color: #fff; }", "css").includes("attr:color") && cls("a { color: #fff; }", "css").includes("num:#fff"));
  assert.ok(cls("echo $HOME --x", "bash").includes("attr:$HOME") && cls("echo $HOME --x", "bash").includes("type:--x"));
  assert.deepEqual(cls("key: true # c", "yaml"), ["attr:key", "lit:true", "com:# c"]);
});

test("unterminated strings stop at end of line instead of swallowing the file", () => {
  const t = tokenize("x = 'oops\ny = 2", "python");
  assert.ok(t.some((x) => x[0] === "num" && x[1] === "2"), "line 2 is still tokenised normally");
});

test("unknown/plain languages and oversized input are not tokenised (and not slow)", () => {
  assert.deepEqual(tokenize("a b", "nope"), [[null, "a b"]]); assert.deepEqual(tokenize("a b", "plain"), [[null, "a b"]]);
  assert.deepEqual(tokenize("", "javascript"), []);
  const big = "const x = 1; // hello\n".repeat(900); // ~20k chars, the paste maximum
  const t0 = performance.now(); tokenize(big, "javascript"); assert.ok(performance.now() - t0 < 250, "20k chars tokenise in < 250 ms");
  assert.deepEqual(tokenize("x".repeat(300_001), "javascript").length, 1);
});

test("detectLanguage", () => {
  const cases = { json: '{"a":1}', html: "<!DOCTYPE html><html></html>", sql: "SELECT * FROM users WHERE id = 1", python: "import os\ndef f():\n  pass",
    javascript: "const a = () => 1;", typescript: "interface A { x: number }\nconst a: string = 'x';", bash: "#!/bin/bash\necho hi", php: "<?php echo 1;",
    go: "package main\nfunc main() {}", rust: "fn main() { let mut x = 1; }", java: "public class A { }", csharp: "using System;\nclass A {}", c: "#include <stdio.h>\nint main(){}",
    cpp: "#include <iostream>\nint main(){ std::cout << 1; }", css: ".a { color: red; }", yaml: "name: x\nversion: 1\n", plain: "just some words here" };
  for (const [want, text] of Object.entries(cases)) assert.equal(detectLanguage(text), want, want);
  assert.equal(detectLanguage(""), "plain"); assert.equal(detectLanguage("{broken json"), "plain");
  for (const l of LANGUAGES) assert.ok(l.id === "auto" || isKnownLanguage(l.id));
});
