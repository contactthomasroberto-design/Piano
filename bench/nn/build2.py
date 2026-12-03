import numpy as np, json, glob, sys, os
sys.path.insert(0,__import__('os').path.dirname(__import__('os').path.abspath(__file__)))
from features import *
def build(pattern, out, pos_win=0.035, shard=None):
    Xs=[];XL=[];Ys=[];meta=[]
    files=sorted(glob.glob(pattern))
    if shard: i,k=shard; files=files[i::k]
    for f in files:
        x=np.fromfile(f[:-5]+'.f32',dtype='<f4'); truth=json.load(open(f))
        ons,_=onset_candidates(x); ts,cs=tuning_track(x)
        starts=np.array([n['start'] for n in truth]); mids=np.array([n['midi'] for n in truth])
        for t0 in ons:
            if t0+A_DELAY/SR+8192/SR>len(x)/SR: continue
            j=np.searchsorted(ts,t0)-1; c=cs[j] if j>=0 else 0.0
            Xs.append(feats(x,t0,c,4096)); XL.append(feats(x,t0,c,8192))
            y=np.zeros(88,dtype=np.float32); sel=np.abs(starts-t0)<=pos_win; y[mids[sel]-21]=1
            Ys.append(y); meta.append((os.path.basename(f),t0,c))
    np.savez(out,X=np.array(Xs),XL=np.array(XL),Y=np.array(Ys),meta=np.array(meta,dtype=object))
    print(out,len(Xs))
if __name__=='__main__':
    sh=(int(sys.argv[3]),int(sys.argv[4])) if len(sys.argv)>4 else None
    build(sys.argv[1],sys.argv[2],shard=sh)
