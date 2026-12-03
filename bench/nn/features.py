"""Extraction causale identique à l'implémentation JS (src/input/onsetNet.ts)."""
import numpy as np
SR=48000
# --- détecteur d'attaques ---
ON_N=1024; ON_HOP=256
ON_FMAX=8000
def hann(n): return (0.5-0.5*np.cos(2*np.pi*np.arange(n)/(n-1))).astype(np.float32)
ON_WIN=hann(ON_N)
ON_KMAX=int(ON_FMAX*ON_N/SR)

def onset_candidates(x, kappa=1.1, delta=0.003, alpha=0.04, min_gap=0.03):
    """flux spectral logarithmique (SuperFlux simplifié) + seuil adaptatif causal.
    Renvoie (temps des attaques en s, fonction de détection)."""
    nfr=1+(len(x)-ON_N)//ON_HOP
    idx=np.arange(ON_N)[None,:]+ON_HOP*np.arange(nfr)[:,None]
    S=np.abs(np.fft.rfft(x[idx]*ON_WIN,axis=1))[:,1:ON_KMAX]/(ON_N/4)
    L=np.log1p(1e3*S)
    # référence : max(L[t-2]) filtré sur 3 bins (supprime battements / vibrato)
    P=np.maximum(np.maximum(np.roll(L,1,axis=1),L),np.roll(L,-1,axis=1))
    d=np.zeros(nfr,dtype=np.float32)
    d[2:]=np.maximum(0,L[2:]-P[:-2]).mean(1)
    mu=0.0; out=[]; last=-1e9
    for t in range(2,nfr-1):
        # décision à t+1 (un trame d'anticipation) : pic local en t
        if d[t]>d[t-1] and d[t]>=d[t+1] and d[t]>mu*kappa+delta:
            tt=(t*ON_HOP+ON_N/2)/SR-0.006
            if tt-last>=min_gap: out.append(tt); last=tt
        mu=mu+(d[t]-mu)*alpha if d[t]<mu*4+delta*2 else mu+(mu*4+delta*2-mu)*alpha
    return np.array(out), d

# --- spectres avant / après ---
N=4096; BPS=3; MIDI0=20; FMAX=7600
WIN=hann(N)
A_DELAY=int(0.010*SR); B_GAP=int(0.005*SR)
def midi2f(m): return 440*2**((m-69)/12)
def build_proj():
    nf=N//2+1; freqs=np.arange(nf)*SR/N; df=SR/N
    centers=[]; k=0
    while True:
        c=midi2f(MIDI0+k/BPS)
        if c>=FMAX: break
        centers.append(c); k+=1
    M=np.zeros((len(centers),nf),dtype=np.float32)
    for i,c in enumerate(centers):
        lo=c*2**(-1/(12*BPS)); hi=c*2**(1/(12*BPS))
        lo=min(lo,c-df); hi=max(hi,c+df)
        sel=(freqs>lo)&(freqs<hi)
        M[i,sel]=np.where(freqs[sel]<c,(freqs[sel]-lo)/(c-lo),(hi-freqs[sel])/(hi-c))
    return M
M=build_proj(); NB=M.shape[0]
HARM=[0.5,1,2,3,4,5,6,7,8]
HOFF=[int(round(BPS*12*np.log2(h))) for h in HARM]
LATENCY=(A_DELAY+N)/SR

def spec_at(x, start):
    seg=np.zeros(N,dtype=np.float32)
    a=max(0,start); b=min(len(x),start+N)
    if b>a: seg[a-start:b-start]=x[a:b]
    return (M@(np.abs(np.fft.rfft(seg*WIN))/(N/4))).astype(np.float32)

def features(x, t0):
    s0=int(round(t0*SR))
    A=spec_at(x,s0+A_DELAY); B=spec_at(x,s0-B_GAP-N)
    D=np.maximum(0,A-B)
    ref=A.mean()+1e-9
    X=np.stack([np.log1p(10*D/ref),np.log1p(10*A/ref),np.log1p(10*B/ref)])  # 3 x NB
    return X.astype(np.float32), np.float32(np.log10(ref))

def stack(X):
    """empilement harmonique : (C, NB) -> (C*len(HARM)+1, NB)"""
    C,nb=X.shape; out=np.zeros((C*len(HARM)+1,nb),dtype=np.float32)
    for hi,o in enumerate(HOFF):
        if o>=0: out[hi*C:(hi+1)*C,:nb-o]=X[:,o:]
        else: out[hi*C:(hi+1)*C,-o:]=X[:,:nb+o]
    out[-1]=np.arange(nb)/nb
    return out

# --- estimation de l'accord global du piano (cents par rapport à La 440) ---
TU_N=16384; TU_HOP=4800
TU_WIN=hann(TU_N)
class Tuner:
    def __init__(s): s.re=0.0; s.im=0.0; s.cents=0.0; s.w=0.0
    def update(s, seg):
        X=np.abs(np.fft.rfft(seg*TU_WIN))
        k0=int(80*TU_N/SR); k1=int(1500*TU_N/SR)
        mag=X[k0:k1]; 
        if mag.max()<1e-4*TU_N/4: return
        thr=mag.max()*0.1
        pk=np.where((mag[1:-1]>mag[:-2])&(mag[1:-1]>=mag[2:])&(mag[1:-1]>thr))[0]+1
        if len(pk)==0: return
        la=np.log(mag[pk-1]+1e-12); lb=np.log(mag[pk]+1e-12); lc=np.log(mag[pk+1]+1e-12)
        den=la-2*lb+lc; off=np.where(np.abs(den)>1e-12,0.5*(la-lc)/den,0)
        f=(pk+k0+off)*SR/TU_N
        dev=(1200*np.log2(f/440)+50)%100-50
        w=mag[pk]/mag[pk].sum()
        ang=2*np.pi*dev/100
        s.k=getattr(s,'k',0)+1
        a=max(0.04,1.0/(1+s.k))  # convergence rapide puis stabilité
        s.re=(1-a)*s.re+a*(w*np.cos(ang)).sum(); s.im=(1-a)*s.im+a*(w*np.sin(ang)).sum()
        s.w=np.hypot(s.re,s.im)
        if s.w>0.2: s.cents=float(np.arctan2(s.im,s.re)*100/(2*np.pi))
def tuning_track(x):
    """estimation causale toutes les 100 ms -> (temps, cents)"""
    tu=Tuner(); ts=[];cs=[]
    for e in range(TU_N,len(x),TU_HOP):
        tu.update(x[e-TU_N:e]); ts.append(e/SR); cs.append(tu.cents)
    return np.array(ts),np.array(cs)

_Mcache={}
def proj_for(cents):
    q=int(round(cents/5))*5   # quantifié à 5 cents
    if q not in _Mcache:
        global M
        old=MIDI0
        nf=N//2+1; freqs=np.arange(nf)*SR/N; df=SR/N
        Mq=np.zeros_like(M)
        for i in range(NB):
            c=midi2f(MIDI0+i/BPS)*2**(q/1200)
            lo=c*2**(-1/(12*BPS)); hi=c*2**(1/(12*BPS)); lo=min(lo,c-df); hi=max(hi,c+df)
            sel=(freqs>lo)&(freqs<hi)
            Mq[i,sel]=np.where(freqs[sel]<c,(freqs[sel]-lo)/(c-lo),(hi-freqs[sel])/(hi-c))
        _Mcache[q]=Mq
    return _Mcache[q]
def spec_at_t(x,start,Mq):
    seg=np.zeros(N,dtype=np.float32)
    a=max(0,start); b=min(len(x),start+N)
    if b>a: seg[a-start:b-start]=x[a:b]
    return (Mq@(np.abs(np.fft.rfft(seg*WIN))/(N/4))).astype(np.float32)
def features_tuned(x,t0,cents):
    Mq=proj_for(cents); s0=int(round(t0*SR))
    A=spec_at_t(x,s0+A_DELAY,Mq); B=spec_at_t(x,s0-B_GAP-N,Mq)
    D=np.maximum(0,A-B); ref=A.mean()+1e-9
    return np.stack([np.log1p(10*D/ref),np.log1p(10*A/ref),np.log1p(10*B/ref)]).astype(np.float32), np.float32(np.log10(ref))


# --- variante multi-résolution : fenêtre longue (graves) ---
def proj_n(n, cents):
    key=(n,int(round(cents/5))*5)
    if key not in _Mcache:
        q=key[1]; nf=n//2+1; freqs=np.arange(nf)*SR/n; df=SR/n
        Mq=np.zeros((NB,nf),dtype=np.float32)
        for i in range(NB):
            c=midi2f(MIDI0+i/BPS)*2**(q/1200)
            lo=c*2**(-1/(12*BPS)); hi=c*2**(1/(12*BPS)); lo=min(lo,c-df); hi=max(hi,c+df)
            sel=(freqs>lo)&(freqs<hi)
            Mq[i,sel]=np.where(freqs[sel]<c,(freqs[sel]-lo)/(c-lo),(hi-freqs[sel])/(hi-c))
        _Mcache[key]=Mq
    return _Mcache[key]
_wins={}
def spec_n(x,start,n,Mq):
    if n not in _wins: _wins[n]=hann(n)
    seg=np.zeros(n,dtype=np.float32); a=max(0,start); b=min(len(x),start+n)
    if b>a: seg[a-start:b-start]=x[a:b]
    return (Mq@(np.abs(np.fft.rfft(seg*_wins[n]))/(n/4))).astype(np.float32)
def feats(x,t0,cents,n):
    Mq=proj_n(n,cents); s0=int(round(t0*SR))
    A=spec_n(x,s0+A_DELAY,n,Mq); B=spec_n(x,s0-B_GAP-n,n,Mq)
    D=np.maximum(0,A-B); ref=A.mean()+1e-9
    return np.stack([np.log1p(10*D/ref),np.log1p(10*A/ref),np.log1p(10*B/ref)]).astype(np.float32)
