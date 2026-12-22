# glitches, flashes and sync, measured on the finished file. review.py out/uncirculated-x-1080p60.mp4 [the bars it cuts on, with commas]
import subprocess, numpy as np, sys
f=sys.argv[1]; W,H=192,108; BAR=180/168
v=np.frombuffer(subprocess.run(['ffmpeg','-v','error','-i',f,'-vf',f'scale={W}:{H}:flags=area,format=rgb24','-f','rawvideo','-'],capture_output=True).stdout,np.uint8).reshape(-1,H,W,3).astype(np.float32)
n=len(v); Y=v@np.array([.2126,.7152,.0722],np.float32); d=np.abs(np.diff(Y,axis=0)).mean((1,2)); print('frames',n)
cuts=[b*BAR*60 for b in map(float,sys.argv[2].split(","))] if len(sys.argv)>2 else [b*BAR*60 for b in (4,4+1/3,4+2/3,6,7,8,9,10,12,13,14,15,17,18,18+2/3,19,19+2/3,20,20+2/3,21,21+2/3,23)]; cutf=[int(np.ceil(c-1e-6)) for c in cuts]
print('cuts: planned frame / measured jump'); print(' '.join(f'{c}:{d[c-1]:.0f}' for c in cutf))
big=[i+1 for i in range(len(d)) if i+1 not in cutf and d[i]>6 and d[i]>2.2*np.median(d[max(0,i-6):i+7])]; print('unplanned jumps:',[(i,round(float(d[i-1]),1)) for i in big])
# flashes: WCAG general flash: pairs of opposing changes of >=10% relative luminance (darker one < .8) over a quarter of any 10-degree field; here: in 144 blocks each averaged, over 25 % of the picture, per second
lin=np.where(v/255<=.04045,v/255/12.92,((v/255+.055)/1.055)**2.4)@np.array([.2126,.7152,.0722],np.float32); worst=(0,0)
px=lin[:,:108,:192].reshape(n,9,12,16,12).mean((2,4)).reshape(n,-1); cnt=np.zeros((n,px.shape[1]),np.int8)
for k in range(px.shape[1]):
    s=px[:,k]; ref=s[0]; hi=lo=s[0]; dirn=0
    for i in range(1,n):
        x=s[i]
        if dirn>=0:
            hi=max(hi,x)
            if hi-x>=.1 and min(hi,x)<.8: cnt[i,k]=-1; dirn=-1; lo=x; continue
        if dirn<=0:
            lo=min(lo,x)
            if x-lo>=.1 and min(lo,x)<.8: cnt[i,k]=1; dirn=1; hi=x
ev=np.abs(cnt);
for i in range(0,n-59):
    c=ev[i:i+60].sum(0)//2; a=(c>=1).mean(); fr=(c>3).mean(); m=np.sort(c)[::-1][int(.25*len(c))]
    if m>worst[0]: worst=(int(m),i/60)
print('flashes in any second, over a quarter of the picture: worst',worst[0],'at',round(worst[1],2),'s (limit 3)')
