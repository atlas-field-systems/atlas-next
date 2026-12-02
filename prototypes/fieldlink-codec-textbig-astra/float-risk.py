"""Full-sequence FP32 Llama reference. Compare the CDF, not just the top token."""
import json
from pathlib import Path
import sys
import numpy as np
from threadpoolctl import threadpool_limits
from pack import tensors, floats, Q
from neural import cdf, exp_table, Arithmetic, Tokens, shorter

class Reference:
    def __init__(self,name):
        self.dims,self.theta,self.interleaved,e,n,layers=tensors(name)
        self.e,self.norm=floats(e),floats(n)
        self.layers=[[floats(w) for w in l] for l in layers]
    def __call__(self,ids):
        batch,size=ids.shape
        d,_,_,heads,kv,_=self.dims
        hd=d//heads
        angle=np.arange(size)[:,None]/self.theta**(np.arange(0,hd,2)/hd)
        cos=np.cos(angle).astype("f")[None,:,None,:]
        sin=np.sin(angle).astype("f")[None,:,None,:]
        def rotate(z):
            a,b=(z[...,::2],z[...,1::2]) if self.interleaved else np.split(z,2,axis=-1)
            left,right=a*cos-b*sin,b*cos+a*sin
            return np.stack((left,right),axis=-1).reshape(z.shape) if self.interleaved else np.concatenate((left,right),axis=-1)
        def norm(x,w): return x/np.sqrt(np.mean(x*x,axis=-1,keepdims=True)+np.float32(1e-5))*w
        def mat(x,w): return (x.reshape(-1,x.shape[-1])@w.T).reshape(batch,size,-1)
        x=self.e[ids]
        for an,q,k,v,o,fn,gate,up,down in self.layers:
            a=norm(x,an)
            query=rotate(mat(a,q).reshape(batch,size,heads,hd)).transpose(0,2,1,3)
            key=rotate(mat(a,k).reshape(batch,size,kv,hd)).repeat(heads//kv,axis=2).transpose(0,2,3,1)
            val=mat(a,v).reshape(batch,size,kv,hd).repeat(heads//kv,axis=2).transpose(0,2,1,3)
            scores=(query@key)/np.float32(np.sqrt(hd))
            scores[:,:,np.triu_indices(size,1)[0],np.triu_indices(size,1)[1]]=-np.inf
            prob=np.exp(scores-scores.max(axis=-1,keepdims=True))
            att=((prob/prob.sum(axis=-1,keepdims=True))@val).transpose(0,2,1,3).reshape(batch,size,d)
            x=x+mat(att,o)
            a=norm(x,fn)
            g=mat(a,gate)
            x=x+mat((g/(1+np.exp(-np.clip(g,-80,80))))*mat(a,up),down)
        return mat(norm(x,self.norm),self.e)

def run(name,settings):
    model=Reference(name)
    tok=Tokens(name)
    table=exp_table(name)
    prefix=[tok.bos]+tok.encode(settings["prompt"])
    notes=Path("validation.txt").read_text().splitlines()
    encoded=0
    for text in notes:
        ids=tok.encode(text)
        seq=np.array([prefix+ids[:-1]])
        output=model(seq)[0,len(prefix)-1:]
        coder=Arithmetic()
        for logits, token in zip(output,ids,strict=True):
            coder.symbol(cdf(np.rint(logits*Q).astype(np.int32),table),token)
        encoded+=(len(shorter(text,ids,coder))+7)//8
    seq=np.array([prefix+tok.encode(notes[0])])
    with threadpool_limits(limits=1):
        single=model(seq)[0]
        repeat=model(seq)[0]
        batch=model(np.concatenate([seq,seq]))[0]
        short=model(seq[:,:-1])[0]
    with threadpool_limits(limits=3):
        threaded=model(seq)[0]
    differences={}
    for key,other in [("repeat",repeat),("3 threads",threaded),("batch 2",batch),("short sequence",short)]:
        base=single[:len(other)]
        cf=lambda v:cdf(np.rint(v*Q).astype(np.int32),table)
        changes=[np.count_nonzero(cf(a)!=cf(b)) for a,b in zip(base,other)]
        differences[key]=dict(logits=int(np.count_nonzero(base!=other)),max=float(np.max(np.abs(base-other))),
                              contexts=len(changes),cdfContexts=sum(bool(c) for c in changes),entries=int(sum(changes)))
    return dict(name=name,validationBytes=encoded,differences=differences)

if __name__=="__main__":
    settings=json.loads(Path("selection.json").read_text())["settings"]
    row=run(sys.argv[1],settings[sys.argv[1]])
    Path(".models/float-"+sys.argv[1]+".json").write_text(json.dumps(row,indent=2))
    print(row)
