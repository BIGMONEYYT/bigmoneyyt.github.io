# one builder for every creature: python3 build_char.py ape|rot|choir|knuckle|tallow [--fast] [--notex]
from pipe import *
from ape_model import Rig
from scipy.sparse import coo_matrix as sp_coo
OUT='/home/claude/bigmoneyyt.github.io/gutswing/r/4/assets'
AX='i m t r'.split()
class Spec:
    """what a creature module hands over. full/cap/claw are Models; rigid = extra parts bound to their own bones"""
    half=True; W=2048; q=(82,74,74); tris=10000; captris=5200; clawtris=2000; h=.0026; ybands=(-.115,-.215,-.315,-.385); bow=.25
    lo=(-.95,-.52,-.40); hi=(1.0,.40,.45); caplo=(-.66,-.52,-.36); caphi=(.66,-.02,.34); clawlo=(.25,-1.05,-.25); clawhi=(1.02,-.18,.24); armx=.20; flank=(.235,-.33); armr=.17; clavx=.085; headx=.17
    rigid=(); extra=(); headmat=1.45; lod1=8900; lod2=2900; tight=None; lod0face=True
def segd(p,a,b):
    ab=b-a; t=np.clip(((p-a)@ab)/(ab@ab),0,1); return np.linalg.norm(p-a-t[:,None]*ab,axis=1),t
class Build:
    def __init__(s,sp):
        s.sp=sp; g=s.g=sp.rg; s.F=[k for k in AX if k in g.FJ]; s.ARM=['clav','upper','upper2','fore','fore2','fore3','hand']+[k+str(i) for k in s.F for i in(1,2,3)]
        s.B=['hips','spine','chest','neck','head']; 
        for sd in 'RL': s.B+=[a+sd for a in s.ARM]
        s.B+=[e['bone'] for e in sp.extra]; s.BI={b:i for i,b in enumerate(s.B)}
    def jpos(s,b):
        g=s.g
        for e in s.sp.extra:
            if e['bone']==b: return np.array(e['at'],float)
        if b in g.J: return g.J[b]
        sg=1 if b[-1]=='R' else -1; n=b[:-1]
        p={'clav':g.J['clav'],'upper':g.S,'upper2':g.S+g.U*g.LU*.5,'fore':g.E,'fore2':g.E+g.A*g.LA*.36,'fore3':g.E+g.A*g.LA*.70,'hand':g.W}.get(n)
        if p is None: p=g.FJ[n[0]][int(n[1])-1]
        return p*[sg,1,1]
    def labels(s,v):
        g,sp,BI=s.g,s.sp,s.BI; S,E,W,U,A,LU,LA,HF=g.S,g.E,g.W,g.U,g.A,g.LU,g.LA,g.HF
        side=np.where(v[:,0]>=0,1.,-1.); p=v*np.c_[side,np.ones(len(v)),np.ones(len(v))]; n=len(v); lam=np.full(n,.55)
        yb=sp.ybands; y=p[:,1]-sp.bow*(p[:,2]-.07); lab=np.select([y>yb[0],y>yb[1],y>yb[2],y>yb[3]],[BI['head'],BI['neck'],BI['chest'],BI['spine']],BI['hips'])
        if hasattr(sp,'torsolab'): lab=sp.torsolab(p,lab,BI)
        off=np.where(side>0,0,len(s.ARM)); a=lambda nm:5+s.ARM.index(nm)+off
        tu=(p-S)@U; dA=np.minimum(segd(p,S,E)[0],segd(p,E,W)[0]); dH=segd(p,W,g.sc(g.H(.1,0,0)))[0]
        FD={k:np.stack([segd(p,g.FJ[k][j],g.FJ[k][j+1])[0] for j in range(3)],1) for k in s.F}
        fing=np.min([d.min(1) for d in FD.values()],0) if s.F else dH
        cy=S[1]; cl=(p[:,0]>sp.clavx)&(p[:,1]>cy-.09)&(tu>-.16)&(p[:,1]<cy+.13)&((lab==BI['chest'])|(lab==BI['neck'])|(lab==BI['spine'])); lab=np.where(cl,a('clav'),lab)
        arm=(tu>0)&(np.minimum(np.minimum(dA,dH),fing)<sp.armr)&(p[:,0]>sp.armx)&~((p[:,0]<sp.flank[0]+.065)&(p[:,1]<cy-.20)); arm&=~((p[:,0]<sp.flank[0])&(p[:,1]<sp.flank[1]))
        lab=np.where(arm,np.where(tu>LU*.5,a('upper2'),a('upper')),lab)
        bis=nrm(A+U); fo=arm&(((p-E)@bis)>0); ta=(p-E)@A/LA; lab=np.where(fo,np.select([ta>.72,ta>.36],[a('fore3'),a('fore2')],a('fore')),lab)
        ha=fo&(((p-W)@nrm(A+HF))>0); lab=np.where(ha,a('hand'),lab); lam=np.where(ha,.30,lam)
        for k in s.F:
            P0=g.FJ[k]; dj=FD[k].min(1); oth=np.min([FD[o].min(1) for o in s.F if o!=k] or [np.full(n,9.)],0)
            on=ha&(dj<getattr(sp,'fingr',.05))&(dj<oth)&(((p-P0[0])@nrm(P0[1]-P0[0]))>0)
            b2=nrm(nrm(P0[1]-P0[0])+nrm(P0[2]-P0[1]));b3=nrm(nrm(P0[2]-P0[1])+nrm(P0[3]-P0[2])); q1=((p-P0[1])@b2)>0; q2=q1&(((p-P0[2])@b3)>0)
            lab=np.where(on,np.where(q2,a(k+'3'),np.where(q1,a(k+'2'),a(k+'1'))),lab); lam=np.where(on,.16,lam)
        ac=np.where(arm,np.where(fo,.45+.35*np.clip(ta,0,1),.45*np.clip(tu/LU,0,1)),0); ac=np.where(ha,.8+.2*np.clip(((p-W)@HF)/.28,0,1),ac)
        if hasattr(sp,'blood'): ac=np.maximum(ac,sp.blood(p))
        return lab,lam,ac,arm&(tu>LU*.5)|fo
    def dens(s,v):
        g=s.g; p=np.abs(v)*[1,0,0]+v*[0,1,1]; w=np.ones(len(p)); w=s.sp.dens(p,w) if hasattr(s.sp,'dens') else w
        w[np.linalg.norm(p-g.PALM,axis=1)<.20]=getattr(s.sp,'handw',6)
        for k in s.F: FJ=g.FJ[k]; w[np.minimum(segd(p,FJ[0],FJ[1])[0],segd(p,FJ[1],FJ[2])[0])<.03]=9; w[segd(p,FJ[2],FJ[3])[0]<.034]=26
        for q,r in((g.S,.13),(g.E,.12)): w[np.linalg.norm(p-q,axis=1)<r]=1.8
        if hasattr(s.sp,'dens2'): w=s.sp.dens2(v,w)
        return w
    def split(s,v,f):
        g=s.g; c=v[f].mean(1); p=np.abs(c)*[1,0,0]+c*[0,1,1]; lab=np.zeros(len(f),int); lab[np.linalg.norm(p-g.sc(g.H(.04,0,0)),axis=1)<.165]=1; lab[s.sp.face(p)]=2; out=[]
        for i,d in enumerate((1.,s.sp.headmat,getattr(s.sp,'faced',1.6))):
            q=f[lab==i]
            if len(q): u,inv=np.unique(q,return_inverse=True); out.append((v[u],inv.reshape(-1,3).astype('i4'),d))
        return out
    def run(s,fast=False,notex=False):
        sp,g=s.sp,s.g; W=1024 if fast else sp.W; half=sp.half; lo,hi=np.array(sp.lo,float),np.array(sp.hi,float); parts=[];own=[]; models={}
        if half: lo[0]=0
        full=models['body']=sp.full(); v,f=polygonise(full,lo,hi,sp.h,sp.tris*(1 if half else 2),s.dens,half=half)
        for p in s.split(v,f): parts.append(p); own.append('body')
        cl=models['claw']=sp.claw(); v,f=polygonise(cl,sp.clawlo,sp.clawhi,.0024,sp.clawtris); parts.append((v,f,.8)); own.append('claw')
        # first-person torso: its own complete headless sculpt, so nothing is patched in front of the player's eyes
        nk=models['cap']=sp.cap(); clo,chi=np.array(sp.caplo,float),np.array(sp.caphi,float)
        if half: clo[0]=0
        S,E,U,A,LU=g.S,g.E,g.U,g.A,g.LU
        v,f=polygonise(nk,clo,chi,.0036,sp.captris*(1 if half else 2),lambda q:np.where(np.abs(q[:,0])>chi[0]-.2,.15,2.2),half=half)
        def tarm(q): q=np.abs(q)*[1,0,0]+q*[0,1,1]; r=segd(q,S,E)[0]; return np.where((q[:,0]>S[0]-.02)&(r<sp.armr-.01)&((q[:,0]>S[0]+.05)|(r<.095)),(q-S)@U/LU,0)+np.where(((q-E)@A>0)&(q[:,0]>E[0]-.05),9,0)
        f=f[tarm(v)[f].max(1)<.66]; u,i=np.unique(f,return_inverse=True); vc=v[u]; x0=vc[:,0]==0; vc=vc-vnormals(nk.pack(),vc)*(.0016*(tarm(vc)>.42))[:,None]
        if half: vc[x0,0]=0
        parts.append((vc.astype('f4'),i.reshape(-1,3).astype('i4'),.62)); own.append('cap')
        for r in sp.rigid:
            m=models[r['name']]=r['model']; v,f=polygonise(m,r['lo'],r['hi'],r.get('h',.0022),r['tris'],r.get('dens'),half=r.get('half',False),mincomp=r.get('mincomp',40)); parts.append((v,f,r.get('d',1.4))); own.append(r['name'])
        un=unwrap(parts,W); jobs=[]
        for o in models:
            vs=[];fs=[];us=[];n=0
            for q,w in zip(un,own):
                if w==o: vs.append(q[0]);fs.append(q[1]+n);us.append(q[2]);n+=len(q[0])
            jobs.append((models[o],np.concatenate(vs),np.concatenate(fs),np.concatenate(us),o))
        if not notex: save_tex(sp.name,*bake([j[:4] for j in jobs],W),OUT,q=sp.q)
        vv=[];uu=[];mir=[];faces=[];gid=[];LB=[];n=0; R={r['name']:r for r in sp.rigid}; G={'body':0,'claw':10,'cap':12}
        for mdl,v,f,uv,o in jobs:
            r=R.get(o); both=(o=='claw') or (r and (r.get('half') or r.get('mirror'))) or (not r and half)
            for sg in((1,-1) if both else (1,)):
                q=v*np.array([sg,1,1],'f4')+np.float32(0); q[q==0]=0; vv.append(q);uu.append(uv);mir.append(np.full(len(q),sg)); faces.append((f if sg>0 else f[:,::-1])+n); n+=len(q)
                gid.append(np.full(len(f),(G[o]+(1 if o=='claw' and sg<0 else 0)) if not r else 20 if r['group']=='head' else 21)); LB.append(None if not r else (r['label'](v,s.BI,sg),r.get('lam',0.)))
        lens=[len(q) for q in vv]; v=np.concatenate(vv).astype('f4');uv=np.concatenate(uu).astype('f4');mir=np.concatenate(mir);f=np.concatenate(faces);gid=np.concatenate(gid)
        lab,lam,ac,cut=s.labels(v); o0=0
        for k,x in zip(lens,LB):
            if x: lab[o0:o0+k]=x[0]; lam[o0:o0+k]=x[1]; cut[o0:o0+k]=False
            o0+=k
        I,Wt=smooth_weights(v,f,lab,len(s.B),lam) if not sp.rigid else s.weights_split(v,f,lab,lam,gid)
        c=v[f].mean(1); fc=cut[f].mean(1)>.5; body=gid==0; gid=np.where(body&fc&(c[:,0]>0),1,gid); gid=np.where(body&fc&(c[:,0]<0),2,gid)
        # a drip or lock whose root goes with the arm must go with it too, or it would float beside the stump
        _,w=np.unique(np.round(v*20000).astype('i8'),axis=0,return_inverse=True); w=w.ravel()[f]; co=np.where(gid==0)[0]; e=w[co]; nn=w.max()+1
        g_=sp_coo((np.ones(len(e)*2),(e[:,[0,1]].ravel(),e[:,[1,2]].ravel())),shape=(nn,nn)); _,cl_=connected_components(g_,directed=False); fc_=cl_[e[:,0]]; n_=np.bincount(fc_)
        for sd,tg in((1,1),(-1,2)):
            arm_=np.zeros(nn,bool); arm_[w[gid==tg]]=True
            for q in np.unique(fc_[arm_[e].any(1)]):
                if n_[q]<200: gid[co[fc_==q]]=tg
        hd=(gid==0)&sp.headsel(np.abs(c)*[1,0,0]+c*[0,1,1]); gid=np.where(hd,3,gid); gid=np.where(gid==20,3,gid)
        names={0:'core',1:'armR',2:'armL',3:'head',10:'clawR',11:'clawL',12:'cap',21:'ext'}; idx={}; cnt={}
        for k,nm in names.items():
            fg=f[gid==k]; cnt[nm]=[len(fg)]; idx[nm+'0']=fg
            for l,r in((1,.62),(2,.19)): q=simplify(v,fg,len(fg)*r,err=.03 if l==1 else .12) if len(fg) else fg; idx[nm+str(l)]=q; cnt[nm].append(len(q))
        fb=f[np.isin(gid,[0,1,2,3,21])]; cf=v[fb].mean(1); hd=sp.keep(np.abs(cf)*[1,0,0]+cf*[0,1,1]); keep=fb[hd]
        k1=simplify(v,keep,len(keep)*.72,err=.004); idx['full0']=fb; idx['full1']=np.concatenate([k1,simplify(v,fb[~hd],max(1500,sp.lod1-len(k1)),err=.03)]); idx['full2']=simplify(v,fb,sp.lod2,err=.2,lock=False)
        for l in range(3): cnt['full%d'%l]=len(idx['full%d'%l])
        log(cnt,'verts',len(v)); assert len(v)<65536
        qv,o,sc=quant(v); ex=np.stack([np.where(mir>0,255,0),np.round(ac*255),np.zeros(len(v)),np.zeros(len(v))],1).astype('u1')
        arr=dict(pos=qv,uv=np.round(np.clip(uv,0,1)*65535).astype('u2'),si=I,sw=Wt,ex=ex)
        for k,q in idx.items(): arr[k]=vcache(q,len(v)).astype('u2') if len(q) else np.zeros(0,'u2')
        # support points of the torso: used at runtime to keep the base off the floor whatever the lean
        ids=np.unique(f[np.isin(gid,[0,21])]); vt=v[ids]; best=I[ids,0]; sup={}
        for bi,bn in enumerate(s.B):
            q=vt[best==bi]
            if bn[:4]in('uppe','fore','hand') or not len(q): continue
            dirs=[(np.sin(a)*np.cos(b),-np.cos(a),np.sin(a)*np.sin(b)) for a in(0,.35,.7,1.05) for b in np.arange(8)*np.pi/4]; pk=sorted({int((q@np.array(d)).argmax()) for d in dirs}); sup[bn]=[[round(float(x),4) for x in q[i]] for i in pk]
        head=dict(bones=s.B,joints=[[round(float(x),5) for x in s.jpos(b)] for b in s.B],o=o,s=sc,palm=[round(float(x),5) for x in g.ANCHOR],HF=g.HF.tolist(),HN=g.HN.tolist(),HS=g.HS.tolist(),fing={k:[q.tolist() for q in g.FJ[k]] for k in s.F},counts=cnt,sup=sup,ext=[{k:(list(map(float,x)) if isinstance(x,(tuple,np.ndarray)) else x) for k,x in e.items()} for e in sp.extra],**getattr(sp,'head',{}))
        write_bin(f'{OUT}/{sp.name}.bin',head,arr)
    def weights_split(s,v,f,lab,lam,gid):
        # rigid parts never bleed into the body they touch
        I=np.zeros((len(v),4),'u1');Wt=np.zeros((len(v),4),'u1'); r=gid>=20
        for m in(r,~r):
            fs=f[m]; u,i=np.unique(fs,return_inverse=True); a,b=smooth_weights(v[u],i.reshape(-1,3),lab[u],len(s.B),lam[u]); I[u]=a;Wt[u]=b
        return I,Wt
def ape_spec(rot):
    from ape_model import ape,clawmodel,RG,HEADC,HEADK
    sp=Spec(); sp.name='rot' if rot else 'ape'; sp.rg=RG; sp.half=not rot; sp.W=1536 if rot else 2048; sp.q=(76,66,70) if rot else (82,74,74)
    sp.lo=(-.95,-1.02,-.36); sp.hi=(.95,.22,.32); sp.full=lambda:ape(rot); sp.cap=lambda:ape(rot,parts=('torso','arm','hand'),headless=True); sp.claw=lambda:clawmodel(rot)
    def dens(p,w): w[(p[:,1]>-.17)&(p[:,2]<.02)&(p[:,0]<.13)]=3.2; w[(p[:,1]>-.17)&(p[:,2]>=.02)]=1.0; return w
    sp.dens=dens; sp.dens2=lambda v,w:np.where(np.linalg.norm(v-(HEADC+(V(.066,-.092,-.10)-HEADC)*HEADK),axis=1)<.055,9 if rot else 3.2,w)
    sp.face=lambda p:(p[:,1]>-.165)&(p[:,2]<-.015)&(p[:,0]<.125); sp.headsel=lambda c:(c[:,1]>-.20)&(c[:,0]<.17); sp.keep=lambda c:(c[:,1]>-.17)&(c[:,2]<.02)
    return sp
if __name__=='__main__':
    for n in sys.argv[1:]:
        if n.startswith('-'): continue
        if n in('ape','rot'): sp=ape_spec(n=='rot')
        else: sp=__import__('mon_'+n).spec()
        Build(sp).run('--fast' in sys.argv,'--notex' in sys.argv)
