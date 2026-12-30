"""TALLOW: a silverback rendered down for candles. The fat never set, the wick never went out."""
from sculpt import *
from ape_model import Rig,claw
J=dict(head=V(0,-.055,.040),neck=V(0,-.165,.080),chest=V(0,-.270,.090),spine=V(0,-.355,.085),hips=V(0,-.415,.080),
 clav=V(.060,-.215,.050),shoulder=V(.262,-.250,.062),elbow=V(.505,-.515,.080),wrist=V(.720,-.790,.040))
RG=Rig(J,dict(i=[(.052,.006,.027),(.098,.012,.034),(.134,.004,.038),(.166,-.014,.040)],m=[(.050,.006,-.027),(.096,.012,-.032),(.132,.004,-.035),(.163,-.014,-.036)],
 t=[(-.030,-.010,.036),(.002,-.018,.068),(.034,-.024,.086),(.064,-.030,.094)]),.97,wp=.088,lift=.017)
OFF=V(0,.012,-.030); JAW=V(0,-.040,-.010)+OFF; WICK=V(0,.165,.050)+OFF
FL=(0,-1,0)
def mats(m):
    m.mat('char',(.034,.029,.027),rough=.62,wr=.9,glow=.85,crack=.75); m.mat('coal',(.030,.026,.024),rough=.70,wr=1.,crack=.6)
    m.mat('wax',(.66,.535,.345),hide=1,rough=.30,wr=.10,crack=-1.,flow=FL); m.mat('waxl',(.76,.645,.455),hide=1,rough=.24,wr=.06,crack=-.7,flow=FL); m.mat('waxd',(.47,.325,.165),hide=.8,rough=.34,wr=.35,crack=-1.1,flow=FL)
    m.mat('soot',(.120,.085,.060),hide=.25,rough=.6,wr=.7,crack=-.8,flow=FL); m.mat('hair',(.10,.085,.070),hide=.1,rough=.55,fur=1,flow=FL,ls=1.1)
    m.mat('dark',(.012,.007,.005),rough=.6); m.mat('eye',(1.,.52,.10),rough=.1,glow=1); m.mat('maw',(.85,.20,.025),rough=.3,glow=.55); m.mat('pool',(1.,.62,.22),hide=1,rough=.08,glow=.35)
    m.mat('tooth',(.52,.40,.22),rough=.25,wr=.3); m.mat('gum',(.30,.10,.045),rough=.25,flesh=.5,wr=.3); m.mat('wick',(.022,.017,.015),rough=.8,wr=1.); m.mat('wickhot',(1.,.30,.03),rough=.6,glow=1)
    m.mat('fblue',(.06,.14,.95),rough=.6,glow=.6); m.mat('forange',(1.,.20,.010),rough=.6,glow=.95); m.mat('fyellow',(1.,.44,.045),rough=.6,glow=1); m.mat('fwhite',(1.,.72,.24),rough=.6,glow=1)
    m.mat('fur',(.60,.47,.29),hide=1,rough=.3,crack=-1.,flow=FL); m.mat('flesh',(.42,.11,.045),rough=.22,flesh=.8,wr=.8); m.mat('meat',(.25,.055,.030),rough=.25,flesh=.9,wr=1.); m.mat('fat',(.66,.50,.27),hide=1,rough=.25,crack=-.6,flow=FL); m.mat('sinew',(.60,.40,.24),rough=.28,flesh=.6,wr=.4)
    m.mat('bone',(.56,.45,.30),rough=.45,wr=.45); m.mat('gorebone',(.10,.070,.055),rough=.45,wr=.5); m.mat('rim',(.40,.16,.06),rough=.28,flesh=.7,wr=1.)
def run(m,p,l,r,mt='waxl',out=(0,0,0),k=.012):
    """a drip: hangs straight down and ends in a bead"""
    p=V(*p); e=p+V(*out)-V(0,l,0); c=p+V(*out)*.9-V(0,l*.35,0); m.tube(p,c,e,r,r*.62,r*.50,mt,k=k); m.ell(e,(r*.78,r*1.05,r*.78),mt,k=r*.5)
def skirt(m,y,rx,rz,cz,n,r,l,rng,mt='waxl',a0=0.,arc=2*np.pi,sag=.012):
    """a lip where the wax slumped and set again, with runs under it. x>=0 half only"""
    for i in range(n):
        a=a0+(i+.5)/n*np.pi-np.pi/2; b=a0+(i+1.5)/n*np.pi-np.pi/2; ys=y+sag*np.sin(a*3+y*40); q=V(rx*np.cos(a),ys,cz+rz*np.sin(a)); q2=V(rx*np.cos(b),y+sag*np.sin(b*3+y*40),cz+rz*np.sin(b))
        if q[0]<-.01: continue
        m.cone(q,q2,r*(1+.18*np.sin(i*2.3)),r,mt,k=.017); h=rng.rand(); run(m,q+V(0,-r*.3,0),l*(.35+.9*h*h),r*(.52+.28*rng.rand()),mt,(.006*np.cos(a),0,.006*np.sin(a)),k=.016)
def torso(m,cap=False):
    rng=np.random.RandomState(5); m.begin()
    m.ell((0,-.290,.090),(.222,.165,.170),'wax',k=.05); m.ell((0,-.372,.084),(.200,.110,.158),'wax',k=.05)
    if not cap: m.cone((0,.00,.085),(0,-.21,.105),.105,.150,'wax',k=.07)
    else: m.ell((0,-.225,.100),(.165,.060,.120),'wax',k=.06)
    s0=len(m.P)
    m.cone((.045,-.010,.085) if not cap else (.03,-.215,.10),(.240,-.205,.075),.070 if not cap else .078,.098,'wax',k=.07); m.ell((.110,-.245,.180),(.105,.115,.065),'wax',k=.05)
    m.ell((.092,-.285,-.045),(.108,.074,.058),'wax',k=.035,R=euler(0,-22,-14)); m.ell((.105,-.345,.000),(.118,.055,.100),'wax',k=.030)        # chest sliding over the belly
    m.cone((.215,-.29,.12),(.115,-.42,.10),.078,.045,'wax',k=.04)
    # sheets of wax that slid down over each other and set: hems hang low in front, ride up over the hips, and never line up
    def sheet_(y0,rx,rz,n,r,l,front,side,seed):
        rg=np.random.RandomState(seed); P_=[]
        for i in range(n+1):
            a=i/n*np.pi-np.pi/2; f=max(0.,-np.sin(a)); s_=np.cos(a); P_.append(V(rx*np.cos(a),y0-front*f**2+side*s_**2+.010*np.sin(a*5+seed)+.007*np.sin(a*9+seed*2),.086+rz*np.sin(a)))
        for i in range(n): m.cone(P_[i],P_[i+1],r*(1+.20*np.sin(i*2.3+seed)),r*(1+.20*np.sin((i+1)*2.3+seed)),'wax',k=.018)
        for i in range(n):
            q=(P_[i]*rg.uniform(.3,.7)+P_[i+1]*.5); q=P_[i]+(P_[i+1]-P_[i])*rg.uniform(.1,.9); h=rg.rand(); d=V(q[0],0,q[2]-.086); d=d/np.linalg.norm(d); L_=min(l*(.30+1.0*h*h),q[1]+.448)
            if L_>.012: run(m,q+d*r*.35,L_,r*rg.uniform(.46,.74),'waxl',d*.006,k=.014)
    if not cap: sheet_(-.140,.150,.142,8,.0210,.085,.035,.030,1)
    sheet_(-.235 if not cap else -.245,.226,.176,10,.0240,.105,.055,.020,4); sheet_(-.345,.224,.176,10,.0245,.080,.030,.030,7); sheet_(-.420,.196,.158,9,.0215,.040,-.004,.012,2)
    for i in range(5): a=-1.1+.55*i; m.ell((.080*np.cos(a),-.462+.004*(i%2),.080+.075*np.sin(a)),(.034,.018,.032),'wax',k=.02)   # beads set flat under the base
    m.mirrored(s0)
    m.end(k=0)
    # what the wax could not swallow: matted silver hair down the back, set hard
    m.begin(); rng=np.random.RandomState(21)
    for sd in(1,-1):
        for i in range(9): x=.022+.024*i; b=V(sd*x,-.190-.004*i+.012*(i%2),.225-.0016*i*i); e=b+V(sd*.012,-.095-.05*rng.rand(),.012-.006*i); m.tube(b,b*.5+e*.5+V(0,0,.020),e,.0165,.0135,.0025,m.flow('hair',nrm(e-b)),k=.012)
    m.end(k=.014)
    m.ell((0,-.485,.08),(.21,.042,.17),'waxd',op='p',k=.030,mk=2.4); m.ell((0,-.335,-.100),(.14,.085,.05),'waxl',op='p',k=.04)
    for s in(1,-1): m.ell((s*.13,-.44,.10),(.10,.045,.14),'waxd',op='p',k=.04,mk=2.5)
def head(m):
    s1=len(m.P); m.begin(); m.ell((0,.040,.045),(.112,.092,.124),'wax',k=.03); m.ell((0,-.010,.110),(.102,.100,.085),'wax',k=.05)
    m.ell((0,-.018,-.075),(.056,.050,.066),'wax',k=.035); m.ell((0,-.050,-.108),(.066,.032,.052),'wax',k=.028)
    for s in(1,-1):
        m.tube((0,.044,-.098),(s*.050,.076,-.118),(s*.104,.046,-.040),.024,.032,.023,'wax',k=.020)          # brow, sagging outwards
        m.ell((s*.078,-.030,-.050),(.036,.032,.042),'wax',k=.030); m.ell((s*.092,-.070,.000),(.036,.062,.056),'wax',k=.035)
        m.ell((s*.020,-.022,-.142),(.019,.0155,.017),'wax',k=.014)
    # skull boiled open: a cup with a rolled lip
    m.ell((0,.150,.050),(.070,.062,.076),'waxd',k=.022,op='s',mk=2)
    for i in range(11):
        a=i/11*2*np.pi; b=(i+1)/11*2*np.pi; h=lambda u:V(.078*np.sin(u),.118+.011*np.sin(u*2+.6)+.008*np.sin(u*5),.050+.084*np.cos(u)); m.cone(h(a),h(b),.0165+.003*np.sin(a*3),.0165+.003*np.sin(b*3),'waxl',k=.014)
    rng=np.random.RandomState(14)
    for i in range(10): # runs over the lip and down the face
        a=i/10*2*np.pi+.25; q=V(.088*np.sin(a),.112,.050+.096*np.cos(a)); l=(.050,.030,.075,.045,.020,.030,.070,.040,.085,.035)[i]; o=V(.022*np.sin(a),0,.024*np.cos(a)); run(m,q,l,.0125,'waxl',o,k=.014)
    for s in(1,-1):
        m.ell((s*.043,.018,-.112),(.0275,.0225,.040),'dark',k=.012,op='s',mk=2,R=euler(0,0,s*-14)); m.ell((s*.0185,-.026,-.156),(.0080,.0068,.012),'dark',k=.005,op='s')
        m.tube((s*.034,-.010,-.128),(s*.074,-.026,-.106),(s*.074,-.076,-.070),.0025,.004,.0025,'waxd',k=.010,op='s')
    # lids of set wax hanging across the sockets
    run(m,(.050,.052,-.142),.046,.0085,'waxl',(.002,0,.006),k=.010); run(m,(.030,.050,-.140),.024,.0075,'waxl',k=.010); run(m,(-.036,.050,-.141),.022,.0080,'waxl',k=.010); run(m,(-.060,.050,-.128),.034,.0080,'waxl',k=.010)
    m.tube((-.060,-.070,-.070),(0,-.058,-.180),(.060,-.070,-.070),.0095,.0115,.0095,'waxd',k=.010)
    for x,l,r in((-.050,.034,.0075),(-.024,.022,.0068),(.012,.040,.0080),(.040,.026,.0070)): run(m,(x,-.064,-.122+abs(x)*.62),l*.72,r,'waxl',k=.009)
    m.end(k=.030)
    m.ell((0,-.106,-.070),(.050,.040,.076),'maw',k=.012,op='s',mk=2.6); m.ell((0,-.150,-.120),(.085,.060,.060),'soot',k=.020,op='s')   # throat lit from inside, room for the jaw
    for s in(1,-1): m.ell((s*.043,.015,-.098),.0135,'eye',k=0)
    for i in range(8): 
        t=i/7; q=V(-.050,-.072,-.076)*(1-t)**2+V(0,-.062,-.170)*2*t*(1-t)+V(.050,-.072,-.076)*t*t; L_=.034 if i in(1,6) else .015; m.cone(q,q+V(0,-L_,0),.0094 if L_>.02 else .0078,.0020 if L_>.02 else .0030,'tooth',k=.0025)
    # pool and wick
    m.ell((0,.098,.050),(.060,.012,.066),'pool',k=.008); w=WICK-OFF
    m.begin(); m.tube((.004,.092,.052),(-.012,.130,.046),tuple(w),.0100,.0085,.0070,'wick',k=.004)
    for i in range(6): t=i/5; q=V(.004,.092,.052)*(1-t)**2+V(-.012,.130,.046)*2*t*(1-t)+w*t*t; m.torus(q,.0085,.0024,'wick',k=.003,R=euler(18,0,14))
    m.ell(tuple(w+V(0,.002,0)),(.0085,.009,.0085),'wickhot',k=.003); m.end(k=.004)
    m.ell((0,.128,.050),(.110,.026,.115),'soot',op='p',k=.030,mk=3)
    m.ell((0,-.070,-.115),(.060,.018,.060),'soot',op='p',k=.018,mk=3)
    for q in m.P[s1:]:   # carried out in front of the chest
        d=V(0,.012,-.030)
        for n_ in('c','bc'): q[n_]=q[n_]+d
        for o in {1:(0,3),4:(0,3,6)}.get(q['type'],()): q['p'][o:o+3]+=d
def shift(m,d=None):
    d=OFF if d is None else d
    for q in m.P:
        for n_ in('c','bc'): q[n_]=q[n_]+d
        for o in {1:(0,3),4:(0,3,6)}.get(q['type'],()): q['p'][o:o+3]+=d
    return m
def jaw():
    m=Model(); mats(m); m.begin()
    for s in(1,-1): m.tube((s*.078,-.030,.000),(s*.086,-.105,-.005),(s*.056,-.122,-.070),.022,.026,.021,'wax',k=.02)
    m.tube((-.058,-.118,-.062),(0,-.122,-.182),(.058,-.118,-.062),.021,.026,.021,'wax',k=.02); m.ell((0,-.132,-.090),(.050,.024,.055),'wax',k=.022)
    m.ell((0,-.112,-.060),(.046,.012,.058),'maw',k=.010); m.tube((-.054,-.102,-.060),(0,-.104,-.168),(.054,-.102,-.060),.0085,.0100,.0085,'waxd',k=.008)
    for x,z,l,r in((-.048,-.100,.050,.0115),(-.018,-.128,.070,.0130),(.014,-.130,.038,.0110),(.046,-.104,.062,.0120),(-.070,-.050,.034,.0100),(.072,-.046,.044,.0105)): run(m,(x,-.136,z),l,r,'waxl',k=.014)
    m.end(k=0)
    for i in range(8):
        t=i/7; q=V(-.050,-.098,-.064)*(1-t)**2+V(0,-.100,-.160)*2*t*(1-t)+V(.050,-.098,-.064)*t*t; L_=.036 if i in(1,6) else .015; m.cone(q,q+V(0,L_,-.002),.0100 if L_>.03 else .0082,.0018 if L_>.03 else .0032,'tooth',k=.002)
    return shift(m)
def strings():
    m=Model(); mats(m); m.begin()
    for x,z,r in((-.050,-.092,.0050),(-.033,-.112,.0036),(.022,-.122,.0040),(.045,-.098,.0052),(.0585,-.075,.0036)): m.tube((x,-.064,z),(x*.96,-.090,z+.004),(x,-.114,z),r*1.5,r*.55,r*1.5,'waxl',k=.003)
    m.end(k=0); return shift(m)
def flame(k):
    m=Model(); mats(m); w=WICK
    if k==0:
        m.begin(); m.tube(w+V(0,-.018,0),w+V(-.004,.085,0),w+V(.006,.275,.004),.0120,.0470,.0010,'forange',k=.01); m.tube(w+V(.012,.040,0),w+V(.034,.095,-.004),w+V(.022,.150,0),.018,.014,.0008,'forange',k=.02); m.end(k=0)
        m.ell(w+V(0,.066,0),(.050,.062,.050),'fyellow',op='p',k=.030,mk=2.2); m.ell(w+V(0,.040,0),(.050,.030,.050),'fwhite',op='p',k=.022,mk=2); m.ell(w+V(0,-.016,0),(.05,.018,.05),'fblue',op='p',k=.012,mk=2)
    else:
        m.tube(w+V(-.012,.0,.004),w+V(-.040,.050,.008),w+V(-.026,.125,.004),.010,.020,.0008,'forange',k=.01); m.ell(w+V(-.02,.035,0),(.04,.032,.04),'fyellow',op='p',k=.020,mk=2)
    return m
def arm(m):
    g=RG; S,E,W,U,A=g.S,g.E,g.W,g.U,g.A; fw=V(0,0,-1.); bic=nrm(np.cross(np.cross(U,fw),U)); out=nrm(np.cross(U,fw)); out*=np.sign(out[1]); rng=np.random.RandomState(16); fa=lambda mt,d:m.flow(mt,nrm(d))
    wu,wa=fa('wax',U),fa('wax',A); lu,la=fa('waxl',U),fa('waxl',A); m.begin()
    m.ell(S+U*.010+out*.012,(.112,.122,.112),wu,k=.04,R=basis(y=U,x=out)); m.cone(S+U*.03,E,.086,.062,wu,k=.04); m.ell(S+U*.19+bic*.032,(.050,.105,.048),wu,k=.03,R=basis(y=U,x=out)); m.ell(S+U*.18-bic*.034,(.054,.120,.050),wu,k=.03,R=basis(y=U,x=out)); m.ell(E-bic*.028,(.040,.046,.038),wa,k=.03,R=basis(y=U,x=out))
    m.cone(E,E+A*.13,.066,.074,wa,k=.035); m.ell(E+A*.11+out*.018,(.062,.120,.068),wa,k=.03,R=basis(y=A,x=out)); m.ell(E+A*.115-out*.020,(.054,.118,.062),wa,k=.03,R=basis(y=A,x=out)); m.cone(E+A*.13,W-A*.055,.070,.052,wa,k=.03)
    # cuffs of slumped wax round the arm, each with runs towards the hand
    for t0,r,n,l in((.02,.060,7,.055),(.155,.070,7,.060)):
        c=E+A*t0
        for i in range(n): a=i/n*2*np.pi; b=(i+1)/n*2*np.pi; d=out*np.cos(a)+bic*np.sin(a); d2=out*np.cos(b)+bic*np.sin(b); m.cone(c+d*r+A*.010*np.sin(a*2),c+d2*r+A*.010*np.sin(b*2),.0165,.0165,wa,k=.024); q=c+d*(r+.003); L_=l*(.4+.8*rng.rand()); m.tube(q,q+A*L_*.5+d*.004,q+A*L_,.0125,.0085,.0070,la,k=.014)
    c=S+U*.115
    for i in range(8): a=i/8*2*np.pi; b=(i+1)/8*2*np.pi; d=out*np.cos(a)+bic*np.sin(a); d2=out*np.cos(b)+bic*np.sin(b); m.cone(c+d*.080+U*.012*np.sin(a*2),c+d2*.080+U*.012*np.sin(b*2),.019,.019,wu,k=.028); q=c+d*.084; L_=.05+.055*rng.rand(); m.tube(q,q+U*L_*.5+d*.004,q+U*L_,.0145,.0095,.0080,lu,k=.016)
    # long set drips off the outside of the forearm: they hang when the arm is up, sweep when it swings
    for t,l,r in((.03,.075,.0135),(.075,.135,.0145),(.120,.090,.0125),(.165,.125,.0135),(.210,.080,.0120),(.250,.055,.0105)): q=E+A*t-g.HS*.056; e=q-g.HS*l*.62+A*l*.62; m.tube(q,q-g.HS*l*.42+A*l*.12,e,r*1.35,r*.80,r*.60,la,k=.018); m.ell(e,(r*.85,r*1.1,r*.85),la,k=.006,R=basis(y=nrm(A-g.HS),x=g.HN))
    for t,l,r in((.13,.070,.0135),(.19,.115,.0150),(.25,.080,.0130),(.31,.100,.0135)): q=S+U*t-bic*.045-out*.030; d=nrm(-out-bic*.35); e=q+d*l; m.tube(q,q+d*l*.45,e,r*1.6,r*.85,r*.62,fa('waxl',d),k=.022); m.ell(e,(r*.88,r*.88,r*1.12),fa('waxl',d),k=.006,R=basis(y=U,z=d))
    # last cuff: wax stops, the burnt hand begins
    c=W-A*.030; m.cone(W-A*.07,W+g.HF*.012,.043,.0355,'coal',k=.012)
    for i in range(9): a=i/9*2*np.pi; b=(i+1)/9*2*np.pi; d=g.HN*np.cos(a)+g.HS*np.sin(a); d2=g.HN*np.cos(b)+g.HS*np.sin(b); q=c+d*.044+A*.008*np.sin(a*3); m.cone(q,c+d2*.044+A*.008*np.sin(b*3),.0135,.0135,la,k=.016); L_=.018+.040*rng.rand()**1.5; m.tube(q,q+A*L_*.5,q+A*L_-d*.006,.0098,.0070,.0062,la,k=.010)
    m.end(k=.045)
def hand(m):
    """burnt down to char, still hot in the cracks"""
    g=RG; H=g.H; B=basis(y=g.HF,x=g.HN); s0=len(m.P); m.begin()
    m.cone(g.W-g.HF*.012,H(-.045,.001,0),.034,.034,'coal',k=.02); m.box(H(.002,.004,0),(.026,.055,.046),.024,'char',k=.012,R=B)
    m.ell(H(-.030,-.014,-.022),(.020,.034,.022),'char',k=.014,R=B); m.cone(H(-.036,-.012,.022),H(.006,-.018,.047),.022,.019,'char',k=.014)
    for t in(.025,-.025): m.ell(H(.036,-.013,t),(.017,.021,.021),'char',k=.012,R=B); m.ell(H(.050,.015,t*1.08),(.018,.019,.018),'char',k=.010,R=B); m.tube(H(-.04,.020,t*.5),H(.0,.026,t*.9),H(.045,.022,t*1.05),.0045,.0058,.0050,'char',k=.010)
    for k,p in g.FING.items():
        rs=(.0195,.0178,.0160) if k!='t' else (.0212,.0192,.0172); p=[np.array(q) for q in p]; m.begin()
        for j in range(3):
            ax=nrm(p[j+1]-p[j]); 
            if j<2: m.cone(p[j],p[j+1],rs[j],rs[j+1]*.94,'char',k=.004)
            m.ell(p[j]+g.HN*.002,rs[j]*(1.12 if j else 1.02),'char',k=.006)
            if j: m.torus(p[j]+ax*.006,rs[j]*1.03,.0014,'char',k=.004,op='s',R=basis(y=ax,x=g.HN)); m.torus(p[j]-ax*.007,rs[j]*1.05,.0014,'char',k=.004,op='s',R=basis(y=ax,x=g.HN))
        ax=nrm(p[3]-p[2]); m.tube(p[2],p[2]+ax*.020+g.HN*.006,p[3]+ax*.006,rs[2]*.96,rs[2]*.80,.0030,'char',k=.004)     # burnt to a blunt point
        m.end(k=.011 if k!='t' else .016)
    m.end(k=.014); m.scale(s0,g.PALM,g.k)
def body(cap=False):
    m=Model(); mats(m); torso(m,cap); s=len(m.P); arm(m); hand(m); m.mirrored(s)
    if not cap: head(m)
    return m
def clawm(): m=Model(); mats(m); claw(m,RG,.86,'fur',1.18); return m
def spec():
    from build_char import Spec
    sp=Spec(); sp.name='tallow'; sp.rg=RG; sp.W=2048; sp.q=(76,64,72); sp.half=True; sp.full=body; sp.cap=lambda:body(True); sp.claw=clawm; sp.tris=9600; sp.captris=5000; sp.lod1=9000; sp.clawtris=1700
    sp.lo=(0,-1.08,-.30); sp.hi=(1.02,.20,.36); sp.caplo=(0,-.52,-.25); sp.caphi=(.66,-.10,.36); sp.clawlo=(.28,-1.05,-.25); sp.clawhi=(1.05,-.22,.26); sp.h=.0026; sp.ybands=(-.100,-.185,-.315,-.385); sp.armx=.235; sp.flank=(.27,-.33); sp.armr=.185; sp.clavx=.10; sp.handw=5
    hd=lambda p:(p[:,1]>-.120)&(p[:,0]<.135)
    def dens(p,w): w[hd(p)&(p[:,2]<.02)]=3.6; w[hd(p)&(p[:,1]>.07)]=2.4; return w
    sp.dens2=lambda v,w:np.where(np.linalg.norm(np.abs(v)*[1,0,0]+v*[0,1,1]-V(.043,.027,-.137),axis=1)<.019,30,w)
    sp.dens=dens; sp.face=lambda p:hd(p)&(p[:,2]<.10); sp.headsel=hd; sp.keep=lambda c:hd(c)&(c[:,2]<.02); sp.faced=1.5
    one=lambda n:(lambda v,B,sg:np.full(len(v),B[n]))
    sp.rigid=[dict(name='jaw',model=jaw(),lo=(-.13,-.24,-.24),hi=(.13,.00,.05),tris=1500,group='head',d=1.4,label=one('jaw')),
      dict(name='strings',model=strings(),lo=(-.075,-.12,-.18),hi=(.075,-.03,-.07),h=.0016,tris=420,group='head',d=1.2,lam=.5,label=lambda v,B,sg:np.where(v[:,1]>-.078,B['head'],B['jaw'])),
      dict(name='flame',model=flame(0),lo=(-.09,.12,-.07),hi=(.09,.50,.11),tris=520,group='head',d=.8,label=one('flame')),dict(name='flame2',model=flame(1),lo=(-.09,.12,-.07),hi=(.04,.36,.11),tris=180,group='head',d=.8,label=one('flame2'))]
    sp.extra=[dict(bone='jaw',parent='head',at=JAW,axis=(1,0,0),ang=-.80,slide=(0,-.022,-.006),idle=.025,shiver=.03),dict(bone='flame',parent='head',at=WICK,kind='flame',ph=0.),dict(bone='flame2',parent='head',at=WICK,kind='flame',ph=2.1)]
    return sp
def preview():
    from monster_prev import join; return join([body(),jaw(),strings(),flame(0),flame(1)])
