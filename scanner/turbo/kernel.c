#include <stdint.h>
#include <wasm_simd128.h>
#define X(n) __attribute__((export_name(n)))
#define CW 80
#define CH 112
#define T 32
extern unsigned char __heap_base; static uint32_t top=0;
X("alloc") void* alloc(uint32_t n){ if(!top) top=((uint32_t)&__heap_base+63)&~63; uint32_t p=top; top=(top+n+63)&~63; uint32_t need=(top+65535)>>16,h=__builtin_wasm_memory_size(0); if(need>h) __builtin_wasm_memory_grow(0,need-h); return (void*)p; }
X("mark") uint32_t mark(){return top;} X("release") void release(uint32_t p){top=p;}
static inline float fabsf_(float a){return __builtin_fabsf(a);} static inline float sqrtf_(float a){return __builtin_sqrtf(a);}

/* ---- fingerprints ---- */
static const int16_t TX[T]={13,39,64,90,115,13,39,64,90,115,13,39,64,90,115,13,39,64,90,115,13,47,81,115,13,47,81,115,13,47,81,115};
static const int16_t TY[T]={26,26,26,26,26,48,48,48,48,48,70,70,70,70,70,92,92,92,92,92,128,128,128,128,152,152,152,152,180,180,180,180};
static float C8[8][8]; static uint8_t FU[32],FV[32]; static int ready=0;
static float cosq(int n){ /* cos(pi*n/16) */ static const float c[9]={1,0.98078528f,0.92387953f,0.83146961f,0.70710678f,0.55557023f,0.38268343f,0.19509032f,0}; n&=31; if(n>16)n=32-n; return n<=8?c[n]:-c[16-n]; }
X("init") void init(){ for(int k=0;k<8;k++)for(int x=0;x<8;x++)C8[k][x]=cosq((2*x+1)*k)*(k?1:0.70710678f); int n=0; for(int s=1;n<32;s++)for(int u=0;u<=s&&n<32;u++){int v=s-u; if(u<8&&v<8){FU[n]=u;FV[n]=v;n++;}} ready=1; }
static uint32_t I[(CW+1)*(CH+1)];
/* The coarsest bits alone survive a place that is a few percent off. */
X("coarse") void coarse(uint32_t*mask,uint32_t m){ for(int t=0;t<T;t++)mask[t]=m; }
X("integral") void integral(const uint8_t*g){ for(int x=0;x<=CW;x++)I[x]=0; for(int y=0;y<CH;y++){uint32_t s=0,*r=I+(y+1)*(CW+1);r[0]=0;for(int x=0;x<CW;x++){s+=g[y*CW+x];r[x+1]=s+r[x+1-(CW+1)];}} }
static inline int cl(int v,int hi){return v<0?0:v>hi?hi:v;}
/* 32 tiles, moved by dx, dy and scaled round the middle. keep: how many of the strongest bits count. Returns bits and mask. */
X("tiles") void tiles(uint32_t*bits,uint32_t*mask,float dx,float dy,float sc,int keep){
  for(int t=0;t<T;t++){ int xs[9],ys[9];
    for(int i=0;i<9;i++){ xs[i]=cl((int)((TX[t]*.5f+2*i-40)*sc+40+dx*.5f+0.5f),CW); ys[i]=cl((int)((TY[t]*.5f+2*i-56)*sc+56+dy*.5f+0.5f),CH); }
    float c[8][8],m[8][8];
    for(int j=0;j<8;j++){ uint32_t*a=I+ys[j]*(CW+1),*b=I+ys[j+1]*(CW+1); for(int i=0;i<8;i++){ int n=(xs[i+1]-xs[i])*(ys[j+1]-ys[j]); c[j][i]=n>0?(float)(b[xs[i+1]]-b[xs[i]]-a[xs[i+1]]+a[xs[i]])/n:0; } }
    for(int j=0;j<8;j++)for(int k=0;k<7+1;k++){ v128_t s=wasm_f32x4_mul(wasm_v128_load(c[j]),wasm_v128_load(C8[k])); s=wasm_f32x4_add(s,wasm_f32x4_mul(wasm_v128_load(c[j]+4),wasm_v128_load(C8[k]+4))); m[k][j]=wasm_f32x4_extract_lane(s,0)+wasm_f32x4_extract_lane(s,1)+wasm_f32x4_extract_lane(s,2)+wasm_f32x4_extract_lane(s,3); }
    float f[32]; uint32_t b=0;
    for(int n=0;n<32;n++){ float*r=m[FU[n]],*k=C8[FV[n]],s=0; for(int j=0;j<8;j++)s+=r[j]*k[j]; f[n]=fabsf_(s); if(s>0)b|=1u<<n; }
    bits[t]=b;
    if(mask){ uint32_t q=0; for(int k=0;k<32-keep;k++){int w=-1;for(int n=0;n<32;n++)if(!(q>>n&1)&&(w<0||f[n]<f[w]))w=n;q|=1u<<w;} mask[t]=~q; } } }

/* h: size x 32 words. lut: 32 tables of 16 int8, by tile. Keeps the best K. */
static inline v128_t dist4(const uint32_t*h,v128_t q,v128_t m){ v128_t p=wasm_i8x16_popcnt(wasm_v128_and(wasm_v128_xor(wasm_v128_load(h),q),m)); return wasm_u32x4_extadd_pairwise_u16x8(wasm_u16x8_extadd_pairwise_u8x16(p)); }
/* one table for the first 20 (picture) tiles, one for the rest */
static inline int score(const uint32_t*h,const v128_t*q,const v128_t*m,v128_t la,v128_t lb){
  v128_t a=wasm_i16x8_narrow_i32x4(dist4(h,q[0],m[0]),dist4(h+4,q[1],m[1])),b=wasm_i16x8_narrow_i32x4(dist4(h+8,q[2],m[2]),dist4(h+12,q[3],m[3]));
  v128_t c=wasm_i16x8_narrow_i32x4(dist4(h+16,q[4],m[4]),dist4(h+20,q[5],m[5])),d=wasm_i16x8_narrow_i32x4(dist4(h+24,q[6],m[6]),dist4(h+28,q[7],m[7]));
  v128_t f=wasm_i8x16_const_splat(15),lo=wasm_u8x16_min(wasm_i8x16_narrow_i16x8(a,b),f),hi=wasm_u8x16_min(wasm_i8x16_narrow_i16x8(c,d),f);
  v128_t s1=wasm_i8x16_swizzle(la,lo),sp=wasm_i8x16_swizzle(la,hi),sq=wasm_i8x16_swizzle(lb,hi);
  v128_t s2=wasm_i8x16_shuffle(sp,sq,0,1,2,3,20,21,22,23,24,25,26,27,28,29,30,31);
  v128_t s=wasm_i16x8_add(wasm_i16x8_extadd_pairwise_i8x16(s1),wasm_i16x8_extadd_pairwise_i8x16(s2)); s=wasm_i32x4_extadd_pairwise_i16x8(s);
  return wasm_i32x4_extract_lane(s,0)+wasm_i32x4_extract_lane(s,1)+wasm_i32x4_extract_lane(s,2)+wasm_i32x4_extract_lane(s,3); }
X("search") int search(const uint32_t*h,int size,const uint32_t*q,const uint32_t*m,const int8_t*lut,int K,int32_t*look,int32_t*val){
  v128_t Q[8],M[8]; for(int i=0;i<8;i++){Q[i]=wasm_v128_load(q+4*i);M[i]=wasm_v128_load(m+4*i);} v128_t la=wasm_v128_load(lut),lb=wasm_v128_load(lut+16);
  int n=0,least=-9999; for(int i=0;i<size;i++,h+=32){ int s=score(h,Q,M,la,lb); if(s<=least)continue; int p=n<K?n++:K-1; while(p>0&&val[p-1]<s){val[p]=val[p-1];look[p]=look[p-1];p--;} val[p]=s;look[p]=i; if(n==K)least=val[K-1]; }
  return n; }
/* the same for a few looks */
X("rescore") void rescore(const uint32_t*h,const int32_t*look,int n,const uint32_t*q,const uint32_t*m,const int8_t*lut,int32_t*best){ v128_t Q[8],M[8]; for(int i=0;i<8;i++){Q[i]=wasm_v128_load(q+4*i);M[i]=wasm_v128_load(m+4*i);} v128_t la=wasm_v128_load(lut),lb=wasm_v128_load(lut+16); for(int i=0;i<n;i++){int s=score(h+32*look[i],Q,M,la,lb); if(s>best[i])best[i]=s;} }
/* straighten: m maps raster pixels to picture pixels. Outside is 0. Between three true points of a row, places are interpolated; over one card that is exact to a fraction of a pixel. */
X("warp") void warp(const uint8_t*g,int w,int h,const float*m,uint8_t*o){ for(int y=0;y<CH;y++){ float v=y+.5f; float px[3],py[3]; for(int i=0;i<3;i++){float u=i*(CW/2)+.5f,z=1/(m[6]*u+m[7]*v+m[8]);px[i]=(m[0]*u+m[1]*v+m[2])*z-.5f;py[i]=(m[3]*u+m[4]*v+m[5])*z-.5f;}
  for(int i=0;i<2;i++){ float dx=(px[i+1]-px[i])/(CW/2),dy=(py[i+1]-py[i])/(CW/2); int fx=(int)(px[i]*65536),fy=(int)(py[i]*65536),sx=(int)(dx*65536),sy=(int)(dy*65536);
    int ex=fx+sx*(CW/2-1),ey=fy+sy*(CW/2-1),lx=(w-2)<<16,ly=(h-2)<<16; int in=fx>=0&&fy>=0&&ex>=0&&ey>=0&&fx<lx&&fy<ly&&ex<lx&&ey<ly;
    for(int x=0;x<CW/2;x++,fx+=sx,fy+=sy){ if(!in&&(fx<0||fy<0||fx>=lx||fy>=ly)){*o++=0;continue;} int ax=(fx>>8)&255,ay=(fy>>8)&255; const uint8_t*p=g+(fy>>16)*w+(fx>>16); *o++=((p[0]*(256-ax)+p[1]*ax)*(256-ay)+(p[w]*(256-ax)+p[w+1]*ax)*ay+32768)>>16; } } } }

/* ---- edges ---- */
/* 1-4-6-4-1 both ways, then central differences. gx, gy: int16; mag: uint16 */
X("edges") void edges(const uint8_t*g,int w,int h,uint8_t*b,int16_t*gx,int16_t*gy,uint16_t*mag){
  uint16_t*t=alloc(2*w); uint32_t keepTop=(uint32_t)t;
  for(int y=0;y<h;y++){ const uint8_t*r0=g+cl(y-2,h-1)*w,*r1=g+cl(y-1,h-1)*w,*r2=g+y*w,*r3=g+cl(y+1,h-1)*w,*r4=g+cl(y+2,h-1)*w;
    for(int x=0;x<w;x++)t[x]=r0[x]+r4[x]+4*(r1[x]+r3[x])+6*r2[x];
    uint8_t*o=b+y*w; for(int x=2;x<w-2;x++)o[x]=(t[x-2]+t[x+2]+4*(t[x-1]+t[x+1])+6*t[x]+128)>>8; o[0]=o[1]=o[2];o[w-1]=o[w-2]=o[w-3]; }
  for(int y=1;y<h-1;y++)for(int x=1;x<w-1;x++){ int i=y*w+x; int a=b[i-w-1],c=b[i-w+1],e=b[i+w-1],f=b[i+w+1]; int X_=c+f-a-e+2*(b[i+1]-b[i-1]),Y_=e+f-a-c+2*(b[i+w]-b[i-w]); gx[i]=X_;gy[i]=Y_; mag[i]=(uint16_t)sqrtf_((float)(X_*X_+Y_*Y_)); }
  top=keepTop; }
/* Line segments by growing regions of equal gradient direction (after LSD, von Gioi et al.). out: x1 y1 x2 y2 nx ny strength */
X("segments") int segments(int w,int h,const int16_t*gx,const int16_t*gy,const uint16_t*mag,int least,float minLen,float*out,int maxOut){
  uint8_t*used=alloc(w*h); uint32_t rel=(uint32_t)used; __builtin_memset(used,0,w*h);
  int*st=alloc(4*w*h); 
  /* seeds, strongest first in 64 buckets; only ridge pixels */
  int cnt[65]={0}; int*seed=alloc(4*w*h); 
  #define B(m) (63-cl((m)>>3,63))
  for(int pass=0;pass<2;pass++){ for(int y=2;y<h-2;y++)for(int x=2;x<w-2;x++){int i=y*w+x,m=mag[i]; if(m<least)continue; int ax=(gx[i]<0?-gx[i]:gx[i]),ay=(gy[i]<0?-gy[i]:gy[i]),d=ax>ay?1:w; if(m<mag[i-d]||m<=mag[i+d])continue; if(pass)seed[cnt[B(m)]++]=i; else cnt[B(m)+1]++; } if(!pass)for(int k=1;k<=64;k++)cnt[k]+=cnt[k-1]; }
  int ns=cnt[63],n=0;
  for(int s=0;s<ns&&n<maxOut;s++){ int i0=seed[s]; if(used[i0])continue; float m0=mag[i0],cx=gx[i0]/m0,cy=gy[i0]/m0,sx=cx,sy=cy; int k=0,e=0; st[e++]=i0; used[i0]=1;
    while(k<e){ int i=st[k++]; for(int dy=-1;dy<=1;dy++)for(int dx=-1;dx<=1;dx++){ int j=i+dy*w+dx; int x=j%w; if(used[j]||mag[j]<least||x<2||x>=w-2||j<2*w||j>=(h-2)*w)continue; float m=mag[j],d=(gx[j]*cx+gy[j]*cy)/m; if(d<0.94f)continue; used[j]=1; st[e++]=j; sx+=gx[j]/m;sy+=gy[j]/m; float l=sqrtf_(sx*sx+sy*sy);cx=sx/l;cy=sy/l; } }
    if(e<minLen){ continue; }
    float W=0,mx=0,my=0; for(k=0;k<e;k++){float m=mag[st[k]];int x=st[k]%w,y=st[k]/w;W+=m;mx+=m*x;my+=m*y;} mx/=W;my/=W;
    float a=0,b=0,c=0; for(k=0;k<e;k++){float m=mag[st[k]],x=st[k]%w-mx,y=st[k]/w-my;a+=m*x*x;b+=m*x*y;c+=m*y*y;}
    /* main axis: start across the gradient, sharpen by power steps */
    float ux=-cy,uy=cx; for(int r=0;r<4;r++){float vx=a*ux+b*uy,vy=b*ux+c*uy,l=sqrtf_(vx*vx+vy*vy)+1e-9f;ux=vx/l;uy=vy/l;}
    float lo=0,hi=0,wd=0; for(k=0;k<e;k++){float x=st[k]%w-mx,y=st[k]/w-my,t=x*ux+y*uy,d=fabsf_(-x*uy+y*ux);if(t<lo)lo=t;if(t>hi)hi=t;wd+=d*mag[st[k]];}
    wd/=W; float len=hi-lo; if(len<minLen||wd>1.6f||e<len*1.0f)continue;
    float*o=out+7*n++; o[0]=mx+lo*ux+.5f;o[1]=my+lo*uy+.5f;o[2]=mx+hi*ux+.5f;o[3]=my+hi*uy+.5f;o[4]=cx;o[5]=cy;o[6]=W/e; }
  top=rel; return n; }
/* share of the way from a to b that lies on an edge running along it, -1..: outside the picture does not count */
X("support") float support(int w,int h,const int16_t*gx,const int16_t*gy,const uint16_t*mag,float ax,float ay,float bx,float by,int reach){
  float dx=bx-ax,dy=by-ay,len=sqrtf_(dx*dx+dy*dy),nx=-dy/len,ny=dx/len; int n=(int)(len/3),hit=0,all=0; if(n<4)n=4;
  for(int i=0;i<n;i++){ float t=.05f+.9f*(i+.5f)/n,x=ax+dx*t,y=ay+dy*t; int ok=0,in=0; for(int o=-reach;o<=reach&&!ok;o++){int u=(int)(x+nx*o),v=(int)(y+ny*o); if(u<1||v<1||u>=w-1||v>=h-1)continue; in=1; int j=v*w+u,m=mag[j]; if(m>=16&&fabsf_(gx[j]*nx+gy[j]*ny)>.93f*m)ok=1;} all+=in;hit+=ok; }
  return all*2<n?-1:(float)hit/all; }
/* Lays the lines every card has over the edges near a supposed card. m: card mm -> picture. Moves by up to 3.5 mm. out: dx dy score */
#define VX 145
#define HY 195
X("lines") float lines(int w,int h,const int16_t*gx,const int16_t*gy,const uint16_t*mag,const uint8_t*ex,const float*m,float*out){
  static float V[VX],H[HY],cv[VX],ch[HY]; for(int i=0;i<VX;i++)V[i]=cv[i]=0; for(int i=0;i<HY;i++)H[i]=ch[i]=0;
  /* directions of the card's axes in the picture, at its middle */
  float zc=m[6]*31.5f+m[7]*44+m[8],xc=(m[0]*31.5f+m[1]*44+m[2])/zc,yc=(m[3]*31.5f+m[4]*44+m[5])/zc;
  float ax=(m[0]-xc*m[6]),ay=(m[3]-yc*m[6]),bx=(m[1]-xc*m[7]),by=(m[4]-yc*m[7]); float la=sqrtf_(ax*ax+ay*ay),lb=sqrtf_(bx*bx+by*by); ax/=la;ay/=la;bx/=lb;by/=lb;
  /* normals: a vertical line's gradient is across the long axis */
  float vx=-by,vy=bx,hx=-ay,hy=ax;
  int lx=(w-1)<<16,ly=(h-1)<<16;
  for(int pass=0;pass<2;pass++){ /* fine along the profile, coarse along the lines */
    int n=pass?HY:VX,rows=pass?28:39,half=n/2; float nx=pass?hx:vx,ny=pass?hy:vy; for(int j=0;j<rows;j++){ float c=1.1f+2.25f*j,px[3],py[3]; for(int i=0;i<3;i++){ float p=-4.5f+.5f*half*i,u=pass?c:p,v=pass?p:c,z=1/(m[6]*u+m[7]*v+m[8]);px[i]=(m[0]*u+m[1]*v+m[2])*z;py[i]=(m[3]*u+m[4]*v+m[5])*z; }
      float*hit=pass?H:V,*cnt=pass?ch:cv;
      for(int i=0;i<2;i++){ int fx=(int)(px[i]*65536),fy=(int)(py[i]*65536),sx=(int)((px[i+1]-px[i])/half*65536),sy=(int)((py[i+1]-py[i])/half*65536); int q=i*half; for(int e=i?n:half;q<e;q++,fx+=sx,fy+=sy){ if(fx<65536||fy<65536||fx>=lx||fy>=ly)continue; int k=(fy>>16)*w+(fx>>16); if(ex[k])continue; cnt[q]++; int g=mag[k]; if(g<14)continue; float d=gx[k]*nx+gy[k]*ny; if(d*d<.8836f*g*g)continue; hit[q]++; } } } }
  float mv=0,mh=0; for(int i=0;i<VX;i++){V[i]=cv[i]>5?V[i]/(cv[i]+3):0;mv+=V[i];} for(int i=0;i<HY;i++){H[i]=ch[i]>4?H[i]/(ch[i]+2):0;mh+=H[i];} mv/=VX;mh/=HY;
  static const float TV[6][2]={{0,1},{2.5f,.5f},{4.5f,.6f},{58.5f,.6f},{60.5f,.5f},{63,1}},TH[11][2]={{0,1},{2.5f,.4f},{9.2f,.7f},{10.5f,.3f},{49.5f,.8f},{54,.5f},{55.5f,.7f},{81.5f,.6f},{84,.3f},{85.5f,.5f},{88,1}};
  float bv=-9,bh=-9;int iv=0,ih=0; for(int s=-7;s<=7;s++){ float a=-.012f*(s<0?-s:s); float t=a; for(int q=0;q<6;q++){int i=(int)(TV[q][0]*2+9.5f)+s; float e=0; for(int r=-1;r<=1;r++)if(i+r>=0&&i+r<VX&&V[i+r]>e)e=V[i+r]; t+=TV[q][1]*(e-mv);} if(t>bv){bv=t;iv=s;} t=a; for(int q=0;q<11;q++){int i=(int)(TH[q][0]*2+9.5f)+s; float e=0; for(int r=-1;r<=1;r++)if(i+r>=0&&i+r<HY&&H[i+r]>e)e=H[i+r]; t+=TH[q][1]*(e-mh);} if(t>bh){bh=t;ih=s;} }
  out[0]=iv*.5f;out[1]=ih*.5f; return out[2]=bv+bh; }

/* Marks a four-sided area. q: 4 corners in turn */
X("paint") void paint(uint8_t*ex,int w,int h,const float*q){ float lo=1e9f,hi=-1e9f; for(int i=0;i<4;i++){float y=q[2*i+1];if(y<lo)lo=y;if(y>hi)hi=y;} int y0=lo<0?0:(int)lo,y1=hi>h-1?h-1:(int)hi;
  for(int y=y0;y<=y1;y++){ float a=1e9f,b=-1e9f; for(int i=0;i<4;i++){ const float*p=q+2*i,*r=q+2*((i+1)&3); if((p[1]<=y)==(r[1]<=y))continue; float x=p[0]+(y-p[1])*(r[0]-p[0])/(r[1]-p[1]); if(x<a)a=x;if(x>b)b=x; } if(b<a)continue; int x0=a<0?0:(int)a,x1=b>w-1?w-1:(int)b; if(x1>=x0)__builtin_memset(ex+y*w+x0,1,x1-x0+1); } }
/* distance of each tile from a look */
X("apart") void apart(const uint32_t*h,const uint32_t*q,const uint32_t*m,uint8_t*d){ for(int t=0;t<T;t++)d[t]=__builtin_popcount((h[t]^q[t])&m[t]); }
