# the comparison's sound: the waltz; the 5.6 game's own sounds, on the frames where the recorded keys set them off; the keys, the words and the crowd. The 4.6 games have no sound, so their side is silent.  -> out/mix.wav
import os, sys, json; T = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../uncirculated-trailer/'); sys.path.insert(0, T)
from kit import *
from scipy.signal import resample_poly
N = round(21 * BAR * SR); buses(N); END = N / SR
heard = lambda shot, m: [c for c in json.load(open(f'keys/{shot}.calls.json')) if c[1] == m]
FIRST, LAST = heard('open', 'lamp')[0][0], heard('ring', 'lamp')[0][0]; LKEY = heard('green', 'lamp')[0][0]          # when the light comes on: the first Counter, the last one, and L
G0 = TB(14)                                                                                                         # the new window opens over the old one

# ---- made here ----
def keycap(down=True): t = tt(.16); y = norm(band(R.standard_normal(len(t)), 1800, 7000)) * np.exp(-t / .0026) + .55 * np.sin(2 * np.pi * (330 if down else 470) * t) * np.exp(-t / .011); k = int(.017 * SR); y[k:] += (.7 if down else .3) * (norm(band(R.standard_normal(len(t)), 300, 2600)) * np.exp(-t / .006))[:-k]; return norm(y)
def tick(): t = tt(.05); return norm(np.sign(np.sin(2 * np.pi * 1480 * t)) * np.exp(-t / .006) + .5 * band(R.standard_normal(len(t)), 3000) * np.exp(-t / .0018))
def typed(s, t, g=-23):                                                                                             # the old game's words: a letter every two frames
    for i, c in enumerate(s): c != ' ' and at('fx', tick(), t + i / 30, g + R.uniform(-1.5, 1), -.55)

# ---- score: the lows step back in the last bar before the light, so that they arrive with it ----
S = load('out/score.wav')[:N]; hp = sosfilt(butter(2, 230, 'high', fs=SR, output='sos'), S, axis=0); u = np.interp(np.arange(N) / SR, [TB(4, 1), TB(5, 1), TB(6) - .012, TB(6) - .010], [0, 1, 1, 0])[:, None]; S = S * (1 - u) + hp * u
BUS['music'] += S * curve([(0, 0), (TB(6) - .05, 0), (TB(6), 1.2), (TB(8), .6), (END, .6)], N)[:, None]

# ---- drums: thin while one side is alone, full when people dance ----
kk, imp, tb_ = kick(), impact(), [tamb() for _ in range(5)]; big, small = [claps(26) for _ in range(6)], [claps(9, .006) for _ in range(6)]; cr = crash()
for b, g in [(6, 0), (14, .5), (18, -.5)]: at('drums', imp, TB(b), -7 + g); at('drums', cr, TB(b), -14 + g)
at('drums', imp, TB(10), -13); at('drums', cr, TB(10), -19)
for b in range(6, 18):
    full = b in (10, 11) or b >= 14
    if b not in (6, 14): at('drums', kk, TB(b), -9.5 if full else -10.5)
    for z in (1, 2):
        if b == 6 or b in (12, 13): continue                                                                       # nothing over the light, the train, or the run up to it
        at('drums', (big if full else small)[R.integers(6)], TB(b, z) - CL, (-11 if full else -16) + (0 if z == 1 else -1.2))
    if b >= 7: [at('drums', tb_[R.integers(5)], TB(b, z), (-29 if z == 0 else -25.5) + R.uniform(-1.5, .5), .35) for z in (0, 1, 2)]
    if full: [at('drums', tb_[R.integers(5)], TB(b, z + .5), -33, .35) for z in (0, 1, 2)]
for z in (0, 1, 2): at('drums', kk, TB(13, z), -11.5 + z * .7)                                                      # the run

# ---- the key, and the words ----
at('fx', keycap(), TB(1), -14); at('fx', keycap(False), TB(7), -16); at('fx', keycap(), TB(10), -3.5); at('fx', keycap(False), TB(10) + 8 / 60, -10)
F = {k: load(T + f'sfx/{k}.mp3') for k in ['crowd', 'dive', 'kids', 'lamp', 'press', 'riser', 'till', 'train']}; F = {k: v / np.abs(v).max() for k, v in F.items()}
side = lambda y, p: y * np.array([np.cos((p + 1) * np.pi / 4), np.sin((p + 1) * np.pi / 4)]) * 2 ** .5
stamp = lambda t, g, p=.4: at('fx', side(fade(F['press'], 0, .1), p), t - .028, g)
stamp(.03, -15, 0); stamp(TB(1), -12.5); stamp(TB(4.67), -12); stamp(TB(9.42), -11.5)
typed('TEN MONTHS', TB(4), -21); typed('NOBODY', TB(6.67), -12); typed('SECOND TRY', TB(9.08), -13.5)
at('fx', neon(), TB(7), -14, .4); at('fx', neon(), TB(15), -14.5, -.3); at('fx', neon(), TB(15) + .02, -14.5, .3)

# ---- the light, twice; the way into it, twice; and the note at the end ----
r = F['riser'][:int(2.095 * SR)]; at('fx', fade(r, .05, .02), TB(6) - 2.09, -9); at('fx', fade(r[int(.55 * SR):], .1, .02), G0 - 1.54, -13)
for t, p in [(FIRST, .4), (LAST, .4)]: at('fx', side(F['till'], p), t + .11 - .012, -5.5); at('fx', side(fade(F['lamp'][:int(.8 * SR)], 0, .55), p), t, -11)
at('fx', side(fade(F['lamp'][:int(.8 * SR)], 0, .55), .4), LKEY, -5.5)
at('fx', F['dive'], G0 + .06 - .643, -12.5)                                                                        # the window opens
w = F['dive'][::-1]; w = w[int(.35 * SR):]; at('fx', fade(w[:int(1.3 * SR)], .2, .03), TB(18) - 1.3, -17); at('fx', fade(F['press'], 0, .1), TB(18) - .028, -6)

# ---- the game's own, from the right until it has the whole screen ----
g = {k: load(f'snd/g-{k}.wav')[:N] for k in ['steps', 'flutter', 'till', 'lamp', 'wind', 'train']}; t = np.arange(N) / SR; p = np.interp(t, [0, G0, G0 + .5], [.4, .4, 0]); LR = np.stack([np.cos((p + 1) * np.pi / 4), np.sin((p + 1) * np.pi / 4)], 1) * 2 ** .5
own = g['steps'] * curve([(0, 11), (TB(6), 11), (TB(6) + .2, 15), (TB(13) - .02, 15), (TB(13), 23), (LAST, 22), (G0, 19), (END, 16)], N)[:, None] + g['flutter'] * dB(4) + g['till'] * dB(-4) + g['lamp'] * curve([(0, 0), (FIRST + 1.4, 0), (TB(9) - .03, -6), (TB(9), -60), (TB(10) - .01, -60), (TB(10), -2), (TB(12) - .02, -8), (TB(12), -60), (LAST - .01, -60), (LAST, 0), (TB(17), -8), (TB(20), -14), (END, -20)], N)[:, None]
own += g['train'] * curve([(0, -80), (TB(12) - .03, -60), (TB(12), 5), (TB(13) - .02, 5), (TB(13), -60), (END, -80)], N)[:, None]
own += g['wind'] * curve([(0, 3), (TB(5), 1), (FIRST, 0), (TB(6) + .1, -60), (TB(9) - .02, -60), (TB(9), 0), (TB(10), -60), (TB(13) - .02, -60), (TB(13), 1), (LAST, 0), (G0 + .1, -60), (END, -60)], N)[:, None]
BUS['game'] += own * LR
z = np.zeros((N, 2)); lay(z, F['train'], TB(12) - .3); BUS['fx'] += side(z, .3) * curve([(0, -80), (TB(12) - .03, -50), (TB(12), -11.5), (TB(13) - .02, -13), (TB(13), -26), (TB(13, 1), -60), (END, -80)], N)[:, None]

# ---- people: nobody is heard until the light has shown them, and the train and the last run are empty again ----
c = F['crowd']; c1, c2 = resample_poly(c, 100, 94, axis=0), resample_poly(c, 100, 107, axis=0)[:, ::-1]
def crowd(y, start, pts): z = np.zeros((N, 2)); lay(z, y, start); BUS['people'][:] += z * curve([(0, -80)] + pts + [(END, -80)], N)[:, None]
crowd(c1, TB(6, .5) - .9, [(TB(6, .3), -60), (TB(6, 2), -17), (TB(7), -12), (TB(8, 2), -14), (TB(9) - .02, -16), (TB(9), -60)])
crowd(c, TB(10) - 1.0, [(TB(10), -60), (TB(10, .7), -12), (TB(11), -8.5), (TB(12) - .02, -8), (TB(12), -60)]); crowd(c2, TB(10) - 3.6, [(TB(10), -60), (TB(10, 1), -14), (TB(12) - .02, -10), (TB(12), -60)])
crowd(c, LAST - .85, [(LAST, -60), (G0 - .05, -16), (G0 + .1, -8), (TB(15), -6.5), (TB(17), -6), (TB(18), -5.5), (TB(19), -10), (TB(20), -17), (TB(20, 2), -40)]); crowd(c2, LAST - 3.2, [(LAST, -60), (G0 + .1, -10), (TB(16), -8), (TB(18), -7), (TB(19), -13), (TB(20), -22), (TB(20, 2), -50)])
crowd(c1, TB(16) - 5.0 * 1.06, [(TB(15), -60), (TB(16), -11), (TB(18), -7.5), (TB(19), -12), (TB(20), -20), (TB(20, 2), -50)]); crowd(F['kids'], TB(15, 1) - .28, [(TB(15), -60), (TB(15, 1), -14), (TB(17), -15), (TB(18), -30)])

mix = sum(BUS.values()); rms = lambda x: 20 * np.log10(np.sqrt((x ** 2).mean()) + 1e-9); print('bar   ' + ' '.join(k.rjust(7) for k in BUS) + '    mix   peak')
for b in range(21): i, j = int(TB(b) * SR), int(TB(b + 1) * SR); print(f'{b:3d}   ' + ' '.join(f'{rms(BUS[k][i:j]):7.1f}' if rms(BUS[k][i:j]) > -90 else '      .' for k in BUS), f'{rms(mix[i:j]):6.1f} {np.abs(mix[i:j]).max():6.2f}')
H = heard('open', 'step')[4][0]; json.dump([[n, b, round(max(0, u), 3), round(v, 3)] for n, b, u, v in [('stamp: SAME PROMPT', 'fx', .0, .12), ('stamp: KEYS', 'fx', TB(1) - .01, TB(1) + .09), ('key W down', 'fx', TB(1), TB(1) + .05), ('footstep', 'game', H, H + .09), ('typed: TEN MONTHS', 'fx', TB(4), TB(4) + .3), ('stamp: APART', 'fx', TB(4.67) - .01, TB(4.67) + .09), ('web flutter', 'game', heard('open', 'flutter')[0][0] + .1, heard('open', 'flutter')[0][0] + .6), ('riser', 'fx', TB(5, 1), FIRST), ('till, first Counter', 'fx', FIRST + .1, FIRST + .3), ('impact', 'drums', TB(6), TB(6) + .3), ('typed: NOBODY', 'fx', TB(6.67), TB(6.67) + .2), ('neon: SOMEBODY', 'fx', TB(7), TB(7) + .18), ('somebody', 'people', TB(7), TB(9)), ('typed: SECOND TRY', 'fx', TB(9.08), TB(9.08) + .3), ('stamp: FIRST TRY', 'fx', TB(9.42) - .01, TB(9.42) + .09), ('key L down', 'fx', TB(10), TB(10) + .05), ('lamp on the green', 'fx', LKEY, LKEY + .3), ('dancers', 'people', TB(11), TB(12)), ('claps', 'drums', TB(11, 1) - .02, TB(11, 1) + .08), ('train', 'fx', TB(12), TB(13)), ('running', 'game', TB(13), LAST), ('till, last Counter', 'fx', LAST + .1, LAST + .3), ('window opens', 'fx', G0 - .15, G0 + .15), ('everybody', 'people', TB(15), TB(18)), ('neon: EVERYBODY', 'fx', TB(15), TB(15) + .18), ('note lands', 'fx', TB(18) - .01, TB(18) + .12)]], open('out/cues.json', 'w'))
save('out/mix.wav', mix); [save(f'out/bus-{k}.wav', v) for k, v in BUS.items()]
