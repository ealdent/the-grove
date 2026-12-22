# Chrome now and then draws a screenshot wrong (one tile repeated). Two captures of the same thing must agree, frame by frame: check_halves.py <dir A> <dir B> <first frame>
import sys, os, subprocess, numpy as np, concurrent.futures as cf
A, B = sys.argv[1:3]; W, H = 160, 160
def rd(job):
    d, a, n = job; r = subprocess.run(['ffmpeg', '-v', 'error', '-start_number', str(a), '-i', f'{d}/%05d.jpg', '-frames:v', str(n), '-vf', f'scale={W}:{H}:flags=area,format=gray', '-f', 'rawvideo', '-'], capture_output=True).stdout; return np.frombuffer(r, np.uint8).reshape(-1, H, W).astype(np.float32)
F = sorted(int(f[:5]) for f in os.listdir(A)); G = sorted(int(f[:5]) for f in os.listdir(B)); assert F == G, 'not the same frames'; runs = [(F[i], min(150, len(F) - i)) for i in range(0, len(F), 150)]; bad = []; top = 0
with cf.ThreadPoolExecutor(8) as ex:
    for (a, n), x, y in zip(runs, ex.map(rd, [(A, *r) for r in runs]), ex.map(rd, [(B, *r) for r in runs])):
        m = np.abs(x - y).reshape(-1, 10, 16, 10, 16).mean((2, 4)).reshape(len(x), -1).max(1); top = max(top, float(m[m <= 2].max(initial=0))); bad += [(a + int(i), round(float(m[i]), 1)) for i in np.where(m > 2)[0]]
print(A, B, len(F), 'frames compared, disagree:', bad, ' largest difference elsewhere:', round(top, 2))
