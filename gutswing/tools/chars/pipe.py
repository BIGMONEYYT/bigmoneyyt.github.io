# sculpt (SDF) -> even low poly -> UV atlas -> baked albedo / object-space normal / mask -> skin weights -> compact binary
from sculpt import *
import json, time, sys, contextlib, io
import scipy.sparse as sp
from scipy.sparse.csgraph import connected_components
from skimage.measure import marching_cubes
import pymeshlab, xatlas, meshoptimizer
T0=time.time()
def log(*a): print('[%.0fs]'%(time.time()-T0),*a,flush=True)
def project(PM,v,disp=0.):
    P,M=PM; v=np.ascontiguousarray(v,'f4').copy(); n=np.zeros_like(v); L.project(fp(P),len(P),fp(M),fp(v),fp(n),len(v),F(disp)); return v,n
def polygonise(model,lo,hi,h,target,weight=None,half=False,disp=1.,mincomp=60):
    PM=model.pack(); P,M=PM; lo=np.array(lo,'f4');hi=np.array(hi,'f4'); n=np.ceil((hi-lo)/h).astype(int)+1
    if half: lo[0]=0
    g=np.zeros(n,'f4'); L.gridsparse(fp(P),len(P),fp(lo),F(h),int(n[0]),int(n[1]),int(n[2]),fp(g))
    v,f,_,_=marching_cubes(g,0.,spacing=(h,h,h),gradient_direction='ascent'); f=f[:,::-1].copy(); v=(v+lo).astype('f4'); del g
    edge0=v[:,0]<1e-6 if half else None
    v,nn=project(PM,v,disp)
    if half: v[edge0,0]=0; v[:,0]=np.maximum(v[:,0],0)
    a=sp.coo_matrix((np.ones(len(f)*3),(f[:,[0,1,2]].ravel(),f[:,[1,2,0]].ravel())),shape=(len(v),)*2); _,lab=connected_components(a,directed=False)
    cnt=np.bincount(lab[f[:,0]]); f=f[cnt[lab[f[:,0]]]>=mincomp]
    q=(weight(v) if weight else np.ones(len(v))).astype(float)
    ms=pymeshlab.MeshSet(); ms.add_mesh(pymeshlab.Mesh(v.astype(float),f,v_scalar_array=q))
    ms.meshing_remove_unreferenced_vertices()
    # pre-decimate evenly, then curvature-aware collapse with artist density weights
    if len(f)>target*6: ms.meshing_decimation_quadric_edge_collapse(targetfacenum=target*6,qualitythr=.6,preserveboundary=True,boundaryweight=4,preservenormal=True,preservetopology=False,optimalplacement=True,qualityweight=weight is not None)
    ms.meshing_decimation_quadric_edge_collapse(targetfacenum=target,qualitythr=.55,preserveboundary=True,boundaryweight=4,preservenormal=True,optimalplacement=True,planarquadric=True,planarweight=.004,qualityweight=weight is not None)
    m=ms.current_mesh(); v=m.vertex_matrix().astype('f4');f=m.face_matrix().astype('i4')
    # consistent outward winding
    if half: v[np.abs(v[:,0])<h*.6,0]=np.where(np.abs(v[np.abs(v[:,0])<h*.6,0])<h*.25,0,v[np.abs(v[:,0])<h*.6,0])
    log('mesh',len(v),len(f)); return v,f
def vnormals(PM,v):
    return project(PM,v,0)[1]
def unwrap(parts,res,pad=5):
    """parts: list of (v,f,density) -> merged v,f,uv, src index, part id"""
    A=xatlas.Atlas()
    for v,f,d in parts: A.add_mesh((v*np.float32(d)).astype('f4'),f.astype('u4'))
    co=xatlas.ChartOptions(); co.max_iterations=3; co.normal_deviation_weight=1.3; co.max_cost=3.0; co.roundness_weight=.02
    po=xatlas.PackOptions(); po.padding=pad; po.resolution=res; po.bilinear=True; po.rotate_charts=True; po.bruteForce=False
    A.generate(co,po); log('atlas %dx%d charts %d util %.2f n%d'%(A.width,A.height,A.chart_count,A.utilization,A.atlas_count))
    out=[]
    s=max(A.width,A.height); o=0
    for i,(v,f,d) in enumerate(parts):
        r=A.get_mesh(i); vm,ff,uv=r[0],r[1],r[2]; uv=np.asarray(uv,'f4')
        if uv.max()>1.001: uv=uv/[A.width,A.height]
        uv=uv*[A.width/s,A.height/s]
        out.append((v[vm],np.asarray(ff,'i4'),uv.astype('f4'),np.asarray(vm)))
    return out
def bake(jobs,W,aoS=2,dscale=1.,blood=None):
    """jobs: list of (model, v, f, uv) sharing one atlas. returns float images"""
    rgb=np.zeros((W,W,3),'f4');nor=np.zeros((W,W,3),'f4');msk=np.zeros((W,W,4),'f4');cov=np.zeros((W,W),'u1');aoi=np.zeros((W,W),'f4')
    for model,v,f,uv in jobs:
        PM=model.pack();P,M=PM; tid=-np.ones((W,W),'i4');bc=np.zeros((W,W,3),'f4'); vn=vnormals(PM,v)
        f=np.ascontiguousarray(f,'i4'); L.uvraster(fp(np.ascontiguousarray(uv,'f4')),fp(f),len(f),W,W,fp(tid),fp(bc))
        ys,xs=np.where(tid>=0); t=f[tid[ys,xs]]; b1=bc[ys,xs,0:1];b2=bc[ys,xs,1:2];b0=1-b1-b2
        p=(v[t[:,0]]*b0+v[t[:,1]]*b1+v[t[:,2]]*b2).astype('f4'); n=vn[t[:,0]]*b0+vn[t[:,1]]*b1+vn[t[:,2]]*b2; n=(n/np.maximum(np.linalg.norm(n,axis=1,keepdims=True),1e-6)).astype('f4')
        N=len(p); a=np.zeros((N,3),'f4');b=np.zeros((N,3),'f4');c=np.zeros((N,4),'f4');pp=np.zeros((N,3),'f4')
        L.bake(fp(P),len(P),fp(M),fp(p),fp(n),N,fp(a),fp(b),fp(c),fp(pp),F(dscale)); log('texels',N)
        sel=((xs%aoS)==0)&((ys%aoS)==0); q=np.ascontiguousarray(pp[sel]);g=np.ascontiguousarray(n[sel]);o=np.zeros(len(q),'f4'); L.aobake(fp(P),len(P),fp(q),fp(g),len(q),fp(o))
        w=W//aoS; lo=np.zeros((w,w,1),'f4');lm=np.zeros((w,w),'u1'); lo[ys[sel]//aoS,xs[sel]//aoS,0]=o; lm[ys[sel]//aoS,xs[sel]//aoS]=1; L.dilate(fp(lo),1,fp(lm),w,w,6)
        hi=np.asarray(Image.fromarray(lo[:,:,0]).resize((W,W),Image.BILINEAR))
        rgb[ys,xs]=a;nor[ys,xs]=b;msk[ys,xs]=c;cov[ys,xs]=1;aoi[ys,xs]=hi[ys,xs]; log('ao')
    rgb=rgb*(.30+.70*np.clip(aoi*1.12,0,1)[...,None])
    msk[...,1]=np.clip(msk[...,1]+.15*(1-aoi)*cov,0,1)
    for im,C in((rgb,3),(nor,3),(msk,4)): m=cov.copy(); L.dilate(fp(im),C,fp(m),W,W,14); 
    fill=(m==0); rgb[fill]=rgb[cov>0].mean(0); nor[fill]=(0,1,0)
    nor/=np.maximum(np.linalg.norm(nor,axis=2,keepdims=True),1e-5)
    return rgb,nor,msk
def save_tex(name,rgb,nor,msk,out,size=None,q=(84,86,80),gain=1.):
    s=np.clip(rgb*gain,0,1); s=np.where(s<=.0031308,s*12.92,1.055*s**(1/2.4)-.055)
    sz=size or rgb.shape[0]
    def w(a,suf,z,qq):
        im=Image.fromarray((np.clip(a,0,1)*255+.5).astype('u1')); 
        if im.width!=z: im=im.resize((z,z),Image.LANCZOS)
        im.save(f'{out}/{name}_{suf}.webp',quality=qq,method=4); log(suf,os.path.getsize(f'{out}/{name}_{suf}.webp')//1024,'KB')
    w(s,'c',sz,q[0]); w(nor*.5+.5,'n',sz,q[1]); w(np.stack([msk[...,0],msk[...,1],np.where(msk[...,3]>.02,.5+.5*msk[...,3],.5*msk[...,2])],-1),'m',sz//2,q[2])
def smooth_weights(v,f,lab,nb,lam,iters=40):
    """hard labels diffused over the welded surface graph"""
    key=np.round(v*20000).astype('i8'); u,inv=np.unique(key,axis=0,return_inverse=True); inv=inv.ravel(); n=len(u)
    W=np.zeros((n,nb)); W[inv,lab]=1; l=np.zeros(n); l[inv]=lam; uv=np.zeros((n,3));uv[inv]=v; g=inv[f]
    i=g[:,[0,1,2]].ravel();j=g[:,[1,2,0]].ravel(); d=1/np.maximum(np.linalg.norm(uv[i]-uv[j],axis=1),1e-3)
    A=sp.coo_matrix((np.r_[d,d],(np.r_[i,j],np.r_[j,i])),shape=(n,n)).tocsr(); A=sp.diags(1/np.maximum(np.asarray(A.sum(1)).ravel(),1e-9))@A
    for _ in range(iters): W=W+(l[:,None])*(A@W-W)
    W=W[inv]; idx=np.argsort(-W,1)[:,:4]; w=np.take_along_axis(W,idx,1); w[w<.02]=0; w/=w.sum(1,keepdims=True)
    q=np.floor(w*255).astype(int); q[:,0]+=255-q.sum(1); idx[q==0]=0
    return idx.astype('u1'),q.astype('u1')
def simplify(v,f,target,err=.05,lock=True):
    f=np.ascontiguousarray(f,'u4').ravel(); d=np.zeros(len(f),'u4'); n=meshoptimizer.simplify(d,f,np.ascontiguousarray(v,'f4'),target_index_count=int(target*3),target_error=err,options=1 if lock else 0); return d[:n].reshape(-1,3)
def vcache(f,nv):
    f=np.ascontiguousarray(f,'u4').ravel(); d=np.zeros_like(f); meshoptimizer.optimize_vertex_cache(d,f,vertex_count=nv); return d
def pack16(a):
    """delta (stride 3 for positions/indices, 2 for uv) + split low/high bytes"""
    a=a.ravel(); st=2 if a.size%3 else 3; d=a.astype('i4').copy(); d[st:]-=a[:-st].astype('i4'); d&=65535; d=((d<<1)^((d>>15)*65535))&65535; return (d&255).astype('u1').tobytes()+(d>>8).astype('u1').tobytes()
def write_bin(path,head,arrays):
    """arrays: name -> ndarray"""
    blob=b''; head=dict(head); head['a']={}
    for k,a in arrays.items():
        while len(blob)%4: blob+=b'\0'
        a=np.ascontiguousarray(a); head['a'][k]=[a.dtype.str[1:],len(blob),int(a.size)]; blob+=pack16(a) if a.dtype.itemsize==2 else a.tobytes()
    j=json.dumps(head,separators=(',',':')).encode(); j+=b' '*((4-len(j)%4)%4)
    import zlib; c=zlib.compressobj(9,zlib.DEFLATED,-15); raw=np.uint32(len(j)).tobytes()+j+blob; open(path,'wb').write(b'GUTZ'+c.compress(raw)+c.flush()); log(path,os.path.getsize(path)//1024,'KB')
def quant(v):
    lo=v.min(0);s=(v.max(0)-lo).max()/65535.; return np.round((v-lo)/s).astype('u2'),[float(x) for x in lo],float(s)

def interleave_note(): pass
