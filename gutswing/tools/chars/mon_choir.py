"""CHOIRMAW: starved to a rack. A long neck, a ribcage that opens sideways like a second mouth, arms like a crane fly. Below the ribs only a torn stump of spine."""
from sculpt import *
from ape_model import Rig,claw
J=dict(head=V(0,.205,-.030),neck2=V(0,.045,.005),neck=V(0,-.125,.060),chest=V(0,-.235,.075),spine=V(0,-.355,.090),hips=V(0,-.425,.085),
 clav=V(.040,-.140,.045),shoulder=V(.190,-.165,.050),elbow=V(.500,-.505,.090),wrist=V(.775,-.890,.005))
RG=Rig(J,dict(i=[(.044,.004,.020),(.098,.012,.027),(.140,.006,.031),(.190,-.022,.032)],m=[(.046,.004,-.004),(.106,.012,-.004),(.152,.006,-.005),(.204,-.024,-.006)],
 r=[(.040,.003,-.027),(.090,.010,-.036),(.128,.004,-.041),(.176,-.022,-.043)],t=[(-.026,-.004,.026),(.004,-.008,.056),(.034,-.014,.074),(.068,-.034,.082)]),1.0,back=V(.75,.62,.05),wp=.070,lift=.027)
N=7
W_=(.100,.124,.137,.140,.134,.118,.094)
ry=lambda i:-.132-.0405*i
rz=lambda i:-.092-.010*min(i,3)+.013*max(0,i-4)
HINGE=V(.100,-.25,.085); HINGE2=V(.135,-.25,-.045); JAW=V(0,.185,-.035)
def mats(m):
    m.mat('skin',(.46,.405,.315),rough=.40,wr=1.35); m.mat('skinD',(.235,.150,.125),rough=.40,wr=1.3)
    m.mat('hair',(.045,.036,.032),rough=.6,fur=1,flow=(0,-1,.2),ls=1.2); m.mat('fur',(.42,.36,.28),rough=.42,wr=1.2)
    m.mat('bone',(.52,.42,.27),rough=.36,wr=.45); m.mat('tooth',(.62,.50,.30),rough=.16,wr=.15); m.mat('nail',(.055,.042,.034),rough=.22,wr=.2)
    m.mat('gum',(.150,.020,.022),rough=.16,flesh=.8,wr=.5); m.mat('flesh',(.22,.018,.020),rough=.18,flesh=1,wr=1); m.mat('maw',(.075,.006,.010),rough=.2,flesh=1,wr=1); m.mat('meat',(.17,.014,.016),rough=.22,flesh=1,wr=1)
    m.mat('organ',(.25,.040,.055),rough=.14,flesh=1,wr=.7); m.mat('dark',(.02,.008,.008),rough=.5); m.mat('eye',(.95,.80,.45),rough=.04,glow=1)
    m.mat('bruise',(.160,.085,.095),rough=.40,wr=1.2); m.mat('lip',(.22,.035,.035),rough=.25,flesh=.4,wr=.8)
    m.mat('fat',(.45,.30,.15),rough=.3,flesh=.7,wr=.5); m.mat('sinew',(.50,.31,.25),rough=.28,flesh=.7,wr=.4); m.mat('gorebone',(.28,.05,.032),rough=.24,flesh=.8,wr=.5); m.mat('rim',(.17,.02,.018),rough=.28,flesh=.9,wr=1)
def limb(m,pts,rs,mt,k=.03):
    for a,b,r0,r1 in zip(pts[:-1],pts[1:],rs[:-1],rs[1:]): m.cone(a,b,r0,r1,mt,k=k)
def neck(m):
    Nk,N2,Hd=J['neck'],J['neck2'],J['head']
    limb(m,[Nk+V(0,-.06,.02),Nk+V(0,.01,0),N2,Hd+V(0,-.035,.065)],[.078,.056,.043,.046],'skin',.04)
    for s in(1,-1):
        m.tube(V(s*.062,-.150,-.005),V(s*.060,.02,-.030),V(s*.044,.165,.000),.010,.012,.009,'skin',k=.014); m.tube(V(s*.016,-.150,-.035),V(s*.018,.00,-.055),V(s*.016,.150,-.030),.009,.0105,.007,'skin',k=.012)
    for i in range(4): t=(i+.3)/4; m.ell(Nk*(1-t)+(Hd+V(0,-.02,.06))*t+V(0,.02,.052-.012*t),(.013,.021,.020),'skin',k=.020)
    m.tube(V(0,-.150,.004),V(0,.03,-.034),V(0,.170,.000),.036,.031,.030,'skinD',k=.014)
    for i in range(7): t=(i+.5)/7; q=V(0,-.150,.004)*(1-t)**2+V(0,.03,-.034)*2*t*(1-t)+V(0,.170,0)*t*t; m.torus(q,.0315,.0052,'skin',k=.007,R=basis(x=V(1,0,0),y=V(0,1,-.18+.3*t)))   # wind-pipe rings
def headm(m):
    s1=len(m.P); h=lambda *a:J['head']+V(*a)
    m.ell(h(0,.050,.035),(.082,.092,.122),'skin',k=.03); m.ell(h(0,.010,-.095),(.052,.050,.100),'skin',k=.035); m.ell(h(0,.112,.050),(.018,.048,.11),'skin',k=.040)
    for s in(1,-1):
        m.tube(h(0,.052,-.122),h(s*.040,.088,-.138),h(s*.096,.072,-.030),.0115,.0165,.0135,'skin',k=.014); m.ell(h(s*.046,.086,-.055),(.034,.030,.050),'skin',k=.03)
        m.tube(h(s*.030,-.010,-.140),h(s*.084,-.006,-.085),h(s*.088,.020,.02),.010,.018,.012,'skin',k=.018)
        m.ell(h(s*.066,-.028,-.030),(.024,.050,.055),'skinD',k=.018,op='s')
        m.ell(h(s*.040,.036,-.122),(.0265,.0200,.042),'dark',k=.010,op='s',mk=2)
        m.ell(h(s*.010,-.004,-.190),(.0065,.013,.020),'dark',k=.006,op='s',R=euler(0,0,s*18))
        m.ell(h(s*.040,.036,-.104),.0125,'eye',k=0)
        m.ell(h(s*.086,.035,.040),(.010,.032,.020),'skinD',k=.014)
        for j in range(3): m.tube(h(s*(.018+.012*j),.012-.004*j,-.165+.022*j),h(s*(.030+.012*j),-.002,-.170+.022*j),h(s*(.036+.010*j),-.022,-.160+.026*j),.0015,.0028,.0015,'skinD',k=.007,op='s')
    m.tube(h(-.054,-.030,-.030),h(0,-.022,-.262),h(.054,-.030,-.030),.008,.0095,.008,'gum',k=.012)
    n=15
    for i in range(n):
        t=i/(n-1); s=1-t; q=h(-.054,-.032,-.030)*s*s+h(0,-.024,-.266)*2*s*t+h(.054,-.032,-.030)*t*t; L_=.028+.014*(i%3==1)+.026*(i in(4,10)); m.cone(q,q+V((t-.5)*.006,-L_,-.004),.0092,.0018,'tooth',k=.0015)
    m.scale(s1,J['head'],.94)
def jaw():
    m=Model(); mats(m); h=lambda *a:J['head']+V(*a); m.begin()
    for s in(1,-1): m.tube(h(s*.070,.005,.000),h(s*.066,-.085,-.020),h(s*.045,-.092,-.090),.016,.017,.015,'skin',k=.02)
    m.tube(h(-.050,-.090,-.075),h(0,-.100,-.262),h(.050,-.090,-.075),.012,.016,.012,'skin',k=.02); m.ell(h(0,-.110,-.155),(.026,.022,.026),'skin',k=.02)
    m.ell(h(0,-.088,-.080),(.040,.012,.065),'gum',k=.014); m.ell(h(0,-.074,-.095),(.022,.012,.060),'organ',k=.008)
    m.tube(h(-.049,-.080,-.062),h(0,-.084,-.250),h(.049,-.080,-.062),.007,.009,.007,'gum',k=.008); m.end(k=0); n=13
    for i in range(n):
        t=i/(n-1); s=1-t; q=h(-.049,-.076,-.060)*s*s+h(0,-.080,-.254)*2*s*t+h(.049,-.076,-.060)*t*t; L_=.024+.018*(i%3==0); m.cone(q,q+V(0,L_,-.002),.0084,.0020,'tooth',k=.0015)
    m.scale(0,J['head'],.94); return m
def torso(m,cap=False):
    m.begin()
    m.ell((0,-.245,.080),(.142,.170,.112),'skin',k=.05); m.ell((0,-.140,.050),(.150,.055,.080),'skin',k=.04); m.ell((0,-.165,.150),(.120,.095,.065),'skin',k=.05)   # rack, yoke, hump
    m.cone((0,-.360,.090),(0,-.418,.086),.084,.052,'skin',k=.040)
    for s in(1,-1):
        m.ell((s*.086,-.215,.170),(.056,.082,.022),'skin',k=.024,R=euler(0,s*14,s*-8)); m.tube((s*.024,-.155,.182),(s*.08,-.145,.196),(s*.160,-.150,.105),.010,.013,.011,'skin',k=.016)   # shoulder blades through the hide
        m.tube((s*.015,-.128,-.030),(s*.10,-.105,-.030),(s*.19,-.140,.030),.0115,.0125,.0115,'skin',k=.016)
        m.cone((s*.03,-.105,.05),(s*.17,-.155,.05),.040,.034,'skin',k=.034)
        for i in range(5): y=-.20-.040*i; w=.140-.010*max(0,i-1); m.tube((s*(w-.018),y+.020,.120),(s*(w-.045),y+.030,.185),(s*.018,y+.035,.180),.0085,.0095,.0075,'skin',k=.014)     # back ribs
    for i in range(9):
        y=-.095-.037*i; z=.192-.0024*(i-2.5)**2; m.ell((0,y,z),(.0125,.0165,.020),'skin',k=.012)     # spine ridge
    m.ell((0,-.255,-.050),(.120,.150,.130),'maw',k=.014,op='s',mk=2.2)     # the second mouth
    m.end(k=0)
    m.ell((0,-.255,.020),(.100,.130,.046),'flesh',k=.010)
    for i in range(6): m.tube((-.092,-.150-.040*i,.004),(0,-.158-.040*i,-.024),(.092,-.150-.040*i,.004),.0095,.012,.0095,'flesh',k=.013)
    m.ell((.016,-.205,-.036),(.042,.048,.034),'organ',k=.011,R=euler(0,0,25)); m.tube((.018,-.178,-.040),(.045,-.140,-.03),(-.018,-.120,-.01),.0115,.010,.0105,'organ',k=.010)
    m.tube((-.045,-.270,-.016),(-.03,-.320,-.055),(.045,-.330,-.016),.0145,.018,.014,'organ',k=.011); m.tube((-.05,-.315,-.016),(.01,-.365,-.055),(.05,-.360,-.008),.013,.016,.013,'organ',k=.011)
    for i in range(9): a=(i/8-.5)*2.2; m.cone((.066*np.sin(a),-.245+.085*np.cos(a*1.3)-.01,.0),(.048*np.sin(a),-.245+.062*np.cos(a*1.3)-.01,-.050),.0068,.0014,'tooth',k=.003)
    # torn end: hide flaps, meat, and the last vertebrae
    rng=np.random.RandomState(4); c=V(0,-.405,.086); m.begin(); m.ell(c+V(0,-.012,0),(.050,.030,.046),'meat',k=.012)
    for i in range(12):
        a=i/12*2*np.pi+rng.uniform(-.12,.12); d=V(np.cos(a),0,np.sin(a)*.9); l=.026+.030*rng.rand(); m.tube(c+d*.056+V(0,.030,0),c+d*.060-V(0,.006,0),c+d*rng.uniform(.030,.050)-V(0,.012+l,0),.0165,.0120,.0022,'skin' if i%3 else 'flesh',k=.009)
    for i in range(5): a=i*1.26+.4; d=V(np.cos(a),0,np.sin(a)); m.tube(c+d*.030,c+d*.034-V(0,.030,0),c+d*.020-V(0,.050+.012*rng.rand(),0),.0080,.0050,.0016,('sinew','flesh')[i%2],k=.007)
    m.end(k=.010)
    for i,(y,r) in enumerate(((-.418,.0235),(-.442,.0215),(-.4645,.0180))):
        z=.088-.004*i; m.begin(); m.ell((0,y,z),(r,.0110,r*.92),'bone',k=.004); m.tube((0,y,z+r*.7),(0,y-.004,z+r+.012),(0,y-.012,z+r+.018),.0062,.0050,.0028,'bone',k=.005)
        for s in(1,-1): m.tube((s*r*.7,y,z+.006),(s*(r+.010),y+.002,z+.010),(s*(r+.017-.003*i),y-.006,z+.012),.0060,.0046,.0024,'bone',k=.005)
        m.end(k=.003)
    m.ell((0,-.445,.088),(.045,.030,.045),'gorebone',op='p',k=.018,mk=2.5)
def door():
    """right half of the rib gate: hinged at the flank, meets its twin at a split sternum lined with teeth"""
    m=Model(); mats(m); m.begin()
    for i in range(N): y=ry(i); w=W_[i]; m.tube((w-.014,y+.018,.088),(w+.066,y-.002,-.084),(.018,y-.024,rz(i)),.0122,.0122,.0104,'bone',k=.0035)
    for i in range(N-1):
        y=(ry(i)+ry(i+1))/2; w=(W_[i]+W_[i+1])/2
        m.tube((w-.018,y+.015,.094),(w+.052,y+.003,-.044),(.082-.020*(i%2),y-.016,-.086),.028,.021,.0035,'skin',k=.018); m.tube((w-.024,y+.010,.062),(w+.030,y-.002,-.052),(.050+.016*(i%3),y-.018,-.088),.0115,.0100,.0025,'flesh',k=.008)
    m.ell((.125,-.262,.070),(.108,.20,.100),'skin',op='p',k=.018,mk=2.5)
    pts=[(.018,ry(i)-.024,rz(i)) for i in range(N)]
    for a,b in zip(pts[:-1],pts[1:]): m.cone(a,b,.0100,.0100,'gum',k=.008)
    m.end(k=0); rng=np.random.RandomState(5); n=15
    for r in range(2):
        for i in range(n):
            t=(i+.5*r)/(n-.5)*(N-1); j=min(int(t),N-2); q=V(*pts[j])*(1-(t-j))+V(*pts[j+1])*(t-j); L_=.026+.014*rng.rand()+(.020 if (i*7)%5==0 else 0)
            m.cone(q+V(-.003,0,-.006+.014*r),q+V(-.007-L_*(.55 if r==0 else .9),rng.uniform(-.005,.005),-.020*(1-r)+.026*r-.008),.0076,.0011,'tooth',k=.002)
    for i in range(N):
        y=ry(i); w=W_[i]
        for t,l in((.45,.022),(.62,.025),(.78,.020)): s=1-t; q=V(w-.014,y+.018,.088)*s*s+V(w+.066,y-.002,-.084)*2*s*t+V(.018,y-.024,rz(i))*t*t; m.cone(q,q+nrm(V(-.6,-.12,.75))*l,.0052,.0011,'tooth',k=.003)
    return m
def arm(m):
    g=RG; S,E,W,U,A=g.S,g.E,g.W,g.U,g.A; o=nrm(np.cross(U,V(0,0,-1))); o*=np.sign(o[1]); fw=V(0,0,-1.); L1,L2=g.LU,g.LA
    m.begin()
    m.ell(S+U*.02+o*.005,(.047,.070,.050),'skin',k=.025,R=basis(y=U,x=o)); m.cone(S,E,.037,.027,'skin',k=.025)
    m.ell(S+U*L1*.38+fw*.012,(.026,.125,.029),'skin',k=.025,R=basis(y=U,x=o)); m.ell(S+U*L1*.42-fw*.018,(.024,.135,.024),'skin',k=.025,R=basis(y=U,x=o))
    m.ell(E-fw*.014,(.030,.040,.034),'skin',k=.018,R=basis(y=U,x=o)); m.ell(E+o*.020,(.018,.028,.022),'skin',k=.014); m.ell(E-o*.014+fw*.010,(.016,.026,.018),'skin',k=.014)
    m.cone(E,W,.030,.0205,'skin',k=.025); m.ell(E+A*L2*.30+o*.010,(.027,.125,.031),'skin',k=.025,R=basis(y=A,x=o))
    for s in(1,-1): m.tube(E+A*.08+fw*s*.015,E+A*.36+fw*s*.020+o*.010,W+fw*s*.011+o*.005,.0080,.0070,.0070,'skin',k=.010)
    for s in(-.9,0,.9): m.tube(E+A*L2*.55+g.HN*.016+g.HS*s*.010,E+A*L2*.85+g.HN*.018+g.HS*s*.012,W+g.HF*.02+g.HN*.018+g.HS*s*.016,.0035,.0042,.0040,'skin',k=.006)
    m.end(k=.04)
def hand(m):
    g=RG; H=g.H; B=basis(y=g.HF,x=g.HN); m.begin()
    m.ell(H(-.004,.001,0),(.0195,.062,.039),'skinD',k=.02,R=B); m.cone(g.W-g.HF*.02,g.W+g.HF*.03,.0215,.0225,'skin',k=.02)
    m.ell(H(.026,-.008,.006),(.0145,.026,.036),'skinD',k=.012,R=B); m.cone(H(-.045,-.006,.012),H(-.012,-.010,.034),.0165,.0150,'skinD',k=.012); m.ell(H(-.028,-.008,-.016),(.0145,.030,.018),'skinD',k=.012,R=B)
    for k,p in g.FJ.items():
        r=(.0135,.0118,.0102) if k!='t' else (.0140,.0122,.0105); p=[np.array(q) for q in p]; d3=nrm(p[3]-p[2]); m.begin()
        m.cone(p[0],p[1],r[0],r[1],'skinD',k=.008); m.cone(p[1],p[2],r[1],r[2],'skinD',k=.005)
        if k!='t': m.tube(H(-.030,.012,np.dot(p[0]-g.PALM,g.HS)*.5),H(.01,.018,np.dot(p[0]-g.PALM,g.HS)*.9),p[0]+g.HN*.010,.0040,.0046,.0044,'skinD',k=.007)
        for j in range(3): m.ell(p[j]+g.HN*(.004 if j else .006),(.0142 if j==0 else .0132)*(1 if j<2 else .92),'skinD',k=.007)
        for j in(1,2): 
            for q in(-.004,.004): m.torus(p[j]+nrm(p[j]-p[j-1])*q,r[j]*1.10,.0008,'skinD',k=.004,op='s',R=basis(y=nrm(p[j]-p[j-1]),x=g.HN))
        m.tube(p[2]+d3*.004,p[2]+d3*.032+g.HN*.012,p[3],.0112,.0092,.0009,'nail',k=.004); m.end(k=.011)
    m.end(k=.020)
def hair(m,cap=False):
    """a matted mane: what is left of the ape it was"""
    rng=np.random.RandomState(2)
    def lock(b,e,r,sag=V(0,.014,.03)): m.tube(b,b*.6+e*.4+sag,e,r,r*.78,.0015,m.flow('hair',nrm(e-b)),k=.012)
    C=V(0,-.165,.170); Nb=V(0,-.085,.095); Hd=J['head']+V(0,.02,.09)
    for i in range(46 if not cap else 20):
        t=rng.rand()**.8 if not cap else .72+.28*rng.rand(); s=rng.choice([-1,1])*rng.rand()**.6; c=Hd*(1-t/.6)+Nb*t/.6 if t<.6 else Nb*(1-(t-.6)/.4)+C*((t-.6)/.4)
        r=.050+.055*t; b=c+V(s*r,.030*(1-abs(s))+.010,.020+.022*t); l=.10+.13*rng.rand(); lock(b,b+V(s*.04,-l,.035+.03*rng.rand()),.0165,V(s*.02,.014,.035))
    for sd in(1,-1):
        f=lambda p:p*V(sd,1,1)
        for i in range(10): a=rng.uniform(-1.4,1.4); b=f(J['shoulder']+V(.012+.022*np.cos(a),.036,.012+.044*np.sin(a))); lock(b,b+f(V(.07+.04*rng.rand(),-.11-.10*rng.rand(),.05*np.sin(a))),.0165,f(V(.035,.008,0)))
        if cap: continue
        for i in range(11): t=.04+.036*i; q=J['elbow']+RG.A*t; b=f(q+V(.016,.010,.014)); lock(b,b+f(RG.A*.085+V(.030*rng.rand(),-.035,.040+.03*rng.rand())),.0135,f(V(.008,.008,.014)))
def body(cap=False):
    m=Model(); mats(m); torso(m,cap); s=len(m.P); arm(m); hand(m); m.mirrored(s)
    if not cap: m.begin(); neck(m); headm(m); m.end(k=.030)
    else: m.ell((0,-.135,.060),(.085,.030,.070),'skin',k=.04)
    m.begin(); hair(m,cap); m.end(k=.010)
    for s in(1,-1): m.ell((s*.16,-.150,.05),(.06,.04,.06),'bruise',op='p',k=.03)
    m.ell((0,-.255,-.075),(.126,.156,.115),'lip',op='p',k=.010,mk=3); return m
def clawm(): m=Model(); mats(m); claw(m,RG,.80,'skin',.62); return m
def spec():
    from build_char import Spec,segd
    sp=Spec(); sp.name='choir'; sp.rg=RG; sp.W=2048; sp.q=(76,54,70); sp.full=body; sp.cap=lambda:body(True); sp.claw=clawm; sp.tris=8800; sp.captris=5000; sp.lod1=9000; sp.clawtris=1700
    sp.lo=(0,-1.12,-.34); sp.hi=(1.10,.40,.40); sp.caplo=(0,-.52,-.25); sp.caphi=(.60,-.06,.34); sp.clawlo=(.22,-1.15,-.25); sp.clawhi=(1.10,-.16,.26); sp.h=.0026; sp.ybands=(.115,-.110,-.300,-.395); sp.armx=.175; sp.flank=(.20,-.30); sp.armr=.12; sp.fingr=.030; sp.clavx=.075; sp.bow=.05; sp.handw=5
    def tl(p,lab,B): lab=np.where((p[:,1]>-.03)&(p[:,1]<.12),B['neck2'],lab); return np.where((p[:,1]>.10),B['head'],lab)
    sp.torsolab=tl
    def dens(p,w): w[(p[:,1]>.12)&(p[:,2]<.0)]=4.5; w[(p[:,1]>-.40)&(p[:,1]<-.11)&(p[:,2]<.0)&(p[:,0]<.14)]=1.2; w[p[:,1]<-.385]=np.where(p[p[:,1]<-.385,0]<.1,3.,1.); return w
    ey=J['head']+V(.040,.036,-.112)*.94
    sp.dens2=lambda v,w:np.where(np.linalg.norm(np.abs(v)*[1,0,0]+v*[0,1,1]-ey,axis=1)<.018,30,w)
    sp.dens=dens; sp.face=lambda p:(p[:,1]>.10)&(p[:,2]<.05); sp.headsel=lambda c:(c[:,1]>-.10)&(c[:,0]<.10); sp.keep=lambda c:(c[:,1]>.12)&(c[:,2]<.0)
    sp.blood=lambda p:np.where((p[:,1]<-.40)&(p[:,0]<.1),.9,0)
    def dl(v,B,sg): s='R' if sg>0 else 'L'; return np.where(v[:,2]<-.030,B['door2'+s],B['door'+s])
    sp.rigid=[dict(name='jaw',model=jaw(),lo=(0,.02,-.32),hi=(.12,.28,.03),tris=900,half=True,group='head',d=1.5,label=lambda v,B,sg:np.full(len(v),B['jaw'])),
      dict(name='door',model=door(),lo=(-.09,-.44,-.20),hi=(.24,-.08,.16),h=.0022,tris=2250,mirror=True,group='ext',d=1.25,lam=.4,label=dl)]
    sp.extra=[dict(bone='jaw',parent='head',at=JAW,axis=(1,0,0),ang=-.68,idle=.03,shiver=.04),
      *[dict(bone=b+s,parent=p+(s if p=='door' else ''),at=h*[g,1,1],axis=(0,1,0),ang=-g*a,idle=.02*g,ph=1.,shiver=.05*g) for s,g in(('R',1),('L',-1)) for b,p,h,a in(('door','chest',HINGE,1.30),('door2','door',HINGE2,.55))]]
    sp.extra+= [dict(bone='neck2',parent='-',at=J['neck2'],kind='mid')]
    sp.head=dict(pivot=[0,float(J['head'][1]),float(J['head'][2])]); return sp
def preview():
    from monster_prev import join,flip; return join([body(),jaw(),door(),flip(door())])
