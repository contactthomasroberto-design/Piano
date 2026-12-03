import torch, numpy as np, sys, time, argparse
sys.path.insert(0,__import__('os').path.dirname(__import__('os').path.abspath(__file__)))
from model import Net
from evalnn import f1_from_preds
import os
BENCH_DIR=os.environ.get('BENCH_DIR','/tmp/benchdump')
ap=argparse.ArgumentParser(); ap.add_argument('--train'); ap.add_argument('--val'); ap.add_argument('--out')
ap.add_argument('--epochs',type=int,default=15); ap.add_argument('--h',type=int,default=32); ap.add_argument('--long',action='store_true')
ap.add_argument('--seed',type=int,default=0)
a=ap.parse_args(); torch.manual_seed(a.seed); np.random.seed(a.seed)
def load(p):
    d=np.load(p,allow_pickle=True)
    X=torch.tensor(d['X'])
    if a.long: X=torch.cat([X,torch.tensor(d['XL'])],1)
    return X,torch.tensor(d['Y']),d['meta']
Xs,Ys=[],[]
for t in a.train.split(','):
    X,Y,_=load(t); Xs.append(X); Ys.append(Y)
X=torch.cat(Xs); Y=torch.cat(Ys); del Xs,Ys
vals=[load(v) for v in a.val.split(',')]
net=Net(h=a.h,nin=X.shape[1]); opt=torch.optim.Adam(net.parameters(),lr=2e-3)
sched=torch.optim.lr_scheduler.CosineAnnealingLR(opt,a.epochs)
lossf=torch.nn.BCEWithLogitsLoss(pos_weight=torch.tensor(3.0))
print('params',sum(p.numel() for p in net.parameters()),'train',len(X),flush=True)
best=0
for ep in range(a.epochs):
    net.train(); perm=torch.randperm(len(X)); t0=time.time(); L=0
    for i in range(0,len(X),256):
        b=perm[i:i+256]; xb=X[b]
        sh=np.random.randint(-1,2)
        if sh: xb=torch.roll(xb,sh,2)
        loss=lossf(net(xb),Y[b]); opt.zero_grad(); loss.backward(); opt.step(); L+=loss.item()
    sched.step(); net.eval()
    msg=[];Fs=[]
    for Xv,Yv,mv in vals:
        with torch.no_grad(): P=torch.sigmoid(torch.cat([net(Xv[i:i+1024]) for i in range(0,len(Xv),1024)])).numpy()
        (F,Pp,R),thr=max((f1_from_preds(mv,P,BENCH_DIR,thr)[:3],thr) for thr in (0.5,0.6,0.7,0.8))
        msg.append(f'F {F:.3f} P {Pp:.3f} R {R:.3f} @{thr}'); Fs.append(F)
    F=float(np.mean(Fs))
    print(f'ep {ep} loss {L/(len(X)/256):.4f} | '+' | '.join(msg)+f' ({time.time()-t0:.0f}s)',flush=True)
    if F>best: best=F; torch.save(net.state_dict(),a.out)
print('best',best)
