import sys
from sculpt import *
def flip(m):
    n=len(m.P); m.mirrored(0); m.P=m.P[n:]
    for p in m.P:
        if p['type']==100: p['pad']-=n
    return m
def join(ms):
    o=Model()
    for q in ms:
        k=len(o.M); o.M+=q.M; o.begin(); off=len(o.P)
        for p in q.P:
            p=dict(p); p['mat']+=k
            if p['type']==100: p['pad']+=off
            o.P.append(p)
        o.end(k=0)
    return o
if __name__=='__main__':
    k=sys.argv[1]; M=__import__('mon_'+k); m=M.preview(); z=(300,330); t=(1,1,1); c=V(0,-.10,0); g=M.RG
    q=[render(m,V(*e),c,30,z,t) for e in((0,0,-2.3),(1.6,.2,-1.6),(2.3,0,0),(-1.2,.3,1.9))]+[render(m,V(.5,-1.6,-1.3),c+V(0,-.1,0),30,z,t),render(m,V(.45,.35,-1.15),V(0,.05,0),30,z,t),render(m,g.PALM+g.HN*.8-g.HF*.2+g.HS*.2,g.PALM+g.HF*.02,26,z,t),render(m,g.PALM-g.HN*.8+g.HS*.2,g.PALM+g.HF*.02,26,z,t)]
    sheet(q,4,'shots/s_%s.png'%k)
    P,Q=m.pack(); G=np.stack(np.meshgrid(np.linspace(-.35,.35,101),np.linspace(-.54,-.42,81),np.linspace(-.25,.35,91),indexing='ij'),-1).reshape(-1,3).astype('f4'); d=np.zeros(len(G),'f4'); L.evalpts(fp(P),len(P),fp(Q),fp(G),len(G),fp(d),None); print('base y',G[d<0][:,1].min())
