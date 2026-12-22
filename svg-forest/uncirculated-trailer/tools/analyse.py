# what a take does, without ears: head silence, level by bar, tempo grid, downbeats, the drop, gaps, the last hit.  python analyse.py file...
import sys, subprocess, numpy as np
from scipy.signal import butter, sosfiltfilt, find_peaks
SR = 48000
def load(f):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', f, '-f', 'f32le', '-ac', '2', '-ar', str(SR), '-'], capture_output=True).stdout
    return np.frombuffer(raw, np.float32).reshape(-1, 2)
def band(x, lo, hi): return sosfiltfilt(butter(4, [lo, hi], 'band', fs=SR, output='sos'), x)
def flux(x, hop=240, win=960):
    n = (len(x) - win) // hop; e = np.array([np.sqrt(np.mean(x[i*hop:i*hop+win]**2)) for i in range(n)]); l = np.log10(e + 1e-4); d = np.maximum(0, np.diff(l, prepend=l[0])); return d, hop / SR
def spec_flux(x, hop=240, win=1024):
    w = np.hanning(win); n = (len(x) - win) // hop; M = np.abs(np.fft.rfft(np.stack([x[i*hop:i*hop+win] * w for i in range(n)]), axis=1)); L = np.log1p(M * 60); d = np.maximum(0, np.diff(L, axis=0, prepend=L[:1])).mean(1); return d / (d.max() + 1e-9), hop / SR
def db(v): return 20 * np.log10(v + 1e-7)
def grid(d, dt, t0, t1, plo, phi):
    # best period and phase of a line of beats laid over the onset curve
    t = np.arange(len(d)) * dt + 512 / SR; m = (t >= t0) & (t <= t1); s = np.convolve(d, np.hanning(7) / np.hanning(7).sum(), 'same'); best = (-1, 0, 0)
    for P in np.arange(plo, phi, .0002):
        k = np.arange(0, int((t1 - t0) / P) + 1)
        for ph in np.arange(0, P, .006):
            q = t0 + ph + k * P; q = q[q < t1]; v = np.interp(q, t, s).mean()
            if v > best[0]: best = (v, P, t0 + ph)
    return best[1], best[2], best[0] / (s[m].mean() + 1e-9)
if __name__ == '__main__':
    for f in sys.argv[1:]:
        x = load(f); m = x.mean(1); n = len(m); hop = SR // 100; e = np.array([np.sqrt(np.mean(m[i:i+hop]**2)) for i in range(0, n - hop, hop)]); first = np.argmax(db(e) > -45) / 100
        print('\n==', f, f'{n/SR:.2f}s head {first:.2f}s peak {db(np.abs(x).max()):.1f}')
        lo, mid, hi = band(m, 30, 130), band(m, 300, 3000), band(m, 5000, 14000)
        w = SR // 2; row = lambda y: ' '.join(f'{db(np.sqrt(np.mean(y[i:i+w]**2))):4.0f}' for i in range(0, n - w, w))
        print('t   ' + ' '.join(f'{i/2:4.1f}' for i in range((n - w + w - 1) // w))); print('all', row(m)); print('low', row(lo)); print('mid', row(mid)); print('hi ', row(hi))
        d, dt = spec_flux(m);
        for a, b in ((first + .2, 10.5), (13, 26)):
            P, ph, q = grid(d, dt, a, b, .30, .42); bar = 3 * P; dl, dtl = flux(lo); tl = np.arange(len(dl)) * dtl; sl = np.convolve(dl, np.hanning(9) / 4, 'same')
            sc = [np.mean([np.interp(ph + (k * 3 + j) * P, tl, sl) for k in range(int((b - ph) / bar) - 1)]) for j in range(3)]; s2 = [np.mean([np.interp(ph + (k * 3 + j) * P, np.arange(len(d)) * dt + 512 / SR, d) for k in range(int((b - ph) / bar) - 1)]) for j in range(3)]
            print(f'  {a:.1f}-{b:.1f}: beat {P:.4f}s = {60/P:.1f} bpm, bar {bar:.4f}s, contrast {q:.2f}, first beat {ph:.3f}; low onsets by beat of 3: {[round(float(v), 3) for v in sc]} all: {[round(float(v), 3) for v in s2]}')
        # the drop: biggest rise of the low band between half-second windows
        el = np.array([db(np.sqrt(np.mean(lo[i:i+SR//4]**2))) for i in range(0, n - SR//4, SR // 20)]); rise = [(el[i + 5] - el[max(0, i - 12):i].mean(), i / 20) for i in range(12, len(el) - 6)]; print('  biggest low rise', sorted(rise, reverse=True)[0], 'gaps under -38 dB:', [round(i / 100, 2) for i in range(int(first * 100), len(e)) if db(e[i:i+15].max() if i + 15 < len(e) else 1) < -38][:6])
