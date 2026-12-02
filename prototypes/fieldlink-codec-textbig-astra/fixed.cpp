// Forward pass for the frozen Llama weights. All runtime arithmetic is integer.
// The scalar dot product defines the result. AVX2 computes the same exact sum.
#include <algorithm>
#include <array>
#include <bit>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <limits>
#include <stdexcept>
#include <vector>
#ifdef __AVX2__
#include <immintrin.h>
#endif

using std::vector;
using I = int32_t;
using L = int64_t;
using Wide = __int128_t;
constexpr I Q = 16384;
constexpr I cap = (1 << 26) - 1;
I clip(L x) { return std::clamp<L>(x, -cap, cap); }
I scaled(L x, I factor, I step) {
    Wide value = Wide(x) * factor * step;
    return I(std::clamp<Wide>(value / (1 << 24), -cap, cap));
}
I root(L x) {
    if (!x) return 0;
    L r = L(1) << ((std::bit_width(uint64_t(x)) + 1) / 2);
    while (true) {
        L next = (r + x/r)/2;
        if (next >= r) return I(r);
        r = next;
    }
}

struct Source {
    FILE* file;
    explicit Source(const char* path) : file(fopen(path,"rb")) { if (!file) throw std::runtime_error("missing model"); }
    ~Source() { fclose(file); }
    template<class T> vector<T> read(size_t n) {
        vector<T> data(n);
        if (fread(data.data(),sizeof(T),n,file) != n) throw std::runtime_error("truncated model");
        if constexpr (sizeof(T)==4 && std::endian::native==std::endian::big)
            for(auto& x:data) x=std::bit_cast<I>(__builtin_bswap32(std::bit_cast<uint32_t>(I(x))));
        return data;
    }
};
I dot(const int8_t* a,const int8_t* b,I n) {
    I sum=0, j=0;
#ifdef __AVX2__
    __m256i acc=_mm256_setzero_si256(), ones=_mm256_set1_epi16(1);
    for(; j+32<=n; j+=32) {
        auto x=_mm256_loadu_si256(reinterpret_cast<const __m256i*>(a+j));
        auto w=_mm256_loadu_si256(reinterpret_cast<const __m256i*>(b+j));
        // Two products fit in signed 16 bits (2 * 127 * 127).
        auto pairs=_mm256_maddubs_epi16(_mm256_abs_epi8(x),_mm256_sign_epi8(w,x));
        acc=_mm256_add_epi32(acc,_mm256_madd_epi16(pairs,ones));
    }
    alignas(32) I parts[8];
    _mm256_store_si256(reinterpret_cast<__m256i*>(parts),acc);
    for(I p:parts) sum+=p;
#endif
    for(;j<n;j++) sum+=I(a[j])*b[j];
    return sum;
}

struct Matrix {
    vector<I> scales;
    vector<int8_t> weights;
    I width;
    Matrix(Source& s,I rows,I cols):scales(s.read<I>(rows)),weights(s.read<int8_t>(size_t(rows)*cols)),width(cols){}
    vector<I> apply(const vector<I>& x) const {
        I max=0;
        for(I v:x) max=std::max(max,std::abs(v));
        I step=std::max(1,(max+126)/127);
        vector<int8_t> a(width);
        for(I j=0;j<width;j++) a[j]=(x[j]+(x[j]>=0 ? step/2 : -step/2))/step;
        vector<I> result(scales.size());
        #pragma omp parallel for if(weights.size() >= 262144)
        for(I i=0;i<I(scales.size());i++)
            result[i]=scaled(dot(a.data(),weights.data()+size_t(i)*width,width),scales[i],step);
        return result;
    }
};
struct Layer {
    vector<I> norm;
    Matrix q,k,v,o;
    vector<I> ffNorm;
    Matrix gate,up,down;
    vector<I> keys,values;
    Layer(Source& s,I d,I f,I kd,I win):norm(s.read<I>(d)),q(s,d,d),k(s,kd,d),v(s,kd,d),o(s,d,d),
        ffNorm(s.read<I>(d)),gate(s,f,d),up(s,f,d),down(s,d,f),keys(win*kd),values(win*kd){}
};
struct Model {
    I d,ff,n,heads,kv,vocab,window,interleaved,eps,invsqrt,hd,kd;
    vector<I> cosine,sine,expTable,final;
    vector<Matrix> embeddings;
    vector<Layer> layers;
    Model(const char* file) {
        Source s(file);
        auto h=s.read<I>(10);
        d=h[0]; ff=h[1]; n=h[2]; heads=h[3]; kv=h[4]; vocab=h[5]; window=h[6]; interleaved=h[7]; eps=h[8]; invsqrt=h[9];
        hd=d/heads; kd=hd*kv;
        cosine=s.read<I>(window*hd/2); sine=s.read<I>(window*hd/2); expTable=s.read<I>(5121);
        embeddings.emplace_back(s,vocab,d); final=s.read<I>(d);
        for(I i=0;i<n;i++) layers.emplace_back(s,d,ff,kd,window);
        if (fgetc(s.file)!=EOF) throw std::runtime_error("unexpected frozen model length");
    }
    vector<I> normalize(const vector<I>& x,const vector<I>& weights) const {
        L square=0;
        for(I a:x) square+=L(a)*a;
        I norm=root(square/d+eps);
        vector<I> out(d);
        for(I j=0;j<d;j++) out[j]=clip(L(x[j])*weights[j]/norm);
        return out;
    }
    void rotate(vector<I>& x,I pos) const {
        for(I off=0;off<I(x.size());off+=hd) for(I j=0;j<hd/2;j++){
            I a=off+(interleaved ? 2*j : j), b=a+(interleaved ? 1 : hd/2);
            I c=cosine[pos*hd/2+j],s=sine[pos*hd/2+j],v=x[a],w=x[b];
            x[a]=clip((L(v)*c-L(w)*s)/Q); x[b]=clip((L(v)*s+L(w)*c)/Q);
        }
    }
    I exponential(L delta) const { return expTable[std::min<L>(5120,(delta+32)/64)]; }
    void step(I token,I pos,I* logits) {
        auto& e=embeddings.front();
        vector<I> x(d);
        for(I j=0;j<d;j++) x[j]=I(L(e.weights[token*d+j])*e.scales[token]*Q/(1<<24));
        for(auto& l:layers) {
            auto att=normalize(x,l.norm), q=l.q.apply(att), k=l.k.apply(att), v=l.v.apply(att);
            rotate(q,pos); rotate(k,pos);
            std::copy(k.begin(),k.end(),l.keys.begin()+pos*kd);
            std::copy(v.begin(),v.end(),l.values.begin()+pos*kd);
            vector<I> y(d), scores(pos+1);
            for(I h=0;h<heads;h++) {
                I off=(h/(heads/kv))*hd;
                for(I t=0;t<=pos;t++){
                    L score=0;
                    for(I j=0;j<hd;j++) score+=L(q[h*hd+j])*l.keys[t*kd+off+j];
                    scores[t]=clip((score/Q)*invsqrt/Q);
                }
                I best=*std::max_element(scores.begin(),scores.end());
                L total=0;
                for(I& w:scores) {w=exponential(best-w); total+=w;}
                for(I j=0;j<hd;j++){
                    L sum=0;
                    for(I t=0;t<=pos;t++) sum+=L(scores[t])*l.values[t*kd+off+j];
                    y[h*hd+j]=I(sum/total);
                }
            }
            auto delta=l.o.apply(y);
            for(I j=0;j<d;j++) x[j]=clip(L(x[j])+delta[j]);
            auto norm=normalize(x,l.ffNorm),g=l.gate.apply(norm),u=l.up.apply(norm);
            for(I j=0;j<ff;j++){
                I ex=exponential(std::abs(g[j]));
                L silu=L(g[j])*(g[j]>=0 ? 1<<24 : ex)/((1<<24)+ex);
                g[j]=clip(silu*u[j]/Q);
            }
            delta=l.down.apply(g);
            for(I j=0;j<d;j++) x[j]=clip(L(x[j])+delta[j]);
        }
        auto out=e.apply(normalize(x,final));
        std::copy(out.begin(),out.end(),logits);
    }
};
extern "C" {
void* load_model(const char* file) {try {return new Model(file);} catch(...) {return nullptr;} }
void free_model(Model* m) {delete m;}
void step(Model* m,I token,I pos,I* out) {m->step(token,pos,out);}
}
