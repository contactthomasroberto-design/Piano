import numpy as np, json, glob, os, sys, collections
sys.path.insert(0,__import__('os').path.dirname(__import__('os').path.abspath(__file__)))
def f1_from_preds(meta, P, truth_dir, thr, dedup=0.08, tol=0.08, by_scen=False, kinds=False):
    files=collections.defaultdict(list)
    for (fn,t0,lr),p in zip(meta,P):
        files[fn].append((float(t0),p))
    tot=np.zeros(3); per={}; fpk=collections.Counter()
    for fn,items in files.items():
        truth=json.load(open(os.path.join(truth_dir,fn)))
        dets=[]; last={}
        for t0,p in sorted(items,key=lambda a:a[0]):
            for m in np.where(p>thr)[0]:
                if m in last and t0-last[m]<dedup: continue
                last[m]=t0; dets.append((m+21,t0))
        used=set(); tp=0
        for n in sorted(truth,key=lambda n:n['start']):
            best=-1;bd=1e9
            for i,(m,t) in enumerate(dets):
                if i in used or m!=n['midi']: continue
                dt=abs(t-n['start'])
                if dt<=tol and dt<bd: bd=dt;best=i
            if best>=0: used.add(best);tp+=1
        fp=len(dets)-len(used); fn_=len(truth)-tp
        tot+=[tp,fp,fn_]; per[fn]=(tp,fp,fn_)
        if kinds:
            for i,(m,t) in enumerate(dets):
                if i in used: continue
                near=[n for n in truth if abs(n['start']-t)<0.08]
                if any(n['midi']==m for n in near): fpk['doublon']+=1; continue
                if not near: fpk['fantôme']+=1; continue
                fpk[min((m-n['midi'] for n in near),key=abs)]+=1
    tp,fp,fn_=tot; P_=tp/max(1,tp+fp); R=tp/max(1,tp+fn_)
    return 2*P_*R/max(1e-9,P_+R),P_,R,per,fpk
