// GUTSWING character sculptor: SDF evaluator, sampler, previewer and texture baker.
// gcc -O3 -march=native -ffast-math -fopenmp -shared -fPIC sdf.c -o build/libsdf.so -lm
#include <math.h>
#include <string.h>
#include <stdlib.h>
#include <stdint.h>
#include <omp.h>
#define NM 14
// material layout: 0-2 rgb, 3 hide(tint) mask, 4 rough, 5 fur amount, 6-8 flow, 9 wrinkle amount, 10 glow, 11 flesh(wet), 12 fur length scale, 13 spare
typedef struct { int type, op, mat, pad; float k, mk, c[3], R[9], p[12], bc[3], br; } Prim;
typedef struct {float x,y,z;} V;
static inline V v(float x,float y,float z){V a={x,y,z};return a;}
static inline V add(V a,V b){return v(a.x+b.x,a.y+b.y,a.z+b.z);}
static inline V sub(V a,V b){return v(a.x-b.x,a.y-b.y,a.z-b.z);}
static inline V mul(V a,float s){return v(a.x*s,a.y*s,a.z*s);}
static inline float dot(V a,V b){return a.x*b.x+a.y*b.y+a.z*b.z;}
static inline float len(V a){return sqrtf(dot(a,a));}
static inline V nrm(V a){float l=len(a);return l>1e-12f?mul(a,1.f/l):v(0,1,0);}
static inline V cross(V a,V b){return v(a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x);}
static inline float clampf(float x,float a,float b){return x<a?a:x>b?b:x;}
static inline float sst(float a,float b,float x){float t=clampf((x-a)/(b-a),0,1);return t*t*(3-2*t);}

static float ell(V p,const float*r){
  float a=p.x/r[0],b=p.y/r[1],c=p.z/r[2]; float k0=sqrtf(a*a+b*b+c*c);
  if(k0<1e-4f){float m=r[0]<r[1]?r[0]:r[1];return -(m<r[2]?m:r[2]);}
  float d=a/r[0],e=b/r[1],f=c/r[2]; float k1=sqrtf(d*d+e*e+f*f);
  return k0*(k0-1.f)/k1;
}
static float rcone(V p,V a,V b,float r1,float r2){
  V ba=sub(b,a); float l2=dot(ba,ba),rr=r1-r2,a2=l2-rr*rr,il2=1.f/l2;
  V pa=sub(p,a); float y=dot(pa,ba),z=y-l2; V q=sub(mul(pa,l2),mul(ba,y)); float x2=dot(q,q),y2=y*y*l2,z2=z*z*l2;
  float k=(rr>0?1.f:rr<0?-1.f:0.f)*rr*rr*x2;
  if((z>0?1.f:-1.f)*a2*z2>k) return sqrtf(x2+z2)*il2-r2;
  if((y>0?1.f:-1.f)*a2*y2<k) return sqrtf(x2+y2)*il2-r1;
  return (sqrtf(x2*a2*il2)+y*rr)*il2-r1;
}
static float bez(V p,const float*q,float r0,float r1,float r2){ // quadratic bezier tube, radii at 0,.5,1
  V a=v(q[0],q[1],q[2]),b=v(q[3],q[4],q[5]),c=v(q[6],q[7],q[8]);
  float best=1e9f,bt=0; const int N=10; 
  for(int i=0;i<=N;i++){float t=i/(float)N,s=1-t;V w=add(add(mul(a,s*s),mul(b,2*s*t)),mul(c,t*t));V d=sub(p,w);float e=dot(d,d);if(e<best){best=e;bt=t;}}
  float h=1.f/N; for(int it=0;it<5;it++){ h*=.5f; for(int j=-1;j<=1;j+=2){float t=clampf(bt+j*h,0,1),s=1-t;V w=add(add(mul(a,s*s),mul(b,2*s*t)),mul(c,t*t));V d=sub(p,w);float e=dot(d,d);if(e<best){best=e;bt=t;}}}
  float s=1-bt; float r=r0*s*s+2*bt*s*(2*r1-.5f*r0-.5f*r2)+r2*bt*bt;
  return sqrtf(best)-r;
}
static inline uint32_t hsh(int x,int y,int z){uint32_t h=(uint32_t)x*374761393u+(uint32_t)y*668265263u+(uint32_t)z*2147483647u*3u+(uint32_t)z*1274126177u;h=(h^(h>>13))*1274126177u;return h^(h>>16);}
static inline float hf(int x,int y,int z){return (hsh(x,y,z)&0xffffff)/8388607.5f-1.f;}
static float noise(V p){ int X=(int)floorf(p.x),Y=(int)floorf(p.y),Z=(int)floorf(p.z); float x=p.x-X,y=p.y-Y,z=p.z-Z; 
  x=x*x*(3-2*x);y=y*y*(3-2*y);z=z*z*(3-2*z);
  float a=hf(X,Y,Z),b=hf(X+1,Y,Z),c=hf(X,Y+1,Z),d=hf(X+1,Y+1,Z),e=hf(X,Y,Z+1),f=hf(X+1,Y,Z+1),g=hf(X,Y+1,Z+1),h=hf(X+1,Y+1,Z+1);
  a+=(b-a)*x;c+=(d-c)*x;e+=(f-e)*x;g+=(h-g)*x;a+=(c-a)*y;e+=(g-e)*y;return a+(e-a)*z;}
static float fbm(V p,int o){float s=0,a=.5f;for(int i=0;i<o;i++){s+=a*noise(p);p=add(mul(p,2.03f),v(17.1f,9.2f,4.7f));a*=.5f;}return s;}
static float worley(V p,float*f2){int X=(int)floorf(p.x),Y=(int)floorf(p.y),Z=(int)floorf(p.z);float d1=9,d2=9;
  for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++)for(int k=-1;k<=1;k++){int a=X+i,b=Y+j,c=Z+k;V q=v(a+.5f+.45f*hf(a,b,c)-p.x,b+.5f+.45f*hf(a+57,b,c)-p.y,c+.5f+.45f*hf(a,b+91,c)-p.z);float d=dot(q,q);if(d<d1){d2=d1;d1=d;}else if(d<d2)d2=d;}
  *f2=sqrtf(d2);return sqrtf(d1);}

static float pdist(const Prim*P,V p){
  if(P->type==1) return rcone(p,v(P->p[0],P->p[1],P->p[2]),v(P->p[3],P->p[4],P->p[5]),P->p[6],P->p[7]);
  if(P->type==4) return bez(p,P->p,P->p[9],P->p[10],P->p[11]);
  V q=sub(p,v(P->c[0],P->c[1],P->c[2])); const float*R=P->R;
  V l=v(R[0]*q.x+R[1]*q.y+R[2]*q.z,R[3]*q.x+R[4]*q.y+R[5]*q.z,R[6]*q.x+R[7]*q.y+R[8]*q.z);
  if(P->type==0) return ell(l,P->p);
  if(P->type==2){V d=v(fabsf(l.x)-P->p[0]+P->p[3],fabsf(l.y)-P->p[1]+P->p[3],fabsf(l.z)-P->p[2]+P->p[3]);V m=v(fmaxf(d.x,0),fmaxf(d.y,0),fmaxf(d.z,0));return len(m)+fminf(fmaxf(d.x,fmaxf(d.y,d.z)),0)-P->p[3];}
  if(P->type==3){float a=sqrtf(l.x*l.x+l.z*l.z)-P->p[0];return sqrtf(a*a+l.y*l.y)-P->p[1];}
  if(P->type==5) return l.y; // half space: solid below local y=0
  return 1e9f;
}
static void mmix(float*m,const float*n,float t){for(int i=0;i<NM;i++)m[i]+=(n[i]-m[i])*t;}
// combine b into a
static inline float comb(float a,float b,int op,float k,float mk,float*ma,const float*mb){
  if(op==1){ b=-b; if(k<1e-6f){ if(b>a&&ma)memcpy(ma,mb,NM*4); return a>b?a:b;} float h=fmaxf(k-fabsf(a-b),0)/k; if(ma){float t=a>b?.5f*h*h:1-.5f*h*h; t=clampf((t-.5f)*mk+.5f,0,1); mmix(ma,mb,t);} return fmaxf(a,b)+h*h*k*.25f; }
  if(op==2){ if(k<1e-6f) return a>b?a:b; float h=fmaxf(k-fabsf(a-b),0)/k; return fmaxf(a,b)+h*h*k*.25f; }
  if(k<1e-6f){ if(b<a&&ma)memcpy(ma,mb,NM*4); return a<b?a:b; }
  float h=fmaxf(k-fabsf(a-b),0)/k; if(ma){float t=a<b?.5f*h*h:1-.5f*h*h; t=clampf((t-.5f)*mk+.5f,0,1); mmix(ma,mb,t);} return fminf(a,b)-h*h*k*.25f;
}
#define ST 6
static float ev(const Prim*P,int n,const float*M,V p,float*mat){
  float ds[ST]; float ms[ST][NM]; int sp=0; ds[0]=1e3f; if(mat)memset(ms[0],0,sizeof(ms[0]));
  for(int i=0;i<n;i++){ const Prim*q=P+i;
    if(q->type==100){ 
      if(q->br>0){ V e=sub(p,v(q->bc[0],q->bc[1],q->bc[2])); float lb=len(e)-q->br; int jump=q->pad;
        if(q->op==0&&lb>ds[sp]+q->k+.0f&&lb>0){ i=jump; continue; } if(q->op==1&&lb>0&&-lb<ds[sp]-q->k){i=jump;continue;}
        if(q->op==0&&lb>.12f&&!mat){ if(lb<ds[sp])ds[sp]=lb; i=jump; continue;} }
      sp++; ds[sp]=1e3f; if(mat)memset(ms[sp],0,sizeof(ms[0])); continue; }
    if(q->type==101){ sp--; ds[sp]=comb(ds[sp],ds[sp+1],q->op,q->k,q->mk,mat?ms[sp]:0,mat?ms[sp+1]:0); continue; }
    if(q->op==3){ if(!mat) continue; float d=pdist(q,p); float w=1-sst(-q->k,q->k,d+q->mk*q->k*fbm(mul(p,60),3)); if(w>0) { float hold[3]={ms[sp][6],ms[sp][7],ms[sp][8]}; mmix(ms[sp],M+q->mat*NM,w); const float*mm=M+q->mat*NM; if(mm[6]==0&&mm[7]==0&&mm[8]==0){ms[sp][6]=hold[0];ms[sp][7]=hold[1];ms[sp][8]=hold[2];} } continue; }
    if(q->br>0){ V e=sub(p,v(q->bc[0],q->bc[1],q->bc[2])); float lb=len(e)-q->br;
      if(q->op==0&&lb>ds[sp]+q->k) continue; if(q->op==1&&lb>0&&-lb<ds[sp]-q->k) continue;
      if(q->op==0&&lb>.12f&&!mat){ if(lb<ds[sp])ds[sp]=lb; continue;} }
    float d=pdist(q,p); ds[sp]=comb(ds[sp],d,q->op,q->k,q->mk,mat?ms[sp]:0,mat?M+q->mat*NM:0);
  }
  if(mat)memcpy(mat,ms[0],sizeof(ms[0]));
  return ds[0];
}
static V grad(const Prim*P,int n,V p,float e){
  float a=ev(P,n,0,v(p.x+e,p.y-e,p.z-e),0),b=ev(P,n,0,v(p.x-e,p.y-e,p.z+e),0),c=ev(P,n,0,v(p.x-e,p.y+e,p.z-e),0),d=ev(P,n,0,v(p.x+e,p.y+e,p.z+e),0);
  return nrm(v(a-b-c+d,-a-b+c+d,-a+b-c+d));
}
void grid(const Prim*P,int n,const float*o,float h,int nx,int ny,int nz,float*out){
  #pragma omp parallel for schedule(dynamic,2)
  for(int i=0;i<nx;i++)for(int j=0;j<ny;j++)for(int k=0;k<nz;k++) out[((size_t)i*ny+j)*nz+k]=ev(P,n,0,v(o[0]+i*h,o[1]+j*h,o[2]+k*h),0);
}
// ---- detail height (metres). fur by line convolution along the flow direction
static float lic(V p,V f,float w,float L,int N,V off){ float s=0,wt=0; for(int i=0;i<N;i++){float t=(i+.5f)/N-.5f; float g=1-4*t*t*.8f; s+=g*noise(add(mul(add(p,mul(f,t*L)),1/w),off));wt+=g;} return s/wt*sqrtf(N*.45f);}
typedef struct{float clump,strand,skin,crack;}Det; // m[13]>0: cracked callus / chalk bone depth, m[13]<0: smooth wax runs
static float clumph(V p,V f,float ls){ V w=v(noise(mul(p,14)),noise(add(mul(p,14),v(31,7,3))),noise(add(mul(p,14),v(5,77,13)))); V q=add(p,mul(w,.012f)); return lic(q,f,.019f*ls,.11f*ls,9,v(3,1,7)); }
static float detail(V p,const float*m,V f,float lod,Det*D){
  float h=0; D->clump=D->strand=D->skin=D->crack=0;
  if(m[5]>.02f){ float ls=m[12]>0?m[12]:1; 
    float c=clumph(p,f,ls); V w=v(noise(mul(p,55)),noise(add(mul(p,55),v(31,7,3))),noise(add(mul(p,55),v(5,77,13)))); V q=add(p,mul(w,.004f));
    float m2=lic(q,f,.0075f*ls,.055f*ls,9,v(11,5,2)); float s=lic(add(p,mul(w,.0015f)),f,.0026f*(.6f+.4f*ls),.03f*ls,11,v(1,8,4));
    c=1-fabsf(clampf(c,-1.3f,1.3f))*1.1f; m2=1-fabsf(clampf(m2,-1.4f,1.4f)); 
    D->clump=c; D->strand=.5f*m2+.5f*s; h+=m[5]*(ls*.0042f*c+ls*.0016f*m2+.00055f*s); }
  if(m[9]>.01f){ float f2,f1=worley(add(mul(p,170),mul(v(noise(mul(p,90)),noise(add(mul(p,90),v(9,9,9))),0),.8f)),&f2); float cr=sst(0,.32f,f2-f1); float b=fbm(mul(p,38),4); 
    float g2,g1=worley(add(mul(p,55),v(3*b,2*b,4*b)),&g2); float cr2=sst(0,.22f,g2-g1);
    D->skin=.5f*cr+.3f*cr2+.2f; h+=m[9]*(.00028f*cr+.00030f*cr2*(.5f+b)+.0018f*b); }
  if(m[13]>.01f){ V w=v(fbm(mul(p,9),3),fbm(add(mul(p,9),v(4,8,2)),3),fbm(add(mul(p,9),v(9,1,6)),3)); float f2,f1=worley(add(mul(p,17),mul(w,2.4f)),&f2); float a=(1-sst(.0f,.09f+.07f*noise(mul(p,30)),f2-f1))*sst(-.42f,.18f,fbm(add(mul(p,8),v(2,5,1)),3)+.25f*w.y);
    float g2,g1=worley(add(mul(p,52),mul(w,2.6f)),&g2); float b=(1-sst(.0f,.09f,g2-g1))*sst(-.15f,.35f,w.x+.3f*a); float pit=sst(.12f,.45f,fbm(mul(p,95),3)); D->crack=clampf(a+.7f*b,0,1); h-=m[13]*(.0034f*a+.0013f*b+.0011f*pit); h+=m[13]*.0022f*fbm(mul(p,26),3); }
  else if(m[13]<-.01f){ // wax: soft vertical runs and pocks
    float r=lic(add(p,v(.006f*noise(mul(p,12)),0,.006f*noise(add(mul(p,12),v(7,3,1))))),f,.013f,.11f,9,v(2,9,4)); float r2=lic(p,f,.005f,.05f,9,v(12,4,1)); D->skin=.5f+.5f*clampf(r,-1,1); h+=-m[13]*(.0030f*r+.0007f*r2+.0010f*fbm(mul(p,40),3)); }
  return h;
}
static V tang(V f,V n){ V t=sub(f,mul(n,dot(f,n))); float l=len(t); if(l<.05f){t=cross(n,fabsf(n.y)<.9f?v(0,1,0):v(1,0,0));l=len(t);} return mul(t,1/l);}
// project points on the surface; optionally displace by clump fur; outputs normals
void project(const Prim*P,int n,const float*M,float*pts,float*nor,int N,float disp){
  #pragma omp parallel for schedule(dynamic,256)
  for(int i=0;i<N;i++){ V p=v(pts[3*i],pts[3*i+1],pts[3*i+2]); V g=v(0,1,0); for(int it=0;it<4;it++){float d=ev(P,n,0,p,0);g=grad(P,n,p,.001f);p=sub(p,mul(g,clampf(d,-.01f,.01f)*.95f));}
    if(disp>0){float m[NM];ev(P,n,M,p,m); if(m[5]>.05f){V f=tang(v(m[6],m[7],m[8]),g);float ls=m[12]>0?m[12]:1;float c=1-fabsf(clampf(clumph(p,f,ls),-1.3f,1.3f))*1.1f;p=add(p,mul(g,disp*m[5]*ls*.0042f*c));}}
    pts[3*i]=p.x;pts[3*i+1]=p.y;pts[3*i+2]=p.z; if(nor){nor[3*i]=g.x;nor[3*i+1]=g.y;nor[3*i+2]=g.z;} }
}
static float ao(const Prim*P,int n,V p,V g,int seed){ // multi-scale cone occlusion against the field
  static const float D[13][3]={{0,0,1},{.55f,0,.835f},{.275f,.476f,.835f},{-.275f,.476f,.835f},{-.55f,0,.835f},{-.275f,-.476f,.835f},{.275f,-.476f,.835f},{.77f,.445f,.46f},{0,.89f,.46f},{-.77f,.445f,.46f},{-.77f,-.445f,.46f},{0,-.89f,.46f},{.77f,-.445f,.46f}};
  V t=tang(v(.3f,.9f,.2f),g),b=cross(g,t); float s=0,w=0;
  for(int i=0;i<13;i++){V d=add(add(mul(t,D[i][0]),mul(b,D[i][1])),mul(g,D[i][2])); float vis=1; for(float r=.008f;r<.17f;r*=2.1f){float e=ev(P,n,0,add(p,mul(d,r)),0); vis=fminf(vis,clampf(.15f+1.5f*e/r,0,1));} float c=D[i][2]; s+=vis*c; w+=c;}
  return s/w;
}
void aobake(const Prim*P,int n,const float*pts,const float*nor,int N,float*out){
  #pragma omp parallel for schedule(dynamic,128)
  for(int i=0;i<N;i++) out[i]=ao(P,n,v(pts[3*i],pts[3*i+1],pts[3*i+2]),v(nor[3*i],nor[3*i+1],nor[3*i+2]),i);
}
// charcoal that is still burning underneath: glow lives only in the cracks
static float ember(const float*m,const Det*D,V p,float*rgb){ if(m[13]<.01f||m[10]<.01f) return m[10]; float e=D->crack*D->crack*sst(-.12f,.30f,fbm(add(mul(p,17),v(6,2,5)),3)); rgb[0]+=(1.f-rgb[0])*e; rgb[1]+=(.22f-rgb[1])*e; rgb[2]+=(.015f-rgb[2])*e; return m[10]*e; }
static void shade(const float*m,const Det*D,V p,V g,float*rgb){
  // artist colour pass: hide gets luminance only (tinted at runtime), skin gets mottling
  float l=1; float big=fbm(mul(p,9),4), mid=fbm(add(mul(p,45),v(5,2,9)),3);
  float fur=clampf(m[5],0,1);
  l*=1+fur*(.30f*(D->clump-.35f)+.26f*D->strand)+(1-fur)*.16f*(D->skin-.6f);
  l*=1+.28f*big+.12f*mid;
  if(m[13]>.01f){ l*=1-.62f*D->crack; l*=1-.35f*sst(.05f,.45f,fbm(add(mul(p,16),v(1,7,3)),4)); l*=1.12f-.55f*sst(-.10f,.38f,fbm(add(mul(p,5.5f),v(8,3,5)),4)); }
  l=clampf(l,.22f,1.9f);
  float skin=(1-m[3]); float red=skin*clampf(.5f+1.2f*big,0,1);
  if(m[9]>1.2f&&m[5]<.1f){ float g2,g1=worley(add(mul(p,11),mul(v(big,mid,-big),1.3f)),&g2); float ve=1-sst(0,.055f,g2-g1); float blot=sst(-.05f,.45f,fbm(add(mul(p,5.5f),v(3,8,1)),4)); l*=(1-.45f*blot)*(1-.38f*ve); red+=.8f*ve; }
  if(m[10]>.4f&&m[13]<.01f) l=1; float yl=0; if(m[13]<-.01f){ float st=lic(add(p,v(.02f*noise(mul(p,8)),0,0)),v(0,-1,0),.030f,.22f,9,v(6,6,1)); yl=clampf(.45f*sst(-.2f,1.1f,st)+.55f*sst(-.10f,.42f,fbm(add(mul(p,7),v(2,9,4)),4)),0,1); l*=(1.06f-.30f*yl)*(.80f+.34f*D->skin); }
  rgb[0]=m[0]*l*(1+.10f*red); rgb[1]=m[1]*l*(1-.05f*red); rgb[2]=m[2]*l*(1+.02f*red); rgb[1]*=1-.16f*yl; rgb[2]*=1-.52f*yl;
}
// full texel bake: in pos,(smooth) normal ; out rgb, normal, mask(hide,rough,flesh,glow)
void bake(const Prim*P,int n,const float*M,const float*pts,const float*nrmi,int N,float*rgb,float*on,float*msk,float*ppos,float dscale){
  #pragma omp parallel for schedule(dynamic,512)
  for(int i=0;i<N;i++){ V p=v(pts[3*i],pts[3*i+1],pts[3*i+2]); V g=v(nrmi[3*i],nrmi[3*i+1],nrmi[3*i+2]); V p0=p;
    for(int it=0;it<4;it++){float d=ev(P,n,0,p,0);V gg=grad(P,n,p,.0008f); if(dot(gg,g)<-.2f&&it==0){break;} p=sub(p,mul(gg,clampf(d,-.008f,.008f)*.95f));}
    if(len(sub(p,p0))>.03f)p=p0; g=grad(P,n,p,.0007f);
    float m[NM];ev(P,n,M,p,m); V f=tang(v(m[6],m[7],m[8]),g); V b=cross(g,f); Det D,D2; float e=.0005f;
    float h0=detail(p,m,f,0,&D),h1=detail(add(p,mul(f,e)),m,f,0,&D2),h2=detail(add(p,mul(b,e)),m,f,0,&D2);
    V nn=nrm(sub(g,add(mul(f,dscale*clampf((h1-h0)/e,-1.6f,1.6f)),mul(b,dscale*clampf((h2-h0)/e,-1.6f,1.6f)))));
    if(M[3]>.9f&&m[3]>.01f&&m[3]<.99f){ // crisp hairline: strands decide who owns the texel, never a blurry fade
      float a=m[3],b2=clampf((a-.5f)*2.2f+.5f+.95f*D.strand+.35f*(D.clump-.4f),0,1); for(int c=0;c<3;c++){float sk=a<.93f?clampf((m[c]-M[c]*a)/(1-a),.03f,.4f):m[c]*.4f; m[c]=sk+(M[c]-sk)*b2;} m[3]=b2; }
    shade(m,&D,p,g,rgb+3*i); float gl=ember(m,&D,p,rgb+3*i); on[3*i]=nn.x;on[3*i+1]=nn.y;on[3*i+2]=nn.z;
    msk[4*i]=clampf(m[3],0,1);msk[4*i+1]=clampf(m[4]-.12f*D.skin*(1-m[3]),0,1);msk[4*i+2]=clampf(m[11],0,1);msk[4*i+3]=clampf(gl,0,1);
    ppos[3*i]=p.x;ppos[3*i+1]=p.y;ppos[3*i+2]=p.z; }
}
// sculpt preview: raymarch with key/fill/rim
void render(const Prim*P,int n,const float*M,const float*eye,const float*tgt,float fov,int W,int H,const float*tint,uint8_t*out,int clay,float maxd){
  V E=v(eye[0],eye[1],eye[2]),T=v(tgt[0],tgt[1],tgt[2]);V fw=nrm(sub(T,E)),r=nrm(cross(fw,v(0.0001f,1,0))),u=cross(r,fw);float tf=tanf(fov*.5f);
  V L=nrm(add(add(mul(r,-.55f),mul(u,.75f)),mul(fw,-.55f))),R2=nrm(add(add(mul(r,.8f),mul(u,.25f)),mul(fw,.65f)));
  #pragma omp parallel for schedule(dynamic,4)
  for(int y=0;y<H;y++)for(int x=0;x<W;x++){ V d=nrm(add(fw,add(mul(r,(2*(x+.5f)/W-1)*tf*W/H),mul(u,(1-2*(y+.5f)/H)*tf)))); float t=.02f;int hit=0;V p=E;
    for(int s=0;s<160&&t<maxd;s++){p=add(E,mul(d,t));float q=ev(P,n,0,p,0);if(q<.0004f){hit=1;break;}t+=q*.85f;}
    float bg=.16f+.10f*(1-(float)y/H); float c[3]={bg,bg*1.02f,bg*1.06f};
    if(hit){ V g=grad(P,n,p,.0008f); float m[NM];ev(P,n,M,p,m); V f=tang(v(m[6],m[7],m[8]),g),b=cross(g,f);Det D,D2;float e=.0007f;
      float h0=detail(p,m,f,0,&D),h1=detail(add(p,mul(f,e)),m,f,0,&D2),h2=detail(add(p,mul(b,e)),m,f,0,&D2);
      V nn=clay==1?g:nrm(sub(g,add(mul(f,clampf((h1-h0)/e,-1.6f,1.6f)),mul(b,clampf((h2-h0)/e,-1.6f,1.6f)))));
      float a=ao(P,n,p,g,0); float al[3]; shade(m,&D,p,g,al); float gl=ember(m,&D,p,al); for(int k=0;k<3;k++)al[k]*=1+(tint[k]-1)*m[3]; if(clay)al[0]=al[1]=al[2]=.55f;
      float sh=1; for(float s=.01f;s<.6f;){float q=ev(P,n,0,add(add(p,mul(g,.003f)),mul(L,s)),0);sh=fminf(sh,clampf(.5f+9*q/s,0,1));if(sh<.01f)break;s+=clampf(q,.008f,.06f);}
      float nl=fmaxf(dot(nn,L),0)*sh, rl=powf(clampf(1+dot(nn,d),0,1),3)*fmaxf(0,.35f+.65f*dot(nn,R2)); V hv=nrm(sub(L,d)); float ro=m[4]; float sp=powf(fmaxf(dot(nn,hv),0),4+90*(1-ro)*(1-ro))*(.05f+.7f*(1-ro)*(1-ro))*sh;
      float am=a*(.30f+.16f*nn.y); float lc[3]={1.9f,1.75f,1.5f},ac[3]={.85f,.95f,1.15f};
      for(int k=0;k<3;k++)c[k]=al[k]*(nl*lc[k]+am*ac[k]*1.3f+rl*.8f*a)+sp*1.4f+al[k]*gl*3; }
    for(int k=0;k<3;k++){float q=c[k];q=q*(2.51f*q+.03f)/(q*(2.43f*q+.59f)+.14f);if(!hit)q=c[k]*.8f;out[3*(y*W+x)+k]=(uint8_t)(255*clampf(powf(clampf(q,0,1),1/2.2f),0,1));} }
}
void evalpts(const Prim*P,int n,const float*M,const float*pts,int N,float*d,float*mat){
  #pragma omp parallel for
  for(int i=0;i<N;i++) d[i]=ev(P,n,mat?M:0,v(pts[3*i],pts[3*i+1],pts[3*i+2]),mat?mat+NM*i:0);
}
// triangle raster into uv atlas: tri index+bary per texel
void uvraster(const float*uv,const int*tri,int nt,int W,int H,int*tid,float*bc){
  for(int t=0;t<nt;t++){const float*a=uv+2*tri[3*t],*b=uv+2*tri[3*t+1],*c=uv+2*tri[3*t+2];float ax=a[0]*W,ay=a[1]*H,bx=b[0]*W,by=b[1]*H,cx=c[0]*W,cy=c[1]*H;
    float A=(bx-ax)*(cy-ay)-(cx-ax)*(by-ay);if(fabsf(A)<1e-9f)continue;int x0=(int)floorf(fminf(ax,fminf(bx,cx))-1),x1=(int)ceilf(fmaxf(ax,fmaxf(bx,cx))+1),y0=(int)floorf(fminf(ay,fminf(by,cy))-1),y1=(int)ceilf(fmaxf(ay,fmaxf(by,cy))+1);
    float mxe=sqrtf(fmaxf(fmaxf((bx-ax)*(bx-ax)+(by-ay)*(by-ay),(cx-bx)*(cx-bx)+(cy-by)*(cy-by)),(ax-cx)*(ax-cx)+(ay-cy)*(ay-cy)));float eps=-fminf(.71f*mxe/fabsf(A),.6f);
    for(int y=y0<0?0:y0;y<=y1&&y<H;y++)for(int x=x0<0?0:x0;x<=x1&&x<W;x++){float px=x+.5f,py=y+.5f;float w1=((px-ax)*(cy-ay)-(cx-ax)*(py-ay))/A,w2=((bx-ax)*(py-ay)-(px-ax)*(by-ay))/A,w0=1-w1-w2;
      float mn=fminf(w0,fminf(w1,w2));if(mn<eps)continue;int q=y*W+x;float sc=mn>=0?1:mn; if(tid[q]>=0&&bc[3*q+2]>=sc)continue; tid[q]=t;w0=clampf(w0,0,1);w1=clampf(w1,0,1);w2=clampf(w2,0,1);float s=w0+w1+w2;bc[3*q]=w1/s;bc[3*q+1]=w2/s;bc[3*q+2]=sc;}}
}
void dilate(float*img,int C,uint8_t*mask,int W,int H,int it){
  uint8_t*m2=malloc(W*H);for(int k=0;k<it;k++){memcpy(m2,mask,W*H);int ch=0;for(int y=0;y<H;y++)for(int x=0;x<W;x++){int q=y*W+x;if(mask[q])continue;float s[8]={0};int c=0;for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){int X=x+i,Y=y+j;if(X<0||Y<0||X>=W||Y>=H)continue;int r=Y*W+X;if(!mask[r])continue;c++;for(int e=0;e<C;e++)s[e]+=img[C*r+e];}if(c){for(int e=0;e<C;e++)img[C*q+e]=s[e]/c;m2[q]=1;ch=1;}}memcpy(mask,m2,W*H);if(!ch)break;}free(m2);
}
void gridsparse(const Prim*P,int n,const float*o,float h,int nx,int ny,int nz,float*out){
  const int B=8; float R=h*B*.5f*1.7321f*1.5f+.004f;
  #pragma omp parallel for schedule(dynamic,1)
  for(int bi=0;bi<nx;bi+=B)for(int bj=0;bj<ny;bj+=B)for(int bk=0;bk<nz;bk+=B){
    float d=ev(P,n,0,v(o[0]+(bi+.5f*B)*h,o[1]+(bj+.5f*B)*h,o[2]+(bk+.5f*B)*h),0); int fill=fabsf(d)>R;
    for(int i=bi;i<bi+B&&i<nx;i++)for(int j=bj;j<bj+B&&j<ny;j++)for(int k=bk;k<bk+B&&k<nz;k++) out[((size_t)i*ny+j)*nz+k]=fill?d:ev(P,n,0,v(o[0]+i*h,o[1]+j*h,o[2]+k*h),0); }
}
