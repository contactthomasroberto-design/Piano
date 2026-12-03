import torch, numpy as np, base64, sys, json
sys.path.insert(0,__import__('os').path.dirname(__import__('os').path.abspath(__file__)))
from model import Net
mp, h, out = sys.argv[1], int(sys.argv[2]), sys.argv[3]
net=Net(h=h,nin=6); net.load_state_dict(torch.load(mp)); net.eval()
layers=[]
for c in list(net.l)+[net.out]:
    w=c.weight.detach().numpy().astype('<f4'); b=c.bias.detach().numpy().astype('<f4')
    layers.append(dict(cin=w.shape[1],cout=w.shape[0],k=w.shape[2],dil=c.dilation[0],
        w=base64.b64encode(w.tobytes()).decode(),b=base64.b64encode(b.tobytes()).decode()))
ts='/* Poids du réseau de reconnaissance des notes — fichier généré par bench/nn/export.py, ne pas éditer. */\n'
ts+='export const NET = '+json.dumps({'layers':layers})+' as const;\n'
open(out,'w').write(ts)
print('params',sum(p.numel() for p in net.parameters()),'taille',len(ts)//1024,'Ko')
