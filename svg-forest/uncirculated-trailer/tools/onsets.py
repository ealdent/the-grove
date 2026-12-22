# onsets in bars: python onsets.py file t0 bar [from to]
import sys, numpy as np
from analyse import *
args = sys.argv[1:]
f, t0, bar = args[0], float(args[1]), float(args[2]); a, b = (float(args[3]), float(args[4])) if len(args) > 4 else (0, 99)
x = load(f).mean(1); lo, hi = band(x, 30, 130), band(x, 4000, 14000)
def peaks(y, th, name):
    e = np.array([np.sqrt(np.mean(y[i:i+480]**2)) for i in range(0, len(y) - 480, 240)]); l = db(e); r = l[4:] - np.array([l[i:i+4].min() for i in range(len(l) - 4)]); p, _ = find_peaks(np.maximum(0, r), height=th, distance=24)
    return [(i * 240 / SR + .02, r[i], l[min(len(l) - 1, i + 6)]) for i in p]
for name, y, th in (('all', x, 7), ('low', lo, 9), ('high', hi, 10)):
    print(name, '  '.join(f'{(t - t0) / bar:.2f}({r:.0f},{v:.0f})' for t, r, v in peaks(y, th, name) if a <= (t - t0) / bar <= b))
