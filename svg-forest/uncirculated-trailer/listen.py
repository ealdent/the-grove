# what a careful listener would check, as numbers: is each cue audible over the score where it falls, is anything harsh or boomy, is it in time, does it survive a phone speaker and mono? listen.py [cues.json: name, bus, from, to in seconds]
import numpy as np, sys, json
from scipy.signal import butter, sosfiltfilt
from score import load, SR, BAR, BEAT
TB=lambda b,z=0:b*BAR+z*BEAT; m=load('out/master.wav'); B={k:load(f'out/bus-{k}.wav') for k in ['music','drums','fx','game','people']}
bands=[(40,120),(120,400),(400,1200),(1200,3500),(3500,9000)]; bp=lambda x,b: sosfiltfilt(butter(3,b,'band',fs=SR,output='sos'),x,axis=0)
F={k:[bp(v,b) for b in bands] for k,v in B.items()}; r=lambda x,t0,t1: 20*np.log10(np.sqrt((x[int(t0*SR):int(t1*SR)]**2).mean())+1e-9)
cues=json.load(open(sys.argv[1])) if len(sys.argv)>1 else [('dive whoosh','fx',2.0,2.35),('press: no canvas','fx',TB(4)-.01,TB(4)+.09),('press: no webgl','fx',TB(4,1)-.01,TB(4,1)+.09),('press: every line','fx',TB(5)-.01,TB(5)+.09),('press: no persons','fx',TB(7)-.01,TB(7)+.09),('bell, no rider','game',TB(7,1),TB(7,1)+.6),('footsteps','game',TB(9),TB(9)+.5),('web flutter','game',TB(9)+.55,TB(9)+1.0),('riser','fx',TB(9,1),TB(10)-.03),('till at the drop','fx',TB(10),TB(10)+.4),('impact','drums',TB(10),TB(10)+.3),('crowd appears','people',TB(11),TB(12)),('neon buzz','fx',TB(10,2),TB(10,2)+.18),('child on swing','people',TB(12),TB(13)),('bell, rider','game',TB(13,1),TB(13,1)+.6),('cafe murmur','people',TB(14),TB(15)),('dance crowd','people',TB(15),TB(17)),('dance claps','drums',TB(15,1)-.02,TB(15,1)+.08),('train','fx',TB(17),TB(18)),('till: oranges','game',TB(18),TB(18)+.4),('splat','fx',TB(18,2),TB(18,2)+.15),('cup','fx',TB(19,2),TB(19,2)+.12),('tear','fx',TB(20,2),TB(20,2)+.25),('pencil','fx',TB(21,2),TB(22,1)),('cheer','people',TB(23),TB(25)),('note lands','fx',TB(25)-.01,TB(25)+.12),('lamp off','fx',TB(27)+.04,TB(27)+.12)]
print('cue'.ljust(20),'over the score, dB, in',' '.join(f'{a}-{b}'.rjust(9) for a,b in bands),'  best')
for n,b,t0,t1 in cues:
    o=[r(F[b][i],t0,t1)-r(F['music'][i],t0,t1) for i in range(5)]; lv=[r(F[b][i],t0,t1) for i in range(5)]; ok=max(o[i] if lv[i]>-62 else -99 for i in range(5)); print(n.ljust(20),' '*22,' '.join(f'{v:9.0f}' for v in o),f'  {ok:4.0f}', '' if ok>-6 else '  <- likely lost' if ok>-12 else '  <- not audible')
mono=m.mean(1); print('mono loss %.1f dB'%(20*np.log10(np.sqrt((mono**2).mean())/np.sqrt((m**2).mean())))); print('samples at the ceiling:',int((np.abs(m)>.828).any(1).sum()))
from scipy.signal import welch
f,p=welch(mono,SR,nperseg=8192);
for a,b in [(20,60),(60,120),(120,250),(250,500),(500,1000),(1000,2000),(2000,4000),(4000,8000),(8000,16000)]: print(f'{a}-{b}: {10*np.log10(p[(f>=a)&(f<b)].sum()*(f[1]-f[0])):.1f}',end='  ')
print()
