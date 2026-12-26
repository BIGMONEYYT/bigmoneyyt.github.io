from pipe import *
from monster_model import *
OUT='/home/claude/bigmoneyyt.github.io/gutswing/assets'
B=['hips','spine','chest','neck','neck2','head','jaw']
SB=['clav','upper','upper2','fore','fore2','hand','a1','a2','a3','b1','b2','b3','c1','c2','c3','t1','t2','t3','thigh','shin','foot','door','door2']
for s in 'RL': B+=[a+s for a in SB]
HINGE=V(.128,1.72,.09); HINGE2=V(.165,1.72,-.085)
S,E,W=J['shoulder'],J['elbow'],J['wrist'];U=nrm(E-S);A=nrm(W-E)
def jpos(b):
    if b in J: return J[b]
    s=1 if b[-1]=='R' else -1; n=b[:-1]
    p={'clav':J['clav'],'upper':S,'upper2':S,'fore':E,'fore2':E,'hand':W,'thigh':J['thigh'],'shin':J['knee'],'foot':J['ankle'],'door':HINGE,'door2':HINGE2}.get(n)
    if p is None: p=FG[n[0]][int(n[1])-1]
    return p*[s,1,1]
def segd(p,a,b):
    ab=b-a;t=np.clip(((p-a)@ab)/(ab@ab),0,1);return np.linalg.norm(p-a-t[:,None]*ab,axis=1)
def labels(v,part):
    side=v[:,0]>=0; p=np.abs(v)*[1,0,0]+v*[0,1,1]; n=len(v); lam=np.full(n,.55); off=np.where(side,0,len(SB))+7; a=lambda k:SB.index(k)+off
    if part=='jaw': return np.full(n,B.index('jaw')),lam*0
    if part=='door':
        lab=np.where(p[:,2]<-.03,a('door2'),a('door')); return lab,np.full(n,.4)
    y=p[:,1]; lab=np.select([y<1.29,y<1.56,y<2.05],[0,1,2],3)
    nk=(y>2.05)|((y>1.98)&(p[:,2]<-.09)); N,N2,H=J['neck'],J['neck2'],J['head']; d1=nrm(H-N2)
    h=(p-N2)@nrm(N2-N); lab=np.where((y>2.05)&(h>0),4,lab); lab=np.where((y>2.12)&(((p-(H+V(0,0,.075)))@d1)>0),5,lab)
    # hanging mane follows the bone it is rooted at (approx by height + sideways)
    tu=(p-S)@U; dA=np.minimum(segd(p,S,E),segd(p,E,W)); cl=(p[:,0]>.10)&(y>1.86)&(y<2.08)&(tu>-.12); lab=np.where(cl,a('clav'),lab)
    arm=(tu>.0)&(p[:,0]>.225)&(dA<.30)&(p[:,0]-.25*(1.98-y)>.16)|((p[:,0]>.45)&(y>.25)); lab=np.where(arm,np.where(tu>.36,a('upper2'),a('upper')),lab)
    fo=arm&(((p-E)@nrm(A+U))>0); lab=np.where(fo,np.where((p-E)@A>.42,a('fore2'),a('fore')),lab); ha=fo&(((p-W)@nrm(A+F_))>0); lab=np.where(ha,a('hand'),lab); lam=np.where(ha,.25,lam)
    ds=[]
    for k in 'abct':
        P0=FG[k]; ds.append(np.min([segd(p,P0[j],P0[j+1]) for j in range(3)],0))
    ds=np.array(ds); wh=ds.argmin(0)
    for i,k in enumerate('abct'):
        P0=FG[k]; on=ha&(wh==i)&(ds[i]<.04)&(((p-P0[0])@nrm(P0[1]-P0[0]))>0); q1=((p-P0[1])@nrm(nrm(P0[1]-P0[0])+nrm(P0[2]-P0[1])))>0; q2=q1&(((p-P0[2])@nrm(nrm(P0[2]-P0[1])+nrm(P0[3]-P0[2])))>0)
        lab=np.where(on,np.where(q2,a(k+'3'),np.where(q1,a(k+'2'),a(k+'1'))),lab); lam=np.where(on,.15,lam)
    T,K,An=J['thigh'],J['knee'],J['ankle']; lg=(y<1.10)&~arm; lab=np.where(lg&((p-T)@nrm(K-T)>.03),a('thigh'),lab); sh=lg&(((p-K)@nrm(nrm(An-K)+nrm(K-T)))>0)&(y<.86); lab=np.where(sh,a('shin'),lab); ft=lg&(y<.215); lab=np.where(ft,a('foot'),lab)
    return lab,lam
def dens(v):
    p=np.abs(v)*[1,0,0]+v*[0,1,1]; w=np.ones(len(p)); w[(p[:,1]>2.22)&(p[:,2]<-.2)]=5; w[segd(p,W,FG['b'][3])<.2]=2.5; w[(p[:,1]>1.45)&(p[:,1]<2.0)&(p[:,2]<.0)&(p[:,0]<.2)]=1.3; w[p[:,1]<.16]=1.3; return w
def main(W_=1536):
    parts=[];own=[]; mb,mj,md=body(),jawm(),doorm()
    v,f=polygonise(mb,(0,-.05,-.7),(1.30,2.62,.50),.0038,7000,dens,half=True); c=v[f].mean(1); hd=(c[:,1]>2.2)&(c[:,2]<-.22); hn=c[:,0]>.93
    for sel,d in((~hd&~hn,1.),(hd,2.0),(hn,1.3)):
        u,i=np.unique(f[sel],return_inverse=True); parts.append((v[u],i.reshape(-1,3).astype('i4'),d)); own.append('body')
    v,f=polygonise(mj,(0,2.15,-.62),(.12,2.42,-.25),.0022,900,half=True); parts.append((v,f,1.7)); own.append('jaw')
    v,f=polygonise(md,(-.12,1.36,-.30),(.30,2.06,.18),.0026,4200); parts.append((v,f,1.25)); own.append('door')
    un=unwrap(parts,W_); jobs=[]
    for mdl,o in((mb,'body'),(mj,'jaw'),(md,'door')):
        vs=[];fs=[];us=[];n=0
        for q,w in zip(un,own):
            if w==o: vs.append(q[0]);fs.append(q[1]+n);us.append(q[2]);n+=len(q[0])
        jobs.append((mdl,np.concatenate(vs),np.concatenate(fs),np.concatenate(us)))
    if '--notex' not in sys.argv: save_tex('choir',*bake(jobs,W_),OUT,q=(80,66,72))
    vv=[];uu=[];mir=[];ff=[];Ls=[];lams=[];n=0
    for (mdl,v,f,uv),o in zip(jobs,('body','jaw','door')):
        for s in(1,-1):
            q=v*np.array([s,1,1],'f4'); vv.append(q);uu.append(uv);mir.append(np.full(len(v),s)); ff.append((f if s>0 else f[:,::-1])+n); n+=len(v)
            l,m=labels(v+[1e-6,0,0] if o!='door' else np.abs(v),o); 
            if s<0: l=np.where(l>=7,l+len(SB),l)
            Ls.append(l);lams.append(m)
    v=np.concatenate(vv).astype('f4');uv=np.concatenate(uu);mir=np.concatenate(mir);f=np.concatenate(ff);lab=np.concatenate(Ls);lam=np.concatenate(lams)
    I,Wt=smooth_weights(v,f,lab,len(B),lam); qv,o,s=quant(v)
    arr=dict(pos=qv,uv=np.round(np.clip(uv,0,1)*65535).astype('u2'),si=I,sw=Wt,ex=np.stack([np.where(mir>0,255,0),np.zeros(len(v)),np.zeros(len(v)),np.zeros(len(v))],1).astype('u1')); cnt=[]
    for l,t in enumerate((len(f),9000,2600)):
        q=f if l==0 else simplify(v,f,t,err=.2,lock=False); cnt.append(len(q)); arr['full%d'%l]=vcache(q,len(v)).astype('u2')
    log(cnt,'verts',len(v)); write_bin(OUT+'/choir.bin',dict(bones=B,joints=[[round(float(x),5) for x in jpos(b)] for b in B],o=o,s=s,F=F_.tolist(),N=N_.tolist(),fing={k:[q.tolist() for q in FG[k]] for k in FG},counts=cnt),arr)
main(1024 if '--fast' in sys.argv else 1536)
