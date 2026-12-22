# where the peak of a sound effect is, its length, its colour and its level every 50 ms.  python sfxlook.py file...
import sys, numpy as np
from analyse import *
fs = sys.argv[1:]
for f in fs:
    x = load(f); m = x.mean(1); n = len(m); h = int(.05 * SR); e = [db(np.sqrt(np.mean(m[i:i+h]**2))) for i in range(0, n - h + 1, h)]; pk = int(np.argmax(np.abs(m))) / SR
    s = np.abs(np.fft.rfft(m)); fr = np.fft.rfftfreq(n, 1/SR); c = (s*s*fr).sum() / (s*s).sum(); lows = 10*np.log10((s[(fr>30)&(fr<150)]**2).sum() / (s**2).sum() + 1e-9)
    print(f'{f:18s} {n/SR:.2f}s peak {db(np.abs(x).max()):.1f} at {pk:.3f}s centroid {c:.0f}Hz lows {lows:.0f}dB'); print('   ' + ' '.join(f'{v:.0f}' for v in e))
