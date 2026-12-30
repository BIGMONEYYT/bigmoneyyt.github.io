"""KNUCKLEWRIGHT: a back like a boulder field, a head too small for it, and fists that kept healing until they set."""
from sculpt import *
from ape_model import Rig,claw
J=dict(head=V(0,-.035,.030),neck=V(0,-.105,.075),chest=V(0,-.215,.110),spine=V(0,-.330,.110),hips=V(0,-.410,.105),
 clav=V(.085,-.165,.085),shoulder=V(.315,-.205,.080),elbow=V(.565,-.480,.105),wrist=V(.775,-.755,.055))
RG=Rig(J,dict(i=[(.082,.030,.066),(.138,.046,.075),(.184,.042,.079),(.238,.020,.077)]),1.16,wp=.114,lift=.009,drop=.034)
JAW=V(0,-.030,-.005); PLATE=V(.055,.02,.250)
def mats(m):
    m.mat('skin',(.165,.128,.104),rough=.72,wr=1.2,crack=.35); m.mat('callus',(.255,.198,.145),rough=.78,wr=.7,crack=1.15); m.mat('face',(.125,.096,.088),rough=.55,wr=1.3)
    m.mat('chest',(.185,.132,.112),rough=.62,wr=1.25,crack=.25)
    m.mat('bone',(.63,.575,.455),rough=.62,wr=.5,crack=.50); m.mat('chalk',(.70,.655,.545),rough=.70,wr=.4,crack=.80); m.mat('dirt',(.150,.112,.075),rough=.88,wr=1.1,crack=.4)
    m.mat('hair',(.040,.033,.029),rough=.72,fur=1,flow=(0,-1,.2),ls=1.25); m.mat('fur',(.060,.050,.044),rough=.72,fur=1,flow=(0,-1,.2),ls=1.1)
    m.mat('tooth',(.56,.45,.25),rough=.25,wr=.3); m.mat('gum',(.24,.045,.045),rough=.2,flesh=.7,wr=.4); m.mat('dark',(.015,.008,.008),rough=.6); m.mat('eye',(.95,.26,.04),rough=.05,glow=.9); m.mat('lip',(.17,.080,.070),rough=.4,wr=.8)
    m.mat('flesh',(.34,.035,.028),rough=.22,flesh=1,wr=.9); m.mat('meat',(.21,.018,.02),rough=.25,flesh=1,wr=1); m.mat('fat',(.52,.34,.16),rough=.3,flesh=.7,wr=.5); m.mat('sinew',(.52,.32,.26),rough=.28,flesh=.7,wr=.4); m.mat('gorebone',(.30,.055,.035),rough=.24,flesh=.8,wr=.5); m.mat('rim',(.17,.02,.018),rough=.3,flesh=.9,wr=1)
def torso(m,cap=False):
    hf=lambda *a,**k:m.flow('hair',a,**k); hl=-.115 if cap else 0
    m.begin()
    m.ell((0,-.255,.105),(.262,.185,.185),'skin',k=.06); m.ell((0,-.345,.100),(.215,.138,.165),'skin',k=.05)     # keg of a trunk, rounded underneath
    m.ell((0,-.045+hl*1.1,.235),(.255,.205-.03*bool(cap),.165),'callus',k=.07); m.ell((0,.085+hl*1.7,.270),(.165,.115,.110),'callus',k=.06)                              # the back
    s0=len(m.P)
    m.ell((.195,-.095+hl*.45,.165),(.150,.125,.135),'callus',k=.05); m.cone((.10,-.075+hl*.6,.12),(.31,-.175,.085),.090,.095,'callus',k=.05)        # yoke
    m.ell((.110,-.255,-.050),(.122,.085,.062),'chest',k=.035,R=euler(0,-20,-12)); m.ell((.060,-.370,-.030),(.066,.050,.042),'chest',k=.035)       # pecs like slabs
    m.cone((.255,-.270,.150),(.110,-.420,.120),.092,.045,'skin',k=.045)
    m.tube((0,-.165,-.035),(.12,-.140,-.035),(.27,-.165,.020),.016,.018,.017,'skin',k=.025)
    m.tube((.10,-.325,-.105),(.18,-.335,-.075),(.225,-.310,.00),.005,.007,.004,'dark',k=.022,op='s')
    m.tube((.03,-.12+hl*.4,.40),(.13,-.16+hl*.2,.41),(.24,-.13,.31),.005,.009,.004,'skin',k=.035,op='s'); m.tube((.05,-.25,.33),(.15,-.27,.31),(.24,-.22,.20),.005,.007,.004,'skin',k=.03,op='s')    # folds of hide
    # lumps of old callus, set like cobbles
    rng=np.random.RandomState(11)
    for i in range(11): 
        a=rng.uniform(-.2,1.45); b=rng.uniform(.05,1.2); d=V(np.sin(a)*np.cos(b),np.sin(b)*.9,np.cos(a)*np.cos(b)*.9+.1); p=V(0,-.085+hl,.205)+d*V(.262,.200,.190); r=.030+.024*rng.rand(); m.ell(p,(r*1.15,r*1.1,r*.80),'callus',k=.022,R=basis(y=nrm(np.cross(d,V(0,1,.01))),z=nrm(d)))
    m.mirrored(s0)
    m.tube((0,-.215,-.110),(0,-.29,-.125),(0,-.42,-.070),.005,.008,.004,'dark',k=.022,op='s')
    m.end(k=0)
    # the spine has come through the hide: worn, chalky knobs
    for i in range(6):
        t=i/5; a=np.radians(68-118*t); p=V(0,-.045+hl+(.205+.030*(1-t))*np.sin(a),.225+.180*np.cos(a)); d=nrm(V(0,np.sin(a),np.cos(a))); r=.030-.010*abs(t-.35); x=V(1,0,0)
        m.begin(); m.ell(p-d*.004,(r*1.02,r*.92,r*1.15),'chalk',k=.012,R=basis(x=x,y=np.cross(d,x)*-1)); m.ell(p+d*r*.75,(r*.62,r*.55,r*.75),'chalk',k=.014,R=basis(x=x,y=np.cross(d,x)*-1))
        for s in(1,-1): m.tube(p+x*s*r*.6,p+x*s*r*1.3+d*.006,p+x*s*r*2.0-d*.012,r*.42,r*.34,r*.14,'chalk',k=.010)
        m.end(k=.014,mk=2.4)
    if not cap:
        for s in(1,-1): # sockets under the two shoulder slabs
            m.ell((s*.130,.050,.305),(.080,.074,.052),'meat',k=.012,op='s',R=euler(-34,s*26,0),mk=2)
            m.begin(); m.ell((s*.125,.040,.285),(.078,.070,.040),'flesh',k=.01,R=euler(-34,s*26,0)); [m.tube((s*(.085+.028*i),.085-.008*i,.305),(s*(.10+.028*i),.045,.335-.004*i),(s*(.095+.03*i),-.005,.325-.010*i),.0075,.0065,.0075,'sinew',k=.008) for i in range(3)]; m.end(k=.006)
    # ruff, chest hair, tufts at the shoulders
    rng=np.random.RandomState(3); m.begin()
    def lock(b,e,r,sag,mt=None): m.tube(b,b*.5+e*.5+sag,e,r,r*.8,.003,mt or m.flow('hair',nrm(e-b)),k=.016)
    for sd in(1,-1):
        f=lambda *q:V(q[0]*sd,q[1],q[2])
        if not cap:
            for i in range(10): a=i/9; b=f(.026+.088*np.sin(a*2.6),.078-.225*a,.050-.060*a); lock(b,b+f(.070+.03*rng.rand(),-.085-.05*rng.rand(),-.040+.02*a),.028,f(.034,.018,-.022))
        for i in range(8): b=f(.02+.030*i,-.170-.006*(i%2)*2,-.070+.012*i*(i>3)); lock(b,b+f(.006+.014*rng.rand(),-.080-.055*rng.rand(),-.040+.004*i),.024,f(.0,.004,-.034))
        for i in range(9): a=-1.2+i*.32; b=f(.330+.030*np.cos(a),-.150+.01*np.cos(a*3),.085+.085*np.sin(a)); lock(b,b+f(.085+.02*rng.rand(),-.125-.05*rng.rand(),.040*np.sin(a)),.030,f(.060,.020,0))
        for i in range(8): a=-1.35+i*.40; b=f(.205*np.cos(a),-.375+.012*(i%2),.100+.160*np.sin(a)); lock(b,f(.095*np.cos(a),-.458-.004*(i%2),.100+.078*np.sin(a)),.026,f(.045*np.cos(a),-.024,.040*np.sin(a)),'skin')
    m.end(k=.012)
def head(m):
    """small, sunk between the shoulders, all brow and jaw"""
    s1=len(m.P); m.begin()
    m.ell((0,.050,.045),(.080,.075,.095),'face',k=.03); m.ell((0,.095,.060),(.022,.052,.080),'callus',k=.035); m.ell((0,-.030,.080),(.095,.085,.075),'face',k=.04)
    for s in(1,-1):
        m.tube((0,.050,-.074),(s*.046,.074,-.102),(s*.094,.036,-.014),.024,.031,.022,'callus',k=.016)
        m.ell((s*.066,-.018,-.030),(.026,.024,.032),'face',k=.02); m.ell((s*.076,-.060,.030),(.030,.048,.046),'face',k=.03)
    m.ell((0,.000,-.066),(.030,.030,.034),'face',k=.020); m.ell((0,-.034,-.086),(.068,.034,.058),'face',k=.026); m.ell((0,-.028,-.118),(.046,.024,.032),'face',k=.022)
    for s in(1,-1): m.ell((s*.021,-.006,-.142),(.0205,.0150,.016),'face',k=.011); m.ell((s*.040,-.014,-.126),(.013,.015,.018),'face',k=.012)
    m.tube((-.062,-.056,-.060),(0,-.044,-.200),(.062,-.056,-.060),.008,.0110,.008,'lip',k=.010)
    for s in(1,-1):
        m.ell((s*.0225,-.009,-.156),(.0088,.0066,.012),'dark',k=.005,op='s'); m.ell((s*.037,.020,-.080),(.0205,.0135,.024),'dark',k=.008,op='s',mk=2)
        m.tube((s*.028,-.004,-.098),(s*.056,-.014,-.084),(s*.064,-.046,-.056),.002,.003,.002,'dark',k=.008,op='s'); m.tube((s*.010,.050,-.084),(s*.006,.066,-.088),(s*.012,.080,-.066),.002,.0035,.002,'dark',k=.010,op='s')
    m.ell((0,-.070,-.050),(.044,.026,.058),'dark',k=.008,op='s',mk=2.5)
    m.end(k=0)
    for s in(1,-1):
        m.ell((s*.037,.019,-.072),.0105,'eye',k=0); m.begin(); m.ell((s*.095,.018,.030),(.010,.024,.018),'face',k=.008,R=euler(0,s*-25,0)); m.ell((s*.102,.018,.024),(.007,.015,.010),'dark',k=.005,op='s'); m.end(k=.010)
    for i in range(8): 
        t=i/7; q=V(-.052,-.058,-.062)*(1-t)**2+V(0,-.048,-.190)*2*t*(1-t)+V(.052,-.058,-.062)*t*t; L_=.030 if i in(1,6) else .015; m.cone(q,q+V(0,-L_,0),.0092 if L_>.02 else .0085,.0020 if L_>.02 else .0036,'tooth',k=.0015)
    m.scale(s1,V(0,0,0),1.0)
def jaw():
    m=Model(); mats(m); m.begin()
    for s in(1,-1): m.tube((s*.070,-.030,.010),(s*.078,-.095,.005),(s*.050,-.098,-.055),.024,.027,.021,'face',k=.02)
    m.tube((-.054,-.092,-.050),(0,-.096,-.186),(.054,-.092,-.050),.020,.026,.020,'face',k=.02); m.ell((0,-.108,-.075),(.048,.026,.062),'face',k=.022); m.ell((0,-.112,-.130),(.032,.020,.022),'callus',k=.014)
    m.ell((0,-.088,-.045),(.042,.014,.056),'gum',k=.012); m.ell((0,-.076,-.062),(.026,.012,.058),'flesh',k=.008); m.tube((-.051,-.078,-.050),(0,-.080,-.174),(.051,-.078,-.050),.0085,.0100,.0085,'gum',k=.007)
    for s in(1,-1):
        for i in range(3): b=V(s*(.022+.020*i),-.112+.006*i,-.095+.026*i); m.tube(b,b+V(s*.004,-.022,-.006),b+V(s*.006,-.050-.012*(i%2),.004),.014,.011,.002,m.flow('hair',(s*.1,-1,0)),k=.012)
    m.end(k=0)
    for i in range(8):
        t=i/7; q=V(-.048,-.076,-.052)*(1-t)**2+V(0,-.078,-.174)*2*t*(1-t)+V(.048,-.076,-.052)*t*t; L_=.040 if i in(1,6) else .014; m.cone(q,q+V(0,L_,-.003),.0105 if L_>.03 else .0086,.0018 if L_>.03 else .0036,'tooth',k=.0015)
    return m
def plate():
    """a slab of callus over the shoulder blade; lifts when it is about to strike"""
    m=Model(); mats(m); R=euler(-34,26,0); c=V(.130,.052,.318); m.begin()
    m.ell(c,(.100,.094,.034),'callus',k=.01,R=R)
    rng=np.random.RandomState(8)
    for i in range(7): a=i*.9; q=c+R.T@V(.066*np.cos(a),.060*np.sin(a),.018); r=.030+.012*rng.rand(); m.ell(q,(r*1.1,r,r*.62),'callus',k=.018,R=R)
    m.ell(c+R.T@V(0,.005,.026),(.040,.036,.022),'chalk',k=.012,R=R,mk=2)
    m.end(k=0); m.ell(c+R.T@V(0,0,-.030),(.092,.086,.016),'meat',op='p',k=.010,R=R,mk=2); return m
def arm(m):
    g=RG; S,E,W,U,A=g.S,g.E,g.W,g.U,g.A; fw=V(0,0,-1.); bic=nrm(np.cross(np.cross(U,fw),U)); out=nrm(np.cross(U,fw)); out*=np.sign(out[1]); rng=np.random.RandomState(6)
    m.begin()
    m.ell(S+U*.010+out*.016,(.128,.135,.128),'callus',k=.04,R=basis(y=U,x=out)); m.cone(S+U*.03,E,.098,.074,'skin',k=.04)
    m.ell(S+U*.20+bic*.038,(.058,.110,.055),'skin',k=.03,R=basis(y=U,x=out)); m.ell(S+U*.185-bic*.040,(.062,.130,.058),'skin',k=.03,R=basis(y=U,x=out)); m.ell(E-bic*.034,(.046,.054,.042),'callus',k=.03,R=basis(y=U,x=out))
    m.cone(E,E+A*.15,.078,.092,'skin',k=.035); m.ell(E+A*.13+out*.026,(.074,.135,.080),'skin',k=.03,R=basis(y=A,x=out)); m.ell(E+A*.14-out*.028,(.066,.130,.074),'skin',k=.03,R=basis(y=A,x=out)); m.cone(E+A*.14,W+g.HF*.02,.090,.066,'callus',k=.035)
    for i in range(6): a=i*1.05+.4; q=E+A*(.20+.045*(i%2))+(g.HN*np.cos(a)+g.HS*np.sin(a))*.070; m.ell(q,(.026,.036,.026),'callus',k=.018,R=basis(y=A,x=g.HN))
    for i in range(3): m.torus(W-A*(.012+.032*i),.069+.007*i,.0035,'dark',k=.014,op='s',R=basis(y=A+g.HN*(.12*(i-1)),x=g.HN))
    m.begin()
    for i in range(12):
        t=.02+.020*i; a_=(-1)**i*.022+rng.uniform(-.01,.01); b=E+A*t-g.HS*.058+g.HN*(.010+a_); m.cone(b,b+A*(.085+.03*rng.rand())-g.HS*(.020+.012*rng.rand())+g.HN*a_*.6,.034-.0010*i,.004,m.flow('hair',nrm(A-g.HS*.25)),k=.024)
    for i in range(5): t=.05+.045*i; b=E+A*t+g.HN*.062+g.HS*(-1)**i*.022; m.cone(b,b+A*.095+g.HN*.008,.030,.004,m.flow('hair',nrm(A+g.HN*.06)),k=.022)
    m.end(k=.020); m.end(k=.05)
def hand(m):
    """metacarpals, phalanges and old breaks, fused into one flat-faced maul"""
    g=RG; H=g.H; B=basis(y=g.HF,x=g.HN); rng=np.random.RandomState(12); s0=len(m.P); m.begin()
    m.box(H(.004,.030,.0),(.052,.088,.086),.045,'bone',k=.02,R=B); m.ell(H(-.050,.032,0),(.060,.052,.074),'bone',k=.03,R=B)
    for i,(s,r,f) in enumerate(((-.074,.031,.070),(-.026,.036,.088),(.026,.036,.086),(.072,.032,.068))):
        m.cone(H(-.045,.050,s*.62),H(f-.008,.052,s),.022,r*.82,'chalk',k=.014)                  # metacarpal ridges
        m.ell(H(f,.046,s),(r*1.04,r*.98,r*1.0),'chalk',k=.010,R=B)                               # big knuckles
        m.cone(H(f+.012,.026,s),H(f+.020,-.006,s*1.02),r*.86,r*.80,'bone',k=.010); m.ell(H(f+.018,-.008,s),(r*.72,r*.84,r*.84),'chalk',k=.008,R=B)                         # folded first bones
        m.cone(H(f-.004,-.014,s),H(f-.062,-.012,s*.96),r*.60,r*.52,'bone',k=.010)                  # tucked fingertips: the striking face
    m.ell(H(-.030,-.004,.050),(.030,.052,.036),'bone',k=.016,R=B); m.cone(H(-.040,.004,.072),H(.040,.000,.092),.026,.024,'chalk',k=.012); m.ell(H(.042,.000,.093),(.027,.025,.026),'chalk',k=.010,R=B)      # thumb, welded alongside
    for i in range(8): # spurs where it healed wrong
        a=rng.uniform(-1.3,1.3); f=rng.uniform(-.075,.045); q=H(f,.030+.052*np.cos(a),.088*np.sin(a)); d=nrm(g.HN*np.cos(a)+g.HS*np.sin(a)-g.HF*rng.uniform(.1,.9)); m.cone(q,q+d*(.026+.020*rng.rand()),.0165,.0035,'chalk',k=.012)
    for a,b,c in((H(.05,.082,-.05),H(-.01,.090,-.008),H(-.07,.078,-.030)),(H(.03,.082,.056),H(-.02,.082,.046),H(-.045,.060,.076)),(H(.01,.070,-.080),H(-.02,.040,-.092),H(-.015,.0,-.085))): m.tube(a,b,c,.0025,.0050,.0020,'dark',k=.010,op='s')   # healed fractures
    m.end(k=0)
    m.begin()
    for i in range(12): # hide that split and hardened round the bone
        a=i/12*2*np.pi+rng.uniform(-.1,.1); d=g.HN*np.cos(a)*.82+g.HS*np.sin(a); b=H(-.082,.038,0)+d*.048; m.tube(b,b+g.HF*.030+d*.014,b+g.HF*(.042+.030*rng.rand())+d*.014,.022,.015,.004,'callus',k=.012)
    m.end(k=.012,mk=2)
    P0=[np.array(q) for q in g.FING['i']]; m.begin()      # one finger never set. it points
    m.ell(P0[0],.0235,'chalk',k=.008); m.cone(P0[0],P0[1],.0165,.0145,'bone',k=.008); m.ell(P0[1],.0180,'chalk',k=.008); m.cone(P0[1],P0[2],.0140,.0125,'bone',k=.008); m.ell(P0[2],.0155,'chalk',k=.008); m.tube(P0[2],P0[2]*.45+P0[3]*.55+g.HN*.012,P0[3],.0125,.0105,.0012,'chalk',k=.006); m.end(k=.006)
    m.ell(H(.060,-.045,0),(.022,.10,.11),'dirt',op='p',k=.022,R=B,mk=2.2); m.ell(H(-.03,-.040,0),(.018,.08,.09),'dirt',op='p',k=.02,R=B,mk=2.2); m.ell(H(-.085,.03,0),(.09,.030,.09),'dirt',op='p',k=.022,R=B,mk=2.4); m.scale(s0,g.PALM,g.k)
def body(cap=False):
    m=Model(); mats(m); torso(m,cap); s=len(m.P); arm(m); hand(m); m.mirrored(s)
    if not cap: m.begin(); head(m); m.end(k=.022)
    else: m.ell((0,-.175,.060),(.17,.055,.13),'skin',k=.05)
    m.ell((0,-.47,.10),(.20,.055,.16),'dirt',op='p',k=.03,mk=2.4); return m
def clawm(): m=Model(); mats(m); claw(m,RG,.98,'skin',1.35); return m
def spec():
    from build_char import Spec
    sp=Spec(); sp.name='knuckle'; sp.rg=RG; sp.W=2048; sp.q=(74,54,68); sp.full=body; sp.cap=lambda:body(True); sp.claw=clawm; sp.tris=9600; sp.captris=5000; sp.lod1=9000; sp.clawtris=1700
    sp.lo=(0,-1.12,-.30); sp.hi=(1.12,.30,.52); sp.caplo=(0,-.52,-.28); sp.caphi=(.72,.02,.50); sp.clawlo=(.33,-1.10,-.25); sp.clawhi=(1.12,-.20,.32); sp.h=.0028; sp.ybands=(-.02,-.10,-.290,-.375); sp.bow=.0; sp.armx=.300; sp.flank=(.325,-.30); sp.armr=.205; sp.clavx=.16; sp.handw=3.; sp.fingr=.032
    def tl(p,lab,B): lab=np.where(p[:,2]>.135,np.where(p[:,1]>-.29,B['chest'],lab),lab); return np.where((p[:,2]<=.135)&(p[:,1]>-.085)&(p[:,0]<.125),B['head'],np.where((p[:,2]<=.135)&(p[:,1]>-.125)&(p[:,0]<.125),B['neck'],np.where((lab==B['head'])|(lab==B['neck']),B['chest'],lab)))
    sp.torsolab=tl
    hd=lambda p:(p[:,1]>-.115)&(p[:,2]<.085)&(p[:,0]<.125)
    def dens(p,w): w[:]=1.; w[hd(p)&(p[:,2]<.02)]=5; w[(p[:,2]>.15)]=1.25; return w
    sp.dens2=lambda v,w:np.where(np.linalg.norm(np.abs(v)*[1,0,0]+v*[0,1,1]-V(.037,.019,-.078),axis=1)<.017,30,w)
    sp.dens=dens; sp.face=lambda p:hd(p); sp.headsel=hd; sp.keep=lambda c:hd(c)&(c[:,2]<.02); sp.faced=1.7; sp.headmat=1.0
    sp.rigid=[dict(name='jaw',model=jaw(),lo=(0,-.20,-.20),hi=(.13,.02,.06),tris=700,half=True,group='head',d=1.6,label=lambda v,B,sg:np.full(len(v),B['jaw'])),
      dict(name='plate',model=plate(),lo=(-.02,-.10,.18),hi=(.28,.20,.44),tris=650,mirror=True,group='head',d=1.0,label=lambda v,B,sg:np.full(len(v),B['plate'+('R' if sg>0 else 'L')]))]
    sp.extra=[dict(bone='jaw',parent='head',at=JAW,axis=(1,0,0),ang=-.62,idle=.02,shiver=.05),
      dict(bone='plateR',parent='chest',at=PLATE,axis=(.35,-1,0),ang=.62,idle=.012,shiver=.05),dict(bone='plateL',parent='chest',at=PLATE*[-1,1,1],axis=(.35,1,0),ang=.62,idle=.012,shiver=.05)]
    return sp
def preview():
    from monster_prev import join,flip; return join([body(),jaw(),plate(),flip(plate())])
