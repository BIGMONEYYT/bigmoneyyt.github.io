# Tileable 512px detail layers. RG = tangent normal xy, B = albedo luminance (palette-mapped in shader).
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd
N=512; rng=np.random.default_rng(7)
yy,xx=np.mgrid[0:N,0:N]/N
def perlin(fx,fy,seed):
    r=np.random.default_rng(seed); a=r.random((fy,fx))*2*np.pi; gx,gy=np.cos(a),np.sin(a)
    X=xx*fx;Y=yy*fy;x0=X.astype(int);y0=Y.astype(int);u=X-x0;v=Y-y0
    f=lambda t:t*t*t*(t*(t*6-15)+10)
    def g(i,j,du,dv): return gx[(y0+j)%fy,(x0+i)%fx]*du+gy[(y0+j)%fy,(x0+i)%fx]*dv
    a0=g(0,0,u,v);b0=g(1,0,u-1,v);c0=g(0,1,u,v-1);d0=g(1,1,u-1,v-1)
    U=f(u);V=f(v);return ((a0*(1-U)+b0*U)*(1-V)+(c0*(1-U)+d0*U)*V)*1.5
def fbm(fx,fy,o,seed,g=.5):
    s=0;a=1;t=0
    for i in range(o):
        if fx*2**i>N//2 or fy*2**i>N//2: break
        s=s+a*perlin(fx*2**i,fy*2**i,seed+i*13);t+=a;a*=g
    return s/t*1.6
def warp(im,dx,dy,o=1): return nd.map_coordinates(im,[(yy+dy)*N,(xx+dx)*N],order=o,mode='grid-wrap')
def vor(nx,ny,seed,j=.9):
    r=np.random.default_rng(seed); px=(np.arange(nx)[None,:]+.5+j*(r.random((ny,nx))-.5))/nx; py=(np.arange(ny)[:,None]+.5+j*(r.random((ny,nx))-.5))/ny
    P=np.stack([px.ravel(),py.ravel()],1);P3=np.concatenate([P+[a,b] for a in(-1,0,1) for b in(-1,0,1)]);sc=np.array([nx,ny])
    from scipy.spatial import cKDTree
    d,i=cKDTree(P3*sc).query(np.stack([xx.ravel(),yy.ravel()],1)*sc,k=2)
    return d[:,0].reshape(N,N),d[:,1].reshape(N,N),(i[:,0]%(nx*ny)).reshape(N,N)
blur=lambda a,s:nd.gaussian_filter(a,s,mode='wrap')
nrm=lambda a:(a-a.min())/(a.max()-a.min())
ss=lambda a,b,x:(lambda t:t*t*(3-2*t))(np.clip((x-a)/(b-a),0,1))
def cracks(nx,ny,seed,w=.03,wa=.03,mask=0):
    d1,d2,_=vor(nx,ny,seed); e=d2-d1
    e=warp(e,fbm(5,5,5,seed+3)*wa,fbm(5,5,5,seed+9)*wa); m=ss(mask-.1,mask+.25,fbm(3,3,3,seed+21))
    return (1-ss(0,w,e))*m
def save(name,h,lum,depth):
    # depth = metres of relief for h 0..1 ; tile = 1.28 m
    px=1.28/N; dx=(np.roll(h,-1,1)-np.roll(h,1,1))/2*depth/px; dy=(np.roll(h,-1,0)-np.roll(h,1,0))/2*depth/px
    # image row increases downwards; v flips -> +dy
    l=np.sqrt(1+dx*dx+dy*dy); nx=-dx/l; ny=dy/l
    cav=np.clip((h-blur(h,5))*3,-.35,.25)
    L=np.clip(lum+cav*.55,0,1)
    a=np.stack([nx*.5+.5,ny*.5+.5,L],2)
    out.append((np.clip(a,0,1)*255).astype(np.uint8)); names.append(name)
out=[];names=[]
# 0 bark: long vertical plates split by deep fissures
w1=fbm(4,2,5,1)*.05; w2=fbm(6,3,4,5)*.05
d1,d2,idc=vor(17,4,11,.95); e=warp(d2-d1,w1,w2); rid=ss(0,.42,e)
fib=warp(fbm(42,4,4,31,.6),fbm(4,3,4,33)*.05,0); fl=warp(np.random.default_rng(3).random(68)[idc],w1,w2,0)
hx=1-ss(0,.10,warp((lambda a,b:b-a)(*vor(8,14,17)[:2]),w2,w1))
h=nrm(rid*(.75+.25*fl)+fib*.16+fbm(16,10,4,40)*.12-hx*rid*.18)
save('bark',h,.42+.22*rid*(.7+.4*fl)+fib*.18+fbm(3,3,4,44)*.14-hx*.1,.035)
# 1 dirt + leaf litter
h=nrm(fbm(5,5,7,50,.6))*.45; L=.34+fbm(4,4,6,60,.62)*.28
im=Image.new('F',(N*3,N*3),0); 
def stamp(fn): 
    im=Image.new('L',(N*3,N*3),0);d=ImageDraw.Draw(im);fn(d);a=np.asarray(im,float)/255; return a.reshape(3,N,3,N).max((0,2))
r=np.random.default_rng(9)
for k in range(330):
    cx,cy=r.random(2)*N+N; a=r.random()*6.28; ln=r.uniform(9,21);wd=ln*r.uniform(.28,.45)
    t=np.linspace(0,np.pi,9); xs=np.concatenate([-np.cos(t),np.cos(t)])*ln; ys=np.concatenate([np.sin(t),-np.sin(t)])*wd*(1-.2*np.abs(np.concatenate([np.cos(t),np.cos(t)])))+np.sin(xs/ln*2)*2
    pts=[(cx+x*np.cos(a)-y*np.sin(a),cy+x*np.sin(a)+y*np.cos(a)) for x,y in zip(xs,ys)]
    m=stamp(lambda d:d.polygon(pts,fill=255)); v=stamp(lambda d:d.line([(cx-np.cos(a)*ln,cy-np.sin(a)*ln),(cx+np.cos(a)*ln,cy+np.sin(a)*ln)],fill=255,width=1))
    m=blur(m,.7); base=blur(h,4); tilt=.10*((xx-((cx/N)%1)+.5)%1-.5)*N/ln*r.uniform(-1,1)
    h=h*(1-m)+m*(base+.16+tilt-.06*v); c=r.uniform(.22,.72); L=L*(1-m)+m*(c+.12*v)
for k in range(26):
    cx,cy=r.random(2)*N+N;a=r.random()*6.28;ln=r.uniform(20,60);b=a+r.uniform(-.7,.7)
    p=[(cx,cy),(cx+np.cos(a)*ln*.5,cy+np.sin(a)*ln*.5),(cx+np.cos(a)*ln*.5+np.cos(b)*ln*.5,cy+np.sin(a)*ln*.5+np.sin(b)*ln*.5)]
    m=blur(stamp(lambda d:d.line(p,fill=255,width=int(r.integers(3,6)))),1.1); h=np.maximum(h,m*.75); L=L*(1-m)+m*r.uniform(.15,.5)
save('dirt',nrm(h),L*.85,.03)
# 2 rock / stained board concrete
c=cracks(4,4,70,.05,.05,-.1); c2=cracks(9,9,75,.05,.04,.0)
st=nrm(warp(fbm(3,3,7,80,.58),fbm(3,3,4,81)*.1,0)); pit=1-ss(.05,.22,vor(26,26,83)[0]);pit*=ss(.1,.5,fbm(5,5,3,86))
strat=np.abs(warp(fbm(2,9,5,87),fbm(3,3,3,88)*.08,fbm(3,3,3,89)*.05))
h=nrm(st*.8+strat*.35-c*.32-c2*.12-pit*.15+fbm(30,30,3,91)*.06)
save('rock',h,.30+st*.42-c*.25-c2*.12-pit*.15+fbm(2,2,4,90)*.12,.045)
# 3 bone
sv=warp(fbm(30,4,5,100,.6),fbm(3,3,3,101)*.06,0); por=1-ss(.1,.32,vor(34,20,103)[0]);por*=ss(.0,.5,fbm(4,4,3,106)); c=cracks(5,3,108,.035,.06,-.1)
h=nrm(sv*.25+fbm(4,4,5,110)*.4-por*.25-c*.4)
save('bone',h,.72+sv*.12+fbm(3,3,5,111)*.18-por*.35-c*.5,.014)
# 4 ceramic tiles 8x8
K=8; fx=(xx*K)%1; fy=(yy*K)%1; ix=(xx*K).astype(int);iy=(yy*K).astype(int); r=np.random.default_rng(21)
edge=np.minimum(np.minimum(fx,1-fx),np.minimum(fy,1-fy)); tile=ss(.025,.085,edge)
tone=r.random((K,K))[iy,ix]; tx=(r.random((K,K))-.5)[iy,ix]; ty=(r.random((K,K))-.5)[iy,ix]
miss=np.zeros((K,K)); 
for a,b in[(1,2),(1,3),(5,6)]: miss[a,b]=1
ms=miss[iy,ix]; chip=ss(.42,.58,fbm(9,9,5,130)+ (1-ss(.0,.25,edge))*.35); chip=np.maximum(chip*(tone>.6),0)
cr=cracks(5,5,131,.03,.03,.12)*tile
body=tile*(1-ms)*(1-chip); grime=np.clip(fbm(3,3,6,133,.6)*.5+.15,0,1)
h=body*(.8+(fx-.5)*tx*.16+(fy-.5)*ty*.16)+(1-body)*(.22+fbm(24,24,3,134)*.14)-cr*.15
L=body*(.80+tone*.14-grime*.35-(1-ss(.05,.22,edge))*.16)+(1-body)*(.24+fbm(18,18,3,135)*.12)-cr*.4
save('tile',nrm(h),L,.012)
# 5 peeling paint over plaster
p=fbm(2,2,7,140,.55); m=np.ones_like(p); m2=ss(.60,.64,fbm(5,5,6,144))*ss(.1,.4,fbm(2,2,3,145)); paint=np.clip(m*(1-m2),0,1); rim=np.clip(paint-blur(paint,4),0,1)
c=cracks(6,6,146,.03,.05,-.05); fl=fbm(26,26,4,148)
h=nrm(paint*.5+rim*.35+fl*.12*(1-paint)+fbm(8,8,3,149)*.06-c*.25)
drip=ss(.2,.9,fbm(20,2,4,151)+.25)
save('plaster',h,  .44+paint*.15+rim*.05+fl*.09*(1-paint)-c*.28-drip*.16+fbm(2,2,4,150)*.1,.010)
# 6 rusted metal
q=fbm(4,4,7,160,.62); ru=ss(.16,.52,q); pit=fbm(40,40,3,163); sc=np.clip(fbm(3,90,3,166)-.35,0,1); bl=1-ss(.1,.5,vor(14,14,168)[0]);bl*=ru
h=nrm(.5-ru*.12+pit*.14*ru+bl*.18-sc*.1)
save('rust',h,  .68-ru*.30+pit*.18*ru+sc*.35*(1-ru)+fbm(6,6,4,170)*.1+bl*.08,.010)
# 7 weathered planks (vertical grain, 5 boards)
K=1; X=xx*K; ib=X.astype(int); fx=X-ib; r=np.random.default_rng(5); off=r.random(K)[ib]; t=r.random(K)[ib]
g=nd.map_coordinates(fbm(6,2,3,180),[((yy+off)%1)*N,xx*N],order=1,mode='grid-wrap'); g2=fbm(5,1,3,181); rings=np.sin((xx*26+g*2.6+g2*3)*6.28)*.5+.5
gr=fbm(80,3,3,184,.6); ed=np.ones_like(xx); nail=np.zeros((N,N))
for i in range(K):
    for yv in(): nail=np.maximum(nail,1-ss(.004,.008,np.hypot((xx-(i+.5+.0)/K),(yy-(yv+off[0,int((i+.5)/K*N)]*.1)))))
h=nrm(ed*(.7+t*.15)+rings*.10+gr*.16-nail*.2)
save('wood',h,ed*(.36+t*.22+rings*.14+gr*.2)+.1-nail*.3+fbm(3,3,4,186)*.1,.012)
# 8 stained cloth
u=np.sin(xx*N*np.pi/3)*np.sin(yy*N*np.pi/3); wr=fbm(5,7,4,190); st=ss(.05,.12,fbm(2,2,6,193)); ring=np.clip(1-np.abs(fbm(2,2,6,193)-.1)*14,0,1)
h=nrm(wr*.8+u*.05+.5); save('cloth',h,.66+u*.05+wr*.16-st*.14-ring*.2+fbm(12,12,4,195)*.08,.02)
# 9 meat
f=warp(fbm(5,34,5,200,.6),0,fbm(3,3,4,201)*.09); fat=ss(.22,.34,warp(fbm(3,10,5,204),0,fbm(3,3,3,205)*.08)); v=cracks(4,3,207,.05,.09,-.2)
h=nrm(f*.5+fat*.25+v*.35+fbm(5,5,3,208)*.3); save('meat',h,.34+f*.22+fat*.45-v*.1,.022)
a=np.concatenate(out,0); A='/home/claude/bigmoneyyt.github.io/gutswing/assets/'
Image.fromarray(a).save(A+'world-detail.webp',quality=86,method=6)
Image.fromarray(a[:,:,2].reshape(2,5*N,N).transpose(1,0,2).reshape(5*N,2*N) if 0 else np.concatenate([np.concatenate([o[:,:,2] for o in out[:5]],1),np.concatenate([o[:,:,2] for o in out[5:]],1)],0)).resize((1600,640)).save('/tmp/tex.png')
# lit preview
def lit(o): 
    n=(o[:,:,:2]/255.-.5)*2; z=np.sqrt(np.clip(1-(n**2).sum(2),0,1)); d=np.clip(n[:,:,0]*.5+n[:,:,1]*.5+z*.7,0,1); return (np.clip(d*(o[:,:,2]/255.*.9+.1)*1.2,0,1)*255).astype(np.uint8)
Image.fromarray(np.concatenate([np.concatenate([lit(o) for o in out[:5]],1),np.concatenate([lit(o) for o in out[5:]],1)],0)).resize((1900,760)).save('/tmp/texlit.png')
import os;print(names,os.path.getsize(A+'world-detail.webp'))
