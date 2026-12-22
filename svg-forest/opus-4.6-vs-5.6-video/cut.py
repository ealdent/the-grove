# the first film's take of the waltz, cut to 21 bars: the quiet strings from its bar 10, the drop on bar 6, a splice on bar 14 (its bar 23 is an A chord, its bar 30 is D minor), the last chord on bar 18, and the music box over it.  -> out/score.wav
import os, sys, numpy as np
T = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../uncirculated-trailer/'); sys.path.insert(0, T)
from score import load, save, seg, seg2, lay, curve, reverb, SR, BAR, BEAT, P0
x = load(T + 'music/f-s99.mp3'); out = np.zeros((round(21 * BAR * SR), 2)); PRE = .010
A, A2, B = seg(x, 10, 16), seg2(x, 16, 24), seg2(x, 30, 37)
lay(out, A * curve([(0, 8), (3.4 * BAR, 7), (4 * BAR, 1.4), (5.7 * BAR, 2), (6 * BAR, 1)], len(A))[:, None], -PRE); lay(out, A2, 6 * BAR - PRE); lay(out, B, 14 * BAR - PRE)
lay(out, reverb(seg2(x, 34, 35, post=.25), 3.4), 18 * BAR - PRE, .55)                    # a hall for the last chord
box = seg(x, 2, 3, post=.02); a5 = x[int((P0 + 3 * BAR - .01) * SR):int((P0 + 3 * BAR + BEAT * .97) * SR)].copy(); a5[:480] *= np.linspace(0, 1, 480)[:, None]; m = int(.09 * SR); a5[-m:] *= np.linspace(1, 0, m)[:, None] ** 1.5
tag = np.zeros((int(3.2 * SR), 2)); lay(tag, box, 0); lay(tag, a5, BAR); lay(out, tag, 19 * BAR - PRE, 10 ** (9.5 / 20)); lay(out, reverb(tag, 2.4, 9, 7000), 19 * BAR - PRE, 10 ** (3.5 / 20))
e = int(.18 * SR); out[-e:] *= np.linspace(1, 0, e)[:, None]                             # the room's last breath, so the file does not stop on a step
save('out/score.wav', out); print('score', len(out) / SR, 's, peak', round(float(np.abs(out).max()), 3))
