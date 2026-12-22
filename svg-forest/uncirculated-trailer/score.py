# the 28-bar score: one splice, on a bar line, plus the music box again at the end.  -> out/score.wav (48k stereo float)
import numpy as np, os, subprocess
from scipy.signal import fftconvolve, butter, sosfiltfilt, resample
SR = 48000; BAR = 60 / 168 * 3; BEAT = BAR / 3; P0 = .024; TOTAL = 28 * BAR
def load(f):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', f, '-f', 'f32le', '-ac', '2', '-ar', str(SR), '-'], capture_output=True).stdout
    return np.frombuffer(raw, np.float32).reshape(-1, 2).astype(np.float64)
def save(f, x):
    os.makedirs(os.path.dirname(f) or '.', exist_ok=True)
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-f', 'f32le', '-ac', '2', '-ar', str(SR), '-i', '-', '-c:a', 'pcm_f32le', f], input=x.astype(np.float32).tobytes(), check=True)
def seg(x, b0, b1, pre=.010, post=.010):
    """source bars b0..b1 (b1 not included) with a short fade before the downbeat and at the end"""
    i, j = int(round((P0 + b0 * BAR - pre) * SR)), int(round((P0 + b1 * BAR - pre + post) * SR)); i0 = max(0, i); y = x[i0:j].copy(); n = int(pre * SR); y[:n] *= np.sin(np.linspace(0, np.pi / 2, n))[:, None]; m = int(post * SR); y[-m:] *= np.cos(np.linspace(0, np.pi / 2, m))[:, None]; return y
OFF = lambda k: (.016 - .0042 * (k - 17)) if k >= 16 else 0.0                      # measured: from the drop on the take is 4.2 ms a bar fast, and it enters 20 ms late
def seg2(x, b0, b1, pre=.010, post=.010):
    """the same, for the part after the drop: brought back on to the grid by a 0.4 % varispeed"""
    s = lambda k: P0 + k * BAR + OFF(k); i, j = int(round((s(b0) - pre) * SR)), int(round((s(b1) - pre + post) * SR)); pad = 4800; y = x[max(0, i - pad):min(len(x), j + pad)].copy(); r = BAR / (BAR - .0042); z = resample(y, int(round(len(y) * r)), axis=0); a = int(round(pad * r)); L = int(round((j - i) * r)); z = z[a:a + L].copy(); n = int(pre * SR); z[:n] *= np.sin(np.linspace(0, np.pi / 2, n))[:, None]; m = int(post * SR); z[-m:] *= np.cos(np.linspace(0, np.pi / 2, m))[:, None]; return z
def lay(out, y, t, g=1.0):
    i = int(round(t * SR)); a = max(0, -i); y = y[a:]; i = max(0, i); n = min(len(y), len(out) - i); out[i:i + n] += y[:n] * g
def curve(pts, n):
    t = np.arange(n) / SR; return 10 ** (np.interp(t, [p[0] for p in pts], [p[1] for p in pts]) / 20)
def reverb(x, secs=2.6, seed=5, lp=5200):
    r = np.random.default_rng(seed); n = int(secs * SR); e = np.exp(-np.arange(n) / SR * 6.9 / secs)[:, None]; ir = r.standard_normal((n, 2)) * e; ir[:int(.012 * SR)] *= .2; ir = sosfiltfilt(butter(2, [140, lp], 'band', fs=SR, output='sos'), ir, axis=0); ir /= np.sqrt((ir ** 2).sum(0)); return np.stack([fftconvolve(x[:, c], ir[:, c]) for c in range(2)], 1)
if __name__ == '__main__':
    x = load('music/f-s99.mp3'); n = int(TOTAL * SR); out = np.zeros((n, 2)); PRE = .010
    A = seg(x, 6, 16); A2 = seg2(x, 16, 24); B = seg2(x, 27, 37)
    gA = curve([(0, 10), (1.7 * BAR, 10), (2.15 * BAR, 5.5), (7.4 * BAR, 5), (8.0 * BAR, 1.2), (9.7 * BAR, 2.0), (10 * BAR, 1.0)], len(A)); lay(out, A * gA[:, None], -PRE); lay(out, A2, 10 * BAR - PRE); lay(out, B, 18 * BAR - PRE)
    # the last chord is given a hall to ring in, and the music box comes back over it: D E F | A
    last = seg2(x, 34, 35, post=.25); lay(out, reverb(last, 3.4), 25 * BAR - PRE, .55)
    box = seg(x, 2, 3, post=.02); a5 = x[int((P0 + 3 * BAR - .01) * SR):int((P0 + 3 * BAR + BEAT * .97) * SR)].copy(); a5[:480] *= np.linspace(0, 1, 480)[:, None]; m = int(.09 * SR); a5[-m:] *= np.linspace(1, 0, m)[:, None] ** 1.5
    tag = np.zeros((int(3.2 * SR), 2)); lay(tag, box, 0); lay(tag, a5, BAR); wet = reverb(tag, 2.4, 9, 7000); lay(out, tag, 26 * BAR - PRE, 10 ** (9.5 / 20)); lay(out, wet, 26 * BAR - PRE, 10 ** (3.5 / 20))
    save('out/score.wav', out); print('score', len(out) / SR, 'peak', np.abs(out).max())
