# find captures that Chrome drew wrong. (a) single exposures: two independent captures must agree. (b) sub-exposures (480 a second): each must sit between its neighbours.
# check_frames.py A B [subdir]
import subprocess, numpy as np, sys, os, concurrent.futures as cf
A,B=sys.argv[1:3]; SUB=sys.argv[3] if len(sys.argv)>3 else None; W,H=240,135; BAR=180/168
def rd(pat,start=0):
    r=subprocess.run(['ffmpeg','-v','error','-start_number',str(start),'-i',pat,'-vf',f'scale={W}:{H}:flags=area,format=gray','-f','rawvideo','-'],capture_output=True); return np.frombuffer(r.stdout,np.uint8).reshape(-1,H,W).astype(np.float32)
blk=lambda d: d.reshape(len(d),9,15,16,15).mean((2,4)).reshape(len(d),-1)
t=np.arange(1800)/60; multi=((t>=1.3)&(t<4*BAR))|((t>=9*BAR-1e-6)&(t<12*BAR-1e-6))|((t>=17*BAR-1e-6)&(t<18*BAR-1e-6))|((t>=24*BAR)&(t<25.35*BAR))
with cf.ThreadPoolExecutor() as ex:
    fa,fb=ex.map(lambda d: rd(f'{d}/%05d.jpg'),(A,B)); multi=multi if len(fa)==1800 else np.zeros(len(fa),bool); m=blk(np.abs(fa-fb)).max(1); bad=[i for i in np.where(~multi & (m>2.5))[0]]
    print('single exposures compared:',int((~multi).sum()),' disagree:',[(int(i),round(float(m[i]),1)) for i in bad])
    if SUB:
        runs=sorted(os.listdir(SUB)); out=[]
        for r,f in zip(runs,ex.map(lambda r: rd(f'{SUB}/{r}/%06d.jpg'),runs)):
            n=len(f); med=np.stack([np.median(f[[max(0,i-2),max(0,i-1),i,min(n-1,i+1),min(n-1,i+2)]],0) for i in range(n)]); e=blk(np.abs(f-med)).max(1); loc=np.array([np.median(e[max(0,i-12):i+13]) for i in range(n)])
            b=[i for i in range(n) if e[i]>3 and e[i]>4*loc[i]+1]; out.append((r,n,b)); print('run from frame',r,n,'exposures, suspicious:',[(int(r)+i//8,i%8,round(float(e[i]),1),round(float(loc[i]),1)) for i in b])
