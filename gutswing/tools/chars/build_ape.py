from pipe import *
from ape_model import *
OUT='/home/claude/bigmoneyyt.github.io/gutswing/assets'
B=['hips','spine','chest','neck','head']
ARM=['clav','upper','upper2','fore','fore2','fore3','hand','t1','t2','t3','i1','i2','i3','m1','m2','m3']; LEG=['thigh','shin','foot']
for s in 'RL': B+=[a+s for a in ARM+LEG]
BI={b:i for i,b in enumerate(B)}
S,E,W=J['shoulder'],J['elbow'],J['wrist']; U=nrm(E-S);A=nrm(W-E);LU=np.linalg.norm(E-S);LA=np.linalg.norm(W-E)
def sc(p): return PALM+(np.array(p)-PALM)*HANDK
FJ={k:[sc(q) for q in FING[k]] for k in FING}
HEADP=HEADC+(J['head']-HEADC)*HEADK
def jpos(b):
    if b in J: return J[b]
    s=1 if b[-1]=='R' else -1; n=b[:-1]
    p={'clav':J['clav'],'upper':S,'upper2':S+U*LU*.5,'fore':E,'fore2':E+A*LA*.36,'fore3':E+A*LA*.70,'hand':W,'thigh':J['thigh'],'shin':J['knee'],'foot':J['ankle']}.get(n)
    if p is None: p=FJ[n[0]][int(n[1])-1]
    return p*[s,1,1]
def segd(p,a,b):
    ab=b-a; t=np.clip(((p-a)@ab)/(ab@ab),0,1); return np.linalg.norm(p-a-t[:,None]*ab,axis=1),t
def labels(v):
    """hard bone label + smoothing strength; v in full body coords"""
    side=np.where(v[:,0]>=0,1.,-1.); p=v*np.c_[side,np.ones(len(v)),np.ones(len(v))]
    n=len(v); lab=np.zeros(n,int); lam=np.full(n,.55)
    y=p[:,1]-.25*(p[:,2]-.07)
    lab[:]=np.select([y>-.115,y>-.215,y>-.44,y>-.60],[BI['head'],BI['neck'],BI['chest'],BI['spine']],BI['hips'])
    off=np.where(side>0,0,len(ARM)+len(LEG)); base=5
    a=lambda nm:base+(ARM+LEG).index(nm)+off
    tu=(p-S)@U; dA=np.minimum(segd(p,S,E)[0],segd(p,E,W)[0]); dH=segd(p,W,sc(H(.1,0,0)))[0]
    fing=np.stack([np.min([segd(p,FJ[k][j],FJ[k][j+1])[0] for j in range(3)],0) for k in 'imt'],1).min(1)
    # clavicle region
    cl=(p[:,0]>.085)&(p[:,1]>-.36)&(tu>-.16)&(p[:,1]<-.12); lab=np.where(cl,a('clav'),lab)
    arm=(tu>.0)&(np.minimum(np.minimum(dA,dH),fing)<.17)&(p[:,0]>.20)&(p[:,1]>-1.2)&~((p[:,0]<.30)&(p[:,1]<-.45))
    # keep the flank out of the arm
    arm&=~((p[:,0]<.235)&(p[:,1]<-.33))
    lab=np.where(arm,np.where(tu>LU*.5,a('upper2'),a('upper')),lab)
    bis=nrm(A+U); fo=arm&(((p-E)@bis)>0); ta=(p-E)@A/LA
    lab=np.where(fo,np.select([ta>.72,ta>.36],[a('fore3'),a('fore2')],a('fore')),lab)
    ha=fo&(((p-W)@nrm(A+HF))>0); lab=np.where(ha,a('hand'),lab); lam=np.where(ha,.30,lam)
    for k in 'imt':
        P0=FJ[k]; d=np.stack([segd(p,P0[j],P0[j+1])[0] for j in range(3)],1); dj=d.min(1); oth=np.min([np.min([segd(p,FJ[o][j],FJ[o][j+1])[0] for j in range(3)],0) for o in 'imt' if o!=k],0)
        dr=nrm(P0[1]-P0[0]); on=ha&(dj<.05)&(dj<oth)&(((p-P0[0])@dr)>0)
        b2=nrm(nrm(P0[1]-P0[0])+nrm(P0[2]-P0[1]));b3=nrm(nrm(P0[2]-P0[1])+nrm(P0[3]-P0[2])); j=1+((p-P0[1])@b2>0).astype(int)+(((p-P0[2])@b3>0)&((p-P0[1])@b2>0))
        for q in(1,2,3): lab=np.where(on&(j==q),a(k+str(q)),lab)
        lam=np.where(on,.16,lam)
    T,K,An=J['thigh'],J['knee'],J['ankle']
    th=(((p-T)@nrm(K-T+V(.0,-.05,0)))>.035)&(p[:,1]<-.60)&(p[:,0]<.33)&~arm; lab=np.where(th,a('thigh'),lab)
    sh=(p[:,1]<-.60)&~arm&(p[:,0]<.33)&(((p-K)@nrm(nrm(An-K)+nrm(K-T)))>0)|((p[:,1]<-.86)&~arm&(p[:,0]<.4)); lab=np.where(sh,a('shin'),lab)
    ft=(p[:,1]<-.915)&~arm&(p[:,0]<.4); lab=np.where(ft,a('foot'),lab); lam=np.where(ft,.2,lam)
    ac=np.where(arm,np.where(fo,.45+.35*np.clip(ta,0,1),.45*np.clip(tu/LU,0,1)),0); ac=np.where(ha,.8+.2*np.clip(((p-W)@HF)/.28,0,1),ac)
    return lab,lam,ac,arm&(tu>LU*.5)|fo
def dens(v):
    p=np.abs(v)*[1,0,0]+v*[0,1,1]; w=np.ones(len(p))
    w[(p[:,1]>-.17)&(p[:,2]<.02)&(p[:,0]<.13)]=3.2; w[(p[:,1]>-.17)&(p[:,2]>=.02)]=1.0
    w[np.linalg.norm(p-PALM,axis=1)<.22]=6
    for k in FJ: w[np.minimum(segd(p,FJ[k][0],FJ[k][1])[0],segd(p,FJ[k][1],FJ[k][2])[0])<.03]=9; w[segd(p,FJ[k][2],FJ[k][3])[0]<.034]=26
    for q,r in((S,.13),(E,.12)): w[np.linalg.norm(p-q,axis=1)<r]=1.8
    w[np.linalg.norm(v-(HEADC+(V(.066,-.092,-.10)-HEADC)*HEADK),axis=1)<.055]=9 if ROT else 3.2
    w[p[:,1]<-.90]=.8
    return w
def split(v,f):
    """parts for texel density: hands, face, feet, rest"""
    c=v[f].mean(1); p=np.abs(c)*[1,0,0]+c*[0,1,1]
    lab=np.zeros(len(f),int); lab[np.linalg.norm(p-sc(H(.04,0,0)),axis=1)<.165]=1; lab[(p[:,1]>-.165)&(p[:,2]<-.015)&(p[:,0]<.125)]=2; lab[(p[:,1]<-.90)&(p[:,0]<.4)]=3
    out=[]
    for i,d in enumerate((1.,1.45,1.6,.8)):
        g=f[lab==i]
        if not len(g): continue
        u,inv=np.unique(g,return_inverse=True); out.append((v[u],inv.reshape(-1,3).astype('i4'),d))
    return out
def field(model,v):
    P,M=model.pack(); v=np.ascontiguousarray(v,'f4'); d=np.zeros(len(v),'f4'); L.evalpts(fp(P),len(P),fp(M),fp(v),len(v),fp(d),None); return np.abs(d)
def ringed(v,f,d,grow):
    """faces where two sculpts disagree, grown by a ring so the patches overlap"""
    from scipy.spatial import cKDTree
    c=v[f].mean(1); bad=(d[f].max(1)>.0055)&(c[:,1]>-.42)
    if grow<=0: return bad
    return cKDTree(c[bad]).query(c)[0]<grow
ROT='rot' in sys.argv
def main(rot,W=2048,tris=10000,h=.0026):
    name='rot' if rot else 'ape'; parts=[]; own=[]
    full=ape(rot); lo=(-.95 if rot else 0,-1.02,-.36); hi=(.95,.22,.30)
    v,f=polygonise(full,lo,hi,h,tris*(2 if rot else 1),dens,half=not rot)
    for p in split(v,f): parts.append(p); own.append('body')
    cl=clawmodel(rot); v,f=polygonise(cl,(.25,-1.05,-.25),(1.0,-.25,.22),.0024,2000); parts.append((v,f,.85 if not rot else .7)); own.append('claw')
    # first-person torso: its own complete headless sculpt, so nothing is patched in front of the player's eyes
    nk=ape(rot,parts=('torso','arm','hand','leg'),headless=True); v,f=polygonise(nk,(-.66 if rot else 0,-1.02,-.36),(.66,-.075,.30),.0036,10400 if rot else 5200,lambda q:np.where(np.abs(q[:,0])>.46,.15,np.where(q[:,1]>-.5,2.2,np.where(q[:,1]<-.9,5.,2.2))),half=not rot)
    def tarm(q): q=np.abs(q)*[1,0,0]+q*[0,1,1]; return np.where((q[:,0]>.20)&(segd(q,S,E)[0]<.16),(q-S)@U/LU,0)+np.where(((q-E)@A>0)&(q[:,0]>.42),9,0)
    f=f[tarm(v)[f].max(1)<.66]; u,i=np.unique(f,return_inverse=True); vc=v[u]; x0=vc[:,0]==0; vc=vc-vnormals(nk.pack(),vc)*(.0016*(tarm(vc)>.42))[:,None]; vc[x0,0]=0 if not rot else vc[x0,0]
    parts.append((vc.astype('f4'),i.reshape(-1,3).astype('i4'),.62)); own.append('cap')
    un=unwrap(parts,W); jobs=[]
    for mdl,o in((full,'body'),(cl,'claw'),(nk,'cap')):
        vs=[];fs=[];us=[];n=0
        for q,w in zip(un,own):
            if w==o: vs.append(q[0]);fs.append(q[1]+n);us.append(q[2]);n+=len(q[0])
        jobs.append((mdl,np.concatenate(vs),np.concatenate(fs),np.concatenate(us)))
    if '--notex' not in sys.argv:
        rgb,nor,msk=bake(jobs,W); save_tex(name,rgb,nor,msk,OUT,q=(76,66,70) if rot else (82,74,74),gain=1.)
    # assemble full character
    vv=[];uu=[];mir=[];groups={};n=0
    def put(v,uv,m): 
        nonlocal n; vv.append(v);uu.append(uv);mir.append(np.full(len(v),m)); n+=len(v); return n-len(v)
    faces=[];gid=[]
    for (mdl,v,f,uv),o in zip(jobs,('body','claw','cap')):
        sides=[(1,)] if (rot and o!='claw') else [(1,),(-1,)]
        for (s,) in sides:
            b=put(v*[s,1,1],uv,s); g=(f if s>0 else f[:,::-1])+b
            faces.append(g); gid.append(np.full(len(g),{'body':0,'claw':10 if s>0 else 11,'cap':12}[o]))
    v=np.concatenate(vv).astype('f4');uv=np.concatenate(uu).astype('f4');mir=np.concatenate(mir);f=np.concatenate(faces);gid=np.concatenate(gid)
    lab,lam,ac,cutarm=labels(v)
    # the claw pieces never belong to the clavicle/torso
    I,Wt=smooth_weights(v,f,lab,len(B),lam)
    c=v[f].mean(1); fcut=cutarm[f].mean(1)>.5; body=gid==0
    gid=np.where(body&fcut&(c[:,0]>0),1,gid); gid=np.where(body&fcut&(c[:,0]<0),2,gid)
    low=c[:,1]-.0*c[:,2]; up=body&(gid==0)&(low>-.20)&(np.abs(c[:,0])<.17); gid=np.where(up,3,gid)
    # LOD index sets: groups 0 core,1 armR,2 armL,3 upper+head,10 clawR,11 clawL,12 cap
    names={0:'core',1:'armR',2:'armL',3:'head',10:'clawR',11:'clawL',12:'cap'}; idx={}; counts={}
    for g,nm in names.items():
        fg=f[gid==g]; counts[nm]=[len(fg)]; idx[nm+'0']=fg
        for l,r in((1,.62),(2,.19)):
            if l==1 and nm in('cap','core','head'): pass
            q=simplify(v,fg,len(fg)*r,err=.03 if l==1 else .12); idx[nm+str(l)]=q; counts[nm].append(len(q))
    fb=f[np.isin(gid,[0,1,2,3])]; hd=(v[fb].mean(1)[:,1]>-.17)&(v[fb].mean(1)[:,2]<.02); keep=fb[hd]
    for l,t,e in((1,8900,.03),(2,2900,.2)): idx['full%d'%l]=np.concatenate([simplify(v,keep,len(keep)*.8,err=.004),simplify(v,fb[~hd],t-.8*len(keep),err=e)]) if l==1 else simplify(v,fb,t,err=e,lock=False); counts['full%d'%l]=len(idx['full%d'%l])
    log(counts,'verts',len(v)); assert len(v)<65536
    qv,o,s=quant(v)
    arr=dict(pos=qv,uv=np.round(np.clip(uv,0,1)*65535).astype('u2'),si=I,sw=Wt,ex=np.stack([np.where(mir>0,255,0),np.round(ac*255),np.zeros(len(v)),np.zeros(len(v))],1).astype('u1'))
    for k,q in idx.items(): arr[k]=vcache(q,len(v)).astype('u2')
    head=dict(bones=B,joints=[[round(float(x),5) for x in jpos(b)] for b in B],o=o,s=s,palm=PALM.tolist(),HF=HF.tolist(),HN=HN.tolist(),HS=HS.tolist(),fing={k:[q.tolist() for q in FJ[k]] for k in FJ},counts=counts)
    write_bin(f'{OUT}/{name}.bin',head,arr)
if __name__=='__main__':
    w=1024 if '--fast' in sys.argv else 1536 if 'rot' in sys.argv else 2048
    if 'rot' in sys.argv: main(True,w)
    if 'ape' in sys.argv: main(False,w)
