import ctypes, numpy as np, os
from PIL import Image
D=os.path.dirname(os.path.abspath(__file__))
L=ctypes.CDLL(D+'/build/libsdf.so')
NM=14
PT=np.dtype([('type','i4'),('op','i4'),('mat','i4'),('pad','i4'),('k','f4'),('mk','f4'),('c','f4',3),('R','f4',9),('p','f4',12),('bc','f4',3),('br','f4')])
V=lambda *a:np.array(a,float)
def nrm(a): a=np.asarray(a,float); return a/np.linalg.norm(a)
def fp(a): return a.ctypes.data_as(ctypes.c_void_p)
F=ctypes.c_float
def basis(x=None,y=None,z=None):
    """rows = local axes; give two approximate axes"""
    if y is not None and x is not None: y=nrm(y); x=nrm(x-np.dot(x,y)*y); z=np.cross(x,y)
    elif y is not None and z is not None: y=nrm(y); z=nrm(z-np.dot(z,y)*y); x=np.cross(y,z)
    return np.array([x,y,z])
def euler(rx=0,ry=0,rz=0):
    a,b,c=np.radians([rx,ry,rz]); cx,sx,cy,sy,cz,sz=np.cos(a),np.sin(a),np.cos(b),np.sin(b),np.cos(c),np.sin(c)
    X=np.array([[1,0,0],[0,cx,-sx],[0,sx,cx]]);Y=np.array([[cy,0,sy],[0,1,0],[-sy,0,cy]]);Z=np.array([[cz,-sz,0],[sz,cz,0],[0,0,1]])
    return (Z@Y@X).T   # rows = local axes in world
class Model:
    def __init__(s): s.P=[]; s.M=[]; s.names={}; s.stack=[]; s.sym=True
    def mat(s,name,rgb,hide=0,rough=.7,fur=0,flow=(0,0,0),wr=0,glow=0,flesh=0,ls=1,crack=0):
        s.names[name]=len(s.M); s.M.append([*rgb,hide,rough,fur,*flow,wr,glow,flesh,ls,crack]); return name
    def flow(s,name,flow,**kw):
        """copy of a material with a different fur flow"""
        n=name+'@%.2f,%.2f,%.2f'%tuple(flow)+str(kw)
        if n not in s.names:
            m=list(s.M[s.names[name]]); m[6:9]=list(nrm(flow)); 
            if 'ls' in kw:m[12]=kw['ls']
            if 'fur' in kw:m[5]=kw['fur']
            s.names[n]=len(s.M); s.M.append(m)
        return n
    def _add(s,**k): 
        d=dict(type=0,op=0,mat=0,pad=0,k=0,mk=1,c=V(0,0,0),R=np.eye(3),p=np.zeros(12),bc=V(0,0,0),br=0.); d.update(k); 
        if isinstance(d['mat'],str): d['mat']=s.names[d['mat']]
        s.P.append(d)
    OPS=dict(u=0,s=1,i=2,p=3)
    def ell(s,c,r,mat=0,k=.03,op='u',R=None,mk=1.3):
        r=np.broadcast_to(np.asarray(r,float),3); p=np.zeros(12);p[:3]=r
        s._add(type=0,op=s.OPS[op],mat=mat,k=k,mk=mk,c=np.array(c,float),R=np.eye(3) if R is None else R,p=p,bc=np.array(c,float),br=r.max())
    def cone(s,a,b,ra,rb,mat=0,k=.03,op='u',mk=1.3):
        a=np.array(a,float);b=np.array(b,float)
        if ra<rb: a,b,ra,rb=b,a,rb,ra
        if np.linalg.norm(b-a)<ra-rb+1e-4: b=a+nrm(b-a+1e-9)*(ra-rb+1e-3)
        p=np.zeros(12);p[:3]=a;p[3:6]=b;p[6]=ra;p[7]=rb; s._add(type=1,op=s.OPS[op],mat=mat,k=k,mk=mk,p=p,bc=(a+b)/2,br=np.linalg.norm(a-b)/2+max(ra,rb))
    def tube(s,a,b,c,r0,r1,r2,mat=0,k=.01,op='u',mk=1.3):
        """bezier through a, (control b), c"""
        p=np.zeros(12);p[:3]=a;p[3:6]=b;p[6:9]=c;p[9:]=[r0,r1,r2]; q=np.array([a,b,c],float);m=(q.min(0)+q.max(0))/2
        s._add(type=4,op=s.OPS[op],mat=mat,k=k,mk=mk,p=p,bc=m,br=np.linalg.norm(q-m,axis=1).max()+max(r0,r1,r2))
    def box(s,c,h,r=.01,mat=0,k=.02,op='u',R=None,mk=1.3):
        p=np.zeros(12);p[:3]=h;p[3]=r; s._add(type=2,op=s.OPS[op],mat=mat,k=k,mk=mk,c=np.array(c,float),R=np.eye(3) if R is None else R,p=p,bc=np.array(c,float),br=np.linalg.norm(h))
    def torus(s,c,R0,r,mat=0,k=.02,op='u',R=None,mk=1.3):
        p=np.zeros(12);p[0]=R0;p[1]=r; s._add(type=3,op=s.OPS[op],mat=mat,k=k,mk=mk,c=np.array(c,float),R=np.eye(3) if R is None else R,p=p,bc=np.array(c,float),br=R0+r)
    def plane(s,c,normal,mat=0,k=.02,op='s',mk=1.3): # solid below plane
        n=nrm(normal); x=np.cross(n,[0.3,.1,.9]); s._add(type=5,op=s.OPS[op],mat=mat,k=k,mk=mk,c=np.array(c,float),R=basis(x=x,y=n),br=0)
    def begin(s): s._add(type=100); s.stack.append(len(s.P)-1)
    def end(s,k=.03,op='u',mk=1.3):
        i=s.stack.pop(); s._add(type=101,op=s.OPS[op],k=k,mk=mk); q=s.P[i];q['pad']=len(s.P)-1;q['op']=s.OPS[op];q['k']=k
        kids=[x for x in s.P[i+1:-1] if x['type']<100 and x['op']==0]
        if all(x['br']>0 for x in kids) and kids:
            c=np.array([x['bc'] for x in kids]);r=np.array([x['br'] for x in kids]); lo=(c-r[:,None]).min(0);hi=(c+r[:,None]).max(0);m=(lo+hi)/2;q['bc']=m;q['br']=float((np.linalg.norm(c-m,axis=1)+r).max())
    def mirrored(s,start):
        """append x-mirrored copies of prims from index start"""
        F3=np.diag([-1.,1,1]); off=len(s.P)-start; mm={}
        for q in s.P[start:]:
            d={k:(v.copy() if isinstance(v,np.ndarray) else v) for k,v in q.items()}
            d['c']=d['c']*[-1,1,1]; d['bc']=d['bc']*[-1,1,1]; d['R']=d['R']@F3
            if d['type'] in(1,4): 
                for j in (0,3)+((6,) if d['type']==4 else ()): d['p'][j]*=-1
            if d['type']==100: d['pad']+=off
            if d['type']<100:
                i=d['mat']
                if i not in mm:
                    m=list(s.M[i])
                    if m[6]!=0: m[6]*=-1; s.M.append(m); mm[i]=len(s.M)-1
                    else: mm[i]=i
                d['mat']=mm[i]
            s.P.append(d)
    def scale(s,start,c,f):
        c=np.array(c,float)
        for q in s.P[start:]:
            q['k']*=f
            q['bc']=c+(q['bc']-c)*f; q['br']*=f; q['c']=c+(q['c']-c)*f
            t=q['type']; p=q['p']
            if t in(0,2,3): p[:]*=f
            elif t==1:
                p[0:3]=c+(p[0:3]-c)*f;p[3:6]=c+(p[3:6]-c)*f;p[6:8]*=f
            elif t==4:
                for j in(0,3,6):p[j:j+3]=c+(p[j:j+3]-c)*f
                p[9:]*=f
    def pack(s):
        a=np.zeros(len(s.P),PT)
        for i,q in enumerate(s.P):
            for k in PT.names: a[i][k]=np.asarray(q[k]).reshape(-1) if k in('c','R','p','bc') else q[k]
        return a,np.array(s.M,'f4')
def render(model,eye,tgt,fov=30,size=(420,420),tint=(1,1,1),clay=0,maxd=6):
    P,M=model.pack() if isinstance(model,Model) else model; W,H=size; o=np.zeros((H,W,3),'u1')
    L.render(fp(P),len(P),fp(M),fp(np.array(eye,'f4')),fp(np.array(tgt,'f4')),F(np.radians(fov)),W,H,fp(np.array(tint,'f4')),fp(o),clay,F(maxd)); return o
def sheet(imgs,cols,path): 
    r=[np.concatenate(imgs[i:i+cols],1) for i in range(0,len(imgs),cols)]; Image.fromarray(np.concatenate(r,0)).save(path)
