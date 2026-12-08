import test from "node:test";
import assert from "node:assert/strict";
import { encodeQr, _internals as q } from "../web/assets/js/qr.js";

test("data-capacity table matches the QR spec for level M (validates the ECC tables)", () => {
  const spec = [0,16,28,44,64,86,108,124,154,182,216,254,290,334,365,415,453,507,563,627,669];
  for (let v = 1; v <= 20; v++) assert.equal(q.dataCodewords(v), spec[v], `version ${v}`);
});
test("sizes and finder patterns", () => {
  const { size, version, modules } = encodeQr("https://example.com");
  assert.equal(size, version * 4 + 17);
  for (const [x, y] of [[0, 0], [size - 7, 0], [0, size - 7]]) {
    assert.ok(modules[y][x] && modules[y + 6][x + 6] && modules[y + 3][x + 3] && !modules[y + 1][x + 1]);
  }
});
test("capacity limit", () => {
  assert.doesNotThrow(() => encodeQr("x".repeat(600)));
  assert.throws(() => encodeQr("x".repeat(700)), RangeError);
});

test("alignment-pattern positions match the QR spec table (versions 1–20)", () => {
  const spec = { 1: [], 2: [6,18], 3: [6,22], 4: [6,26], 5: [6,30], 6: [6,34], 7: [6,22,38], 8: [6,24,42], 9: [6,26,46],
    10: [6,28,50], 11: [6,30,54], 12: [6,32,58], 13: [6,34,62], 14: [6,26,46,66], 15: [6,26,48,70], 16: [6,26,50,74],
    17: [6,30,54,78], 18: [6,30,56,82], 19: [6,30,58,86], 20: [6,34,62,90] };
  for (const [v, pos] of Object.entries(spec)) assert.deepEqual(q.alignmentPositions(Number(v)), pos, `version ${v}`);
});
