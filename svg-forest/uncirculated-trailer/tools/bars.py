# a table by bar on the exact 168 bpm grid: level, bands, and the chord (from chroma).  python bars.py file...
import sys, numpy as np
from analyse import *
args = sys.argv[1:]
B = 60 / 168; NN = ['C','C#','D','Eb','E','F','F#','G','Ab','A','Bb','B']
def chroma(y):
    n = 1 << 15; w = np.hanning(min(len(y), n)); s = np.abs(np.fft.rfft(y[:len(w)] * w, n)); fr = np.fft.rfftfreq(n, 1 / SR); c = np.zeros(12); m = (fr > 60) & (fr < 2000); p = np.round(12 * np.log2(fr[m] / 440) + 69).astype(int) % 12; np.add.at(c, p, s[m] ** 1.5); return c / (c.max() + 1e-9)
def chord(c):
    best = max(((c[r] + .9 * c[(r + q) % 12] + c[(r + 7) % 12] - .5 * np.delete(c, [r, (r + q) % 12, (r + 7) % 12]).mean() * 3, NN[r] + ('' if q == 4 else 'm')) for r in range(12) for q in (3, 4))); return best[1]
for f in args:
    x = load(f); m = x.mean(1); n = len(m); d, dt = spec_flux(m); t = np.arange(len(d)) * dt + 512 / SR; s = np.convolve(d, np.hanning(7) / 3.5, 'same'); lo, mid, hi = band(m, 30, 130), band(m, 300, 3000), band(m, 5000, 14000)
    ph = max((np.interp(p + np.arange(0, int((n / SR - 3) / B)) * B, t, s).mean(), p) for p in np.arange(0, B, .002))[1]
    dl, dtl = flux(lo); tl = np.arange(len(dl)) * dtl + .01; sl = np.convolve(dl, np.hanning(9) / 4, 'same'); half = n / SR * .5; sc = [np.interp(np.arange(ph + j * B, n / SR - 3, 3 * B), tl, sl)[int(half / 3 / B):].mean() for j in range(3)]; ph += int(np.argmax(sc)) * B
    print(f'== {f} beat phase {ph:.3f} (downbeats at {ph:.3f} + k*{3*B:.4f}), low onsets by beat {np.round(sc, 3).tolist()}')
    for k in range(-1, int((n / SR - ph) / (3 * B))):
        a = ph + k * 3 * B; i, j = max(0, int((a - .01) * SR)), int((a + 3 * B - .01) * SR); q = [db(np.sqrt(np.mean(y[i:j]**2))) for y in (m, lo, mid, hi)]; b3 = [db(np.sqrt(np.mean(m[int((a + z * B) * SR):int((a + z * B + .2) * SR)]**2))) if a + z * B > 0 else -99 for z in range(3)]
        print(f'  bar {k:3d} {a:6.2f}s all {q[0]:5.1f} low {q[1]:5.1f} mid {q[2]:5.1f} hi {q[3]:5.1f}  beats {b3[0]:4.0f} {b3[1]:4.0f} {b3[2]:4.0f}  {chord(chroma(m[i:j])):4s} ' + '#' * max(0, int(q[0] + 40)))
