"""Independent-note arithmetic codec. Pack artifacts, tokenizer and settings are the wire contract."""
import ctypes as ct
import hashlib
import json
import os
from pathlib import Path
import re
import numpy as np
import sentencepiece
from tokenizers import Tokenizer

ROOT = Path(".models")
Q = 16384
MASK = 2**32-1
HALF = 2**31
QUARTER = 2**30

def gamma(n):
    bits = f"{n+1:b}"
    return "0"*(len(bits)-1)+bits

class Bits:
    def __init__(self, bits):
        self.bits, self.pos = bits, 0
    def read(self, pad=False):
        if self.pos >= len(self.bits):
            if pad: return 0
            raise ValueError("short field")
        self.pos += 1
        return int(self.bits[self.pos-1])
    def gamma(self):
        width = 0
        while not self.read(): width += 1
        n = 1
        for _ in range(width): n = 2*n+self.read()
        return n-1

class Arithmetic:
    def __init__(self, source=None):
        self.lo, self.hi, self.pending = 0, MASK, 0
        self.source, self.value, self.out = source, 0, []
        if source:
            for _ in range(32): self.value = 2*self.value+source.read(True)
    def symbol(self, cdf, symbol=None):
        extent = self.hi-self.lo+1
        total = int(cdf[-1])
        if self.source:
            target = ((self.value-self.lo+1)*total-1)//extent
            symbol = int(np.searchsorted(cdf,target,side="right"))-1
        self.hi = self.lo + extent*int(cdf[symbol+1])//total - 1
        self.lo += extent*int(cdf[symbol])//total
        while True:
            if self.hi < HALF: offset = 0
            elif self.lo >= HALF: offset = HALF
            elif self.lo >= QUARTER and self.hi < 3*QUARTER: offset = QUARTER
            else: break
            if self.source:
                self.value = 2*(self.value-offset)+self.source.read(True)
            elif offset == QUARTER: self.pending += 1
            else:
                bit = int(offset==HALF)
                self.out.extend([str(bit),str(1-bit)*self.pending])
                self.pending = 0
            self.hi = 2*(self.hi-offset)+1
            self.lo = 2*(self.lo-offset)
        return symbol
    def finish(self):
        bit = int(self.lo>=QUARTER)
        return "".join(self.out)+str(bit)+str(1-bit)*(self.pending+1)

class Tokens:
    def __init__(self,name):
        self.stories = name=="stories"
        path = ROOT/name
        self.tok = sentencepiece.SentencePieceProcessor(model_file=str(path/"tok512.model")) if self.stories else Tokenizer.from_file(str(path/"tokenizer.json"))
        self.bos = 1 if self.stories else 0
        self.vocab = self.tok.vocab_size() if self.stories else self.tok.get_vocab_size()
    def encode(self,text):
        return self.tok.encode(text) if self.stories else self.tok.encode(text,add_special_tokens=False).ids
    def decode(self,ids):
        return self.tok.decode(ids) if self.stories else self.tok.decode(ids,skip_special_tokens=False)

def cdf(logits,table):
    steps = np.minimum(5120,(logits.max()-logits+32)//64)
    weights = table[steps]
    shift = max(0,int(weights.sum(dtype=np.int64)).bit_length()-23)
    freq = (weights>>shift)+1
    out = np.empty(len(freq)+1,dtype=np.int32)
    out[0] = 0
    np.cumsum(freq,out=out[1:])
    return out

def exp_table(name):
    with (ROOT/name/"frozen.bin").open("rb") as f:
        d,_,_,heads,_,_,window,*_ = np.fromfile(f,"<i4",10)
        f.seek(40+2*int(window)*int(d//heads//2)*4)
        return np.fromfile(f,"<i4",5121)

class Fixed:
    def __init__(self,name,kernel="native"):
        self.name, self.tokens = name, Tokens(name)
        lib = ct.CDLL(str((ROOT/(kernel+".so")).resolve()))
        lib.load_model.restype = ct.c_void_p
        lib.load_model.argtypes = [ct.c_char_p]
        lib.free_model.argtypes = [ct.c_void_p]
        lib.step.argtypes = [ct.c_void_p,ct.c_int,ct.c_int,np.ctypeslib.ndpointer(np.int32,flags="C_CONTIGUOUS")]
        self.lib = lib
        self.ptr = lib.load_model(os.fsencode(ROOT/name/"frozen.bin"))
        if not self.ptr: raise ValueError("invalid frozen model "+name)
        self.table = exp_table(name)
    def close(self):
        self.lib.free_model(self.ptr)
    def logits(self,token,pos):
        out = np.empty(self.tokens.vocab,np.int32)
        self.lib.step(self.ptr,token,pos,out)
        return out
    def start(self,prompt):
        ids = [self.tokens.bos]+self.tokens.encode(prompt)
        for pos,tok in enumerate(ids): logits = self.logits(tok,pos)
        self.start_cdf = cdf(logits,self.table)
        self.start_pos = len(ids)
    def next(self,tok,pos):
        if pos == 127:
            return self.start_cdf, self.start_pos
        return cdf(self.logits(tok,pos), self.table),pos+1
    def ids(self,text):
        if re.search(r"[\ud800-\udfff]",text): return None
        ids = self.tokens.encode(text)
        return ids if self.tokens.decode(ids)==text else None
    def encode(self,text):
        ids = self.ids(text)
        if ids is None: return literal(text)
        coder,dist,pos = Arithmetic(),self.start_cdf,self.start_pos
        for i,tok in enumerate(ids):
            coder.symbol(dist,tok)
            if i+1<len(ids): dist,pos = self.next(tok,pos)
        return shorter(text,ids,coder)
    def encode_prefixes(self,texts):
        # Adjacent sorted token strings can share already computed KV/CDF prefixes.
        # The first token always starts from the fixed prompt. No cache is transmitted.
        result = {}
        items = []
        for text in texts:
            ids = self.ids(text)
            if ids is None: result[text]=literal(text)
            elif len(ids)+self.start_pos >= 127: result[text]=self.encode(text)
            else: items.append((ids,text))
        past = []
        dists = [self.start_cdf]
        for ids,text in sorted(items):
            shared = 0
            while shared<min(len(ids)-1,len(past),len(dists)-1) and ids[shared]==past[shared]: shared+=1
            del dists[shared+1:]
            for j in range(shared,len(ids)-1):
                dist,_ = self.next(ids[j],self.start_pos+j)
                dists.append(dist)
            coder = Arithmetic()
            for i,tok in enumerate(ids): coder.symbol(dists[i],tok)
            result[text] = shorter(text,ids,coder)
            past = ids
        return result
    def decode(self,bits):
        source = Bits(bits)
        raw = source.read()
        count = source.gamma()
        if raw:
            if count > (len(bits)-source.pos)//8: raise ValueError("short literal")
            return bytes(int("".join(str(source.read()) for _ in range(8)),2) for _ in range(count)).decode("utf8","surrogatepass")
        # Every alternative has positive mass and total mass is below 2**24.
        # This conservative expansion bound scales with the input, with no note length cap.
        if count > (len(bits)+32)*((1<<24)//(self.tokens.vocab-1)+1):
            raise ValueError("token count exceeds arithmetic field capacity")
        coder,dist,pos = Arithmetic(source),self.start_cdf,self.start_pos
        ids = []
        for i in range(count):
            tok = coder.symbol(dist)
            ids.append(tok)
            if i+1<count: dist,pos=self.next(tok,pos)
        return self.tokens.decode(ids)

def literal(text):
    raw = text.encode("utf8","surrogatepass")
    return "1"+gamma(len(raw))+"".join(f"{v:08b}" for v in raw)
def shorter(text,ids,coder):
    token_bits = "0"+gamma(len(ids))+(coder.finish() if ids else "")
    raw = literal(text)
    return raw if len(raw)<len(token_bits) else token_bits
