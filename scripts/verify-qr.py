#!/usr/bin/env python3
"""Dev-only: render QR codes with web/assets/js/qr.js (via Node) and decode them with OpenCV.
Usage: python3 scripts/verify-qr.py    (needs: node, opencv-python, numpy)"""
import json, subprocess, sys, numpy as np, cv2

import random
random.seed(7)
SAMPLES = [
    "hi",
    "https://encryptsecret.onexportalhq.com/read.html?id=AbCdEfGhIjKlMnOpQrStUv#kR9mXpQv2nBsLw8tYjGhCdAeZuFoIr4NaBcDe",
    "https://encryptsecret.onexportalhq.com/read-pastebin.html?id=" + "A" * 22 + "#" + "B" * 43,
    "unicode: héllo — 你好 🔐 " * 3,
    "x" * 150, "y" * 300, "Z" * 500, "w" * 590,
]
# 12 random strings sized to land in every version 1..20 (byte capacity at level M)
CAP = [0,14,26,42,62,84,106,122,152,180,213,251,287,331,362,412,450,504,560,624,666]
for ver in range(1, 21):
    lo = CAP[ver-1] + 1 if ver > 1 else 1
    for _ in range(12):
        n = random.randint(lo, CAP[ver])
        SAMPLES.append("".join(random.choice("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_=?&#/:.") for _ in range(n)))
js = """
import { encodeQr } from './web/assets/js/qr.js';
const out = JSON.parse(process.argv[1]).map(t => { const q = encodeQr(t); return {v:q.version,size:q.size,m:q.modules.map(r=>r.map(Number))}; });
console.log(JSON.stringify(out));
"""
res = json.loads(subprocess.check_output(["node", "--input-type=module", "-e", js, json.dumps(SAMPLES)]))
det, det2, bad, bad1 = cv2.QRCodeDetector(), cv2.QRCodeDetectorAruco(), 0, 0
for text, r in zip(SAMPLES, res):
    m = np.array(r["m"], dtype=np.uint8)
    img = np.pad((1 - m) * 255, 4, constant_values=255).astype(np.uint8)
    img = cv2.resize(img, None, fx=8, fy=8, interpolation=cv2.INTER_NEAREST)
    ok1 = det.detectAndDecode(img)[0] == text      # classic detector
    ok2 = det2.detectAndDecode(img)[0] == text     # independent ArUco-based detector
    bad1 += not ok1; bad += not ok2
    if not (ok1 and ok2): print(f"  v{r['v']:<2} {len(text.encode()):>3}B  classic={'ok' if ok1 else 'FAIL'}  aruco={'ok' if ok2 else 'FAIL'}")
n = len(SAMPLES)
print(f"{n} symbols, versions 1-20: classic decoder {n-bad1}/{n}, aruco decoder {n-bad}/{n}")
sys.exit(1 if bad else 0)
