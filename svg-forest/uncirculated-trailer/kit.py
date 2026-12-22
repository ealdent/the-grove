# what both films are mixed with: tools for placing sounds, and the small sounds made here from sines and noise
import numpy as np
from scipy.signal import butter, sosfiltfilt, sosfilt
from score import load, save, lay, curve, reverb, SR, BAR, BEAT
TB = lambda b, z=0: b * BAR + z * BEAT; R = np.random.default_rng(404); dB = lambda v: 10 ** (v / 20); BUS = {}
def buses(n):
    for k in ['music', 'drums', 'fx', 'game', 'people']: BUS[k] = np.zeros((n, 2))
def tt(s): return np.arange(int(s * SR)) / SR
def band(x, lo=None, hi=None, o=2): return sosfiltfilt(butter(o, [lo, hi] if lo and hi else (lo or hi), 'band' if lo and hi else 'high' if lo else 'low', fs=SR, output='sos'), x, axis=0)
def pan(m, p=0.0): a = (p + 1) * np.pi / 4; return np.stack([m * np.cos(a), m * np.sin(a)], 1) * 2 ** .5
def norm(x): return x / (np.abs(x).max() + 1e-12)
def at(bus, y, t, g=0.0, p=None):
    if y.ndim == 1: y = pan(y, p or 0)
    lay(BUS[bus], y, t, dB(g))
def fade(y, a=0.0, b=0.0):
    y = y.copy(); n, m = int(a * SR), int(b * SR)
    if n: y[:n] *= np.linspace(0, 1, n)[:, None] if y.ndim > 1 else np.linspace(0, 1, n)
    if m: y[-m:] *= (np.linspace(1, 0, m)[:, None] if y.ndim > 1 else np.linspace(1, 0, m)) ** 1.5
    return y
def sweep(f0, f1, tau, t): return np.sin(2 * np.pi * np.cumsum(f1 + (f0 - f1) * np.exp(-t / tau)) / SR)

def kick(): t = tt(.34); return norm(sweep(128, 50, .028, t) * np.exp(-t / .105) + .10 * band(R.standard_normal(len(t)), 1500) * np.exp(-t / .003))
def impact(): t = tt(1.7); return norm(sweep(96, 37, .06, t) * np.exp(-t / .42) + .8 * band(R.standard_normal(len(t)), None, 170) * np.exp(-t / .09) + .10 * band(R.standard_normal(len(t)), 900, 5000) * np.exp(-t / .03))
def claps(m, tight=.008):
    L = int(.42 * SR); y = np.zeros((L, 2))
    for _ in range(m):
        d = .03 + np.clip(R.normal(0, tight), -.024, .024); t = tt(.16); n = R.standard_normal(len(t)); fc = R.uniform(1000, 2300); n = band(n, fc * .62, fc * 1.7); e = np.zeros(len(t))
        for q, a in [(0, .5), (R.uniform(.006, .010), .7), (R.uniform(.013, .019), 1)]: e += a * (t >= q) * np.exp(-np.maximum(0, t - q) / (.018 if a == 1 else .003))
        lay(y, pan(norm(n * e), R.uniform(-.75, .75)), d, R.uniform(.5, 1))
    w = reverb(y, .5, 3, 6500)[:L]; y = norm(y) + .35 * norm(w); return norm(y)
CL = 0.03                                                                             # a clap's middle, after the start of its sample
def tamb(): t = tt(.2); y = band(R.standard_normal(len(t)), 6500) * np.exp(-t / .03); y = norm(y) + .3 * sum(np.sin(2 * np.pi * f * t + R.uniform(0, 6)) * np.exp(-t / .055) for f in [7130, 8370, 9640, 11180, 12900]) / 2; return norm(y)
def crash(secs=2.4): t = tt(secs); y = norm(band(R.standard_normal(len(t)), 3200) * np.exp(-t / .42)); m = sum(np.sin(2 * np.pi * f * t + R.uniform(0, 6)) * np.exp(-t / R.uniform(.3, .9)) for f in R.uniform(2600, 11500, 60)) / 9; q = np.minimum(1, t / .002); L = norm((y + .5 * m) * q); r = np.roll(L, 311); return np.stack([L, r], 1)
def neon(secs=.62):
    t = tt(secs); P = [1, .25, .9, .15, .15, 1, .35, 1, .7, 1, .85]; e = np.array([P[min(10, int(q * 60))] for q in t]); e = np.convolve(e, np.ones(90) / 90, 'same') * np.where(t < .19, 1, np.exp(-(t - .19) / .12)); c = sum(np.sin(2 * np.pi * 120 * k * t + k * k) / k ** .4 for k in range(6, 44)); return norm((c + 1.2 * band(R.standard_normal(len(t)), 1800, 6500)) * e)
def splat():
    t = tt(.4); y = norm(band(R.standard_normal(len(t)), 260, 1700) * np.exp(-t / .05) * (1 + .5 * np.sin(2 * np.pi * 37 * t))) + .7 * sweep(270, 80, .03, t) * np.exp(-t / .06)
    for _ in range(6): q = tt(.035); lay(z := np.zeros((len(t), 2)), pan(sweep(R.uniform(700, 1300), R.uniform(1500, 2600), .02, q) * np.exp(-q / .009)), R.uniform(.05, .26), R.uniform(.12, .3)); y = y + z[:, 0]
    return norm(y)
def tok(): t = tt(.25); return norm(sum(a * np.sin(2 * np.pi * f * t) * np.exp(-t / k) for f, a, k in [(815, 1, .032), (1840, .7, .024), (2910, .45, .016), (4330, .25, .010)]) + 1.1 * sweep(190, 95, .02, t) * np.exp(-t / .045))
def rip():
    t = tt(.34); g = (R.random(len(t)) < np.interp(t, [0, .05, .24, .27, .34], [300, 1500, 2600, 200, 0]) / SR) * R.uniform(-1, 1, len(t)); y = norm(band(g, 1700, 7500)) + .28 * norm(band(R.standard_normal(len(t)), 2500, 8000)) * np.interp(t, [0, .02, .22, .26, .34], [0, .7, 1, .1, 0]); y[int(.27 * SR):int(.27 * SR) + 2400] += .35 * np.sin(2 * np.pi * 150 * tt(.05)) * np.exp(-tt(.05) / .014); return norm(y)
def scribble(secs=1.02):
    y = np.zeros(int(secs * SR)); t0 = 0
    while t0 < secs - .08: d = R.uniform(.045, .1); t = tt(d); c = R.uniform(2300, 4200); s = band(R.standard_normal(len(t)), c * .7, c * 1.5) * np.sin(np.pi * t / d) ** .7 * (1 + .6 * np.sin(2 * np.pi * R.uniform(150, 260) * t)); i = int(t0 * SR); y[i:i + len(s)] += norm(s) * R.uniform(.5, 1); t0 += d + R.uniform(.004, .03)
    return norm(y)
def click(): t = tt(.2); y = norm(band(R.standard_normal(len(t)), 1500, 5200)) * np.exp(-t / .0022) + .5 * np.sin(2 * np.pi * 240 * t) * np.exp(-t / .012); k = int(.055 * SR); y[k:] += .1 * np.sin(2 * np.pi * 3900 * t[:-k]) * np.exp(-t[:-k] / .025); return norm(y)
