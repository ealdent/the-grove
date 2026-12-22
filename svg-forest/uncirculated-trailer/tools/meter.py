# is it in two, three or four? beat-synchronous strengths, and how well they repeat at each lag.  python meter.py file...
import sys, numpy as np
from analyse import *
args = sys.argv[1:]
for f in args:
    x = load(f); m = x.mean(1); n = len(m); hop = SR // 100; e = np.array([np.sqrt(np.mean(m[i:i+hop]**2)) for i in range(0, n - hop, hop)]); first = np.argmax(db(e) > -45) / 100
    print('==', f, f'head {first:.2f}'); d, dt = spec_flux(m); B = {'low': band(m, 30, 130), 'mid': band(m, 300, 3000), 'high': band(m, 5000, 14000)}
    for a, b in ((first + .1, 10.8), (13.2, 27)):
        P, ph, q = grid(d, dt, a, b, .30, .46); k = np.arange(int((b - ph) / P)); T = ph + k * P; F = []
        for name, y in B.items():
            v = np.array([np.sqrt(np.mean(y[int((t - .02) * SR):int((t + .13) * SR)]**2)) for t in T]); F.append(db(v) - np.median(db(v)))
        F = np.array(F); ac = {}
        for L in (2, 3, 4, 5, 6, 8, 9, 12): u, w = F[:, L:], F[:, :-L]; ac[L] = round(float(np.mean([np.corrcoef(u[i], w[i])[0, 1] for i in range(3)])), 2)
        print(f'  {a:.1f}-{b:.1f} beat {P:.4f} ({60/P:.1f} bpm) contrast {q:.2f}; repeats at lag {ac}'); pr = {M: [np.round([F[i][j::M].mean() for j in range(M)], 1).tolist() for i in range(3)] for M in (3, 4)}; print('   low/mid/high by beat of 3', pr[3]); print('   low/mid/high by beat of 4', pr[4])
