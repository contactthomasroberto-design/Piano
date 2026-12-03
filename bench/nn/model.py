import torch, torch.nn as nn, numpy as np, sys
sys.path.insert(0,__import__('os').path.dirname(__import__('os').path.abspath(__file__)))
from features import NB, HOFF
NOTE_BIN=torch.tensor([3*(m+21-20) for m in range(88)])
def stack_t(X):
    # X: (B,3,NB) -> (B,3*9+1,NB)
    B,C,nb=X.shape; parts=[]
    for o in HOFF:
        if o>=0: parts.append(torch.nn.functional.pad(X[:,:,o:],(0,o)))
        else: parts.append(torch.nn.functional.pad(X[:,:,:nb+o],(-o,0)))
    pos=torch.arange(nb,dtype=X.dtype).div(nb).expand(B,1,nb)
    return torch.cat(parts+[pos],1)
class Net(nn.Module):
    def __init__(s,h=32,nin=3):
        super().__init__()
        C=nin*len(HOFF)+1
        s.l=nn.ModuleList([nn.Conv1d(C,h,5,padding=2),nn.Conv1d(h,h,5,padding=2),nn.Conv1d(h,h,5,padding=4,dilation=2),nn.Conv1d(h,16,3,padding=1)])
        s.out=nn.Conv1d(16,1,1)
    def forward(s,X):
        z=stack_t(X)
        for c in s.l: z=torch.relu(c(z))
        z=s.out(z)[:,0]              # (B,NB)
        idx=NOTE_BIN.to(z.device)
        return torch.stack([z[:,idx-1],z[:,idx],z[:,idx+1]],-1).amax(-1)   # (B,88)
