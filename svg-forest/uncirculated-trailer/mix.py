# the film's sound: score + drums and small sounds made here + sfx/ + the game's own sounds, all on the 168 bpm grid.  -> out/mix.wav (then master.sh)
from kit import *
N = int(30 * SR); buses(N)

# ---- score: the lows step back in the last bar before the lamp, so that they arrive with it ----
S = load('out/score.wav')[:N]; hp = sosfilt(butter(2, 230, 'high', fs=SR, output='sos'), S, axis=0); u = np.interp(np.arange(N) / SR, [TB(8, 1), TB(9, 1), TB(10) - .012, TB(10) - .010], [0, 1, 1, 0])[:, None]; S = S * (1 - u) + hp * u
duck = curve([(0, 0), (TB(4) - .02, 0), (TB(4), -1), (TB(6), -1), (TB(6) + .1, 0), (TB(10) - .05, 0), (TB(10), 1.2), (TB(12), .6), (TB(28), .6)], N); BUS['music'] += S * duck[:, None]

# ---- drums ----
kk, imp, tb_ = kick(), impact(), [tamb() for _ in range(5)]; big, small = [claps(26) for _ in range(6)], [claps(9, .006) for _ in range(6)]; cr = crash()
at('drums', imp, TB(10), -7); at('drums', cr, TB(10), -14); at('drums', imp, TB(25), -7.5); at('drums', cr, TB(25), -14.5)
for b in range(10, 25):
    if b > 10: at('drums', kk, TB(b), -10.5 if b < 15 else -9.5)
    for z in (1, 2):
        if b == 10 or (18 <= b < 22 and z == 2) or b == 22: continue                  # nothing over the reveal, the four marks, or the pencil
        full = 15 <= b < 17 or b >= 23; at('drums', (big if full else small)[R.integers(6)], TB(b, z) - CL, (-11 if full else -16) + (0 if z == 1 else -1.2))
    if b >= 11: [at('drums', tb_[R.integers(5)], TB(b, z), (-29 if z == 0 else -25.5) + R.uniform(-1.5, .5), .35) for z in (0, 1, 2)]
    if full if b > 10 else False: [at('drums', tb_[R.integers(5)], TB(b, z + .5), -33, .35) for z in (0, 1, 2)]

# ---- effects ----
F = {k: load(f'sfx/{k}.mp3') for k in ['crowd', 'dive', 'kids', 'lamp', 'press', 'riser', 'till', 'train']}; F = {k: v / np.abs(v).max() for k, v in F.items()}
at('fx', F['dive'], TB(2) + .02 - .643, -12)
for (b, z), g in {(4, 0): -11, (4, 1): -11, (4, 2): -10, (5, 0): -9.5, (5, 1): -11.5, (6, 0): -13, (6, 1): -15, (7, 0): -12.5}.items(): at('fx', fade(F['press'], 0, .1), TB(b, z) - .028, g)
r = F['riser'][:int(2.095 * SR)]; at('fx', fade(r, .05, .02), TB(10) - 2.09, -11.5)
at('fx', F['till'], TB(10) - .012, -4.5); at('fx', fade(F['lamp'][:int(.8 * SR)], 0, .55), TB(10), -11)
nb = [neon() for _ in range(4)]
for i, ((b, z), g) in enumerate({(10, 2): -17, (11, 1): -17, (12, 0): -18, (12, 1): -18, (12, 2): -17.5, (18, 0): -19, (18, 1): -19, (23, 0): -15.5, (23, 1): -15.5}.items()): at('fx', nb[i % 4], TB(b, z), g, [-.3, .3][i % 2])
tail = lambda y, g=-14, s=.9: (lambda w: np.concatenate([pan(y), np.zeros((max(0, len(w) - len(y)), 2))])[:len(w)] + norm(w) * dB(g))(reverb(pan(y), s, 11))
at('fx', tail(splat()), TB(18, 2), -4.5); at('fx', tail(tok()), TB(19, 2), -4); at('fx', tail(rip(), -18), TB(20, 2) - .03, -9); at('fx', tail(scribble(), -22), TB(21, 2) + .02, -13)
for b in (18, 19, 20, 21): at('drums', kk, TB(b, 2), -13)
w = F['dive'][::-1]; w = w[int(.35 * SR):]; at('fx', fade(w[:int(1.45 * SR)], .2, .03), TB(25) - 1.45, -17)   # the note comes in from behind the camera
at('fx', fade(F['press'], 0, .1), TB(25) - .028, -6); at('fx', click(), TB(27) + .04, -14)

# ---- the game's own ----
G = {k: load(f'sfx/g-{k}.wav')[:N] for k in ['steps', 'flutter', 'bell', 'till', 'lamp', 'wind', 'train']}
BUS['game'] += G['steps'] * dB(11); BUS['game'] += G['flutter'] * dB(10); BUS['game'] += G['bell'] * dB(4); BUS['game'] += G['train'] * dB(4) * curve([(0, 0), (TB(18), 0), (TB(18, 1), -60), (30, -60)], N)[:, None]
BUS['game'] += G['till'] * curve([(0, -6), (TB(11), -6), (TB(17, 2.4), -7.5), (TB(22, 2), -7.5), (TB(22, 2.4), -3), (30, -3)], N)[:, None]
BUS['game'] += G['wind'] * curve([(0, -60), (1.4, -10), (2.4, 5), (TB(4) - .03, 5), (TB(4), -14), (TB(6), -14), (TB(6) + .03, 3), (TB(10) - .02, 5), (TB(10), -60), (TB(27) + .04, -60), (TB(27) + .3, 2), (29.7, 2), (30, -2)], N)[:, None]
BUS['game'] += G['lamp'] * curve([(0, 0), (TB(10) + .02, 0), (TB(12), -6), (TB(27), -6), (TB(27) + .04, -6), (TB(27) + .1, -60), (30, -60)], N)[:, None]

# ---- people: nothing human is heard before the lamp ----
from scipy.signal import resample_poly
c = F['crowd']; c1, c2 = resample_poly(c, 100, 94, axis=0), resample_poly(c, 100, 107, axis=0)[:, ::-1]
def crowd(y, start, pts): z = np.zeros((N, 2)); lay(z, y, start); BUS['people'][:] += z * curve(pts, N)[:, None]
crowd(c1, TB(10, .5) - .9, [(0, -80), (TB(10, .3), -60), (TB(10, 1), -15), (TB(11, 1), -10), (TB(12) - .02, -12), (TB(12), -28), (TB(14), -20), (TB(14, .5), -10), (TB(15) - .02, -9), (TB(15), -60), (30, -80)])
crowd(c, TB(15) - 1.0, [(0, -80), (TB(15) - .02, -60), (TB(15), -10), (TB(17) - .02, -8), (TB(17), -24), (TB(18), -60), (30, -80)]); crowd(c2, TB(15) - 3.6, [(0, -80), (TB(15) - .02, -60), (TB(15), -12), (TB(17) - .02, -10), (TB(17), -26), (TB(18), -60), (30, -80)])
crowd(c, TB(23) - 1.05, [(0, -80), (TB(23) - .05, -60), (TB(23), -9), (TB(24), -7), (TB(25), -5), (TB(26), -9), (TB(27), -12), (TB(27) + .03, -13), (TB(27) + .1, -70), (30, -80)]); crowd(c2, TB(23) - 3.4 * .935, [(0, -80), (TB(23) - .05, -60), (TB(23), -11), (TB(24), -9), (TB(25), -6), (TB(26), -10), (TB(27), -13), (TB(27) + .03, -14), (TB(27) + .1, -70), (30, -80)]); crowd(c1, TB(25) - 5.0 * 1.06, [(0, -80), (TB(24) - .05, -60), (TB(24, 1), -12), (TB(25), -7), (TB(26), -11), (TB(27) + .03, -17), (TB(27) + .1, -70), (30, -80)])
k = np.zeros((N, 2)); lay(k, F['kids'], TB(12) - .28); BUS['people'] += k * curve([(0, -80), (TB(12) - .02, -60), (TB(12), -12), (TB(13), -14), (TB(13) + .05, -24), (TB(14), -34), (TB(14, 1), -80), (30, -80)], N)[:, None]
q = np.zeros((N, 2)); lay(q, F['train'], TB(17) - .3); BUS['fx'] += q * curve([(0, -80), (TB(17) - .03, -50), (TB(17), -12.5), (TB(18) - .02, -14), (TB(18), -22), (TB(18, 2), -60), (30, -80)], N)[:, None]

mix = sum(BUS.values()); rms = lambda x: 20 * np.log10(np.sqrt((x ** 2).mean()) + 1e-9)
print('bar   ' + ' '.join(k.rjust(7) for k in BUS) + '    mix   peak')
for b in range(28): i, j = int(TB(b) * SR), int(TB(b + 1) * SR); print(f'{b:3d}   ' + ' '.join(f'{rms(BUS[k][i:j]):7.1f}' if rms(BUS[k][i:j]) > -90 else '      .' for k in BUS), f'{rms(mix[i:j]):6.1f} {np.abs(mix[i:j]).max():6.2f}')
save('out/mix.wav', mix); [save(f'out/bus-{k}.wav', v) for k, v in BUS.items()]
