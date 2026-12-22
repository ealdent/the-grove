# which notes sound on each beat: peaks of a long window after each beat, named.  python notes.py file firstbar lastbar
import sys, numpy as np
from analyse import *
args = sys.argv[1:]
NN = ['C','C#','D','Eb','E','F','F#','G','Ab','A','Bb','B']; B = 60/168; P0 = .024
x = load(args[0]).mean(1); a, b = int(args[1]), int(args[2]); div = int(args[3]) if len(args) > 3 else 1
for k in range(a, b + 1):
    out = []
    for z in range(3 * div):
        t = P0 + (k * 3 + z / div) * B; i = int((t + .012) * SR); w = int(B / div * SR * .95) if div > 1 else int(B * SR * .9); y = x[max(0, i):i + w]; n = 1 << 16; s = np.abs(np.fft.rfft(y * np.hanning(len(y)), n)); fr = np.fft.rfftfreq(n, 1 / SR); m = (fr > 90) & (fr < 2600); s = s * m; pk = []
        for _ in range(6):
            j = int(np.argmax(s)); v = s[j]
            if v <= 0: break
            pk.append((fr[j], v)); q = (fr > fr[j] * .965) & (fr < fr[j] * 1.036); s[q] = 0
        top = pk[0][1]; out.append(' '.join(f"{NN[int(round(12*np.log2(f/440)+69))%12]}{int(round(12*np.log2(f/440)+69))//12-1}" for f, v in pk if v > top * .22))
    print(f'bar {k:2d} ' + ' | '.join(f'{o:26s}' for o in out))
