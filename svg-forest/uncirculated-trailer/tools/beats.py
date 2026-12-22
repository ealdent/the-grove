# true beat times of the take: onset of each beat found in two bands, then a robust line through each section.  python beats.py file
import sys, numpy as np
from analyse import *
ARG = sys.argv[1:]; f = ARG[0]
B = 60 / 168; x = load(f).mean(1)
def onset_curve(y, hop=48, win=256):
    n = (len(y) - win) // hop; idx = np.arange(win)[None] + hop * np.arange(n)[:, None]; M = np.abs(np.fft.rfft(y[idx] * np.hanning(win), axis=1)); L = np.log1p(M * 200); d = np.maximum(0, L[4:] - L[:-4]).mean(1); d = np.convolve(d, np.hanning(9) / 4, 'same'); return d, (np.arange(len(d)) * hop + win / 2 + 2 * hop) / SR
hi, t = onset_curve(band(x, 1500, 12000)); mid, _ = onset_curve(band(x, 350, 5000))
rows = []
P0 = float(ARG[1]) if len(ARG) > 1 else .024; NB = int(ARG[2]) if len(ARG) > 2 else 35
for k in range(0, NB * 3):
    g = P0 + k * B; r = []
    for d in (hi, mid):
        m = (t > g - .10) & (t < g + .13); j = np.argmax(d[m]); r.append((t[m][j] - g, d[m][j] / (np.median(d[m]) + 1e-6)))
    rows.append((k, r))
for k in range(0, NB * 3, 3): print(f'bar {k//3:2d}  ' + '   '.join(f'hi {rows[k+z][1][0][0]*1000:5.0f} ({rows[k+z][1][0][1]:3.0f}) mid {rows[k+z][1][1][0]*1000:5.0f} ({rows[k+z][1][1][1]:3.0f})' for z in range(3)))
