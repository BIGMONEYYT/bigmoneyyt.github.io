from sculpt import *
# CHOIRMAW - ~2.7 m tall when it rears up. origin = ground under the pelvis, facing -Z. Bind: hunched, arms down and out, ribs closed.
J=dict(hips=V(0,1.16,.10),spine=V(0,1.42,.12),chest=V(0,1.72,.08),neck=V(0,2.08,-.02),neck2=V(0,2.26,-.16),head=V(0,2.36,-.30),jaw=V(0,2.335,-.315),
 clav=V(.05,2.02,.02),shoulder=V(.235,1.98,.02),elbow=V(.66,1.40,.10),wrist=V(1.00,.72,-.04),knuckle=V(1.065,.545,-.10),tip=V(1.09,.30,-.17),
 thigh=V(.115,1.12,.08),knee=V(.30,.70,-.22),ankle=V(.27,.20,.06),ball=V(.28,.06,-.12))
RIBN=8
def rib_y(i): return 1.985-.076*i
def rib_w(i): return (.112,.140,.158,.166,.166,.158,.142,.116)[i]
def rib_d(i): return -.150-.012*min(i,4)+.010*max(0,i-5)
def mats(m):
    m.mat('skin',(.43,.375,.285),rough=.42,wr=1.35); m.mat('skinD',(.225,.145,.120),rough=.42,wr=1.3)
    m.mat('hair',(.045,.036,.032),rough=.6,fur=1,flow=(0,-1,.2),ls=1.6)
    m.mat('bone',(.50,.40,.26),rough=.38,wr=.45); m.mat('tooth',(.60,.48,.29),rough=.18,wr=.15); m.mat('nail',(.07,.05,.04),rough=.25,wr=.2)
    m.mat('gum',(.150,.020,.022),rough=.16,flesh=.8,wr=.5); m.mat('flesh',(.20,.016,.018),rough=.18,flesh=1,wr=1); m.mat('maw',(.075,.006,.010),rough=.2,flesh=1,wr=1)
    m.mat('organ',(.25,.040,.055),rough=.14,flesh=1,wr=.7); m.mat('dark',(.02,.008,.008),rough=.5); m.mat('eye',(.95,.80,.45),rough=.04,glow=1); m.mat('pupil',(.01,.005,.005),rough=.05)
    m.mat('bruise',(.150,.085,.095),rough=.42,wr=1.2); m.mat('lip',(.21,.035,.035),rough=.25,flesh=.4,wr=.8)
def limb(m,pts,rs,mt,k=.04):
    for a,b,r0,r1 in zip(pts[:-1],pts[1:],rs[:-1],rs[1:]): m.cone(a,b,r0,r1,mt,k=k)
def headm(m):
    N,N2,Hd=J['neck'],J['neck2'],J['head']; h=lambda *a:Hd+V(*a)
    limb(m,[N+V(0,-.10,.03),N,N2,Hd+V(0,.01,.06)],[.092,.070,.056,.058],'skin',.05)
    for s in(1,-1): # neck cords
        m.tube(V(s*.075,2.00,-.035),V(s*.075,2.20,-.12),V(s*.050,2.325,-.250),.012,.014,.010,'skin',k=.020); m.tube(V(s*.020,1.99,-.075),V(s*.022,2.13,-.16),V(s*.020,2.285,-.250),.011,.012,.008,'skin',k=.018)
    for i in range(5): t=i/4; m.ell(N*(1-t)+N2*t+V(0,.050,.040),(.015,.020,.018),'skin',k=.028)
    # ape skull starved long: heavy brow, pits for eyes, a snout that is all teeth
    m.ell(h(0,.055,.035),(.082,.090,.120),'skin',k=.03); m.ell(h(0,.012,-.095),(.052,.050,.100),'skin',k=.035); m.ell(h(0,.118,.050),(.018,.045,.11),'skin',k=.045)
    for s in(1,-1):
        m.tube(h(0,.066,-.118),h(s*.045,.098,-.128),h(s*.092,.052,-.030),.019,.024,.017,'skin',k=.016)
        m.tube(h(s*.030,-.010,-.140),h(s*.080,-.006,-.085),h(s*.086,.020,.02),.010,.017,.012,'skin',k=.018)
        m.ell(h(s*.066,-.026,-.030),(.024,.050,.055),'skinD',k=.018,op='s')
        m.ell(h(s*.040,.036,-.122),(.0255,.0195,.040),'dark',k=.010,op='s',mk=2)
        m.ell(h(s*.010,-.004,-.190),(.0065,.013,.020),'dark',k=.006,op='s',R=euler(0,0,s*18))
        m.ell(h(s*.040,.036,-.106),.0118,'eye',k=0)
        m.ell(h(s*.086,.035,.040),(.010,.032,.020),'skinD',k=.014)
        for j in range(3): m.tube(h(s*(.018+.012*j),.012-.004*j,-.165+.022*j),h(s*(.030+.012*j),-.002,-.170+.022*j),h(s*(.036+.010*j),-.022,-.160+.026*j),.0015,.0028,.0015,'skinD',k=.007,op='s')   # snarl folds
    m.tube(h(-.054,-.030,-.030),h(0,-.022,-.262),h(.054,-.030,-.030),.008,.0095,.008,'gum',k=.012)
    n=17
    for i in range(n):
        t=i/(n-1); s=1-t; q=h(-.054,-.032,-.030)*s*s+h(0,-.024,-.266)*2*s*t+h(.054,-.032,-.030)*t*t; L_=.026+.014*(i%3==1)+.022*(i in(4,12)); m.cone(q,q+V((t-.5)*.006,-L_,-.004),.0086,.0018,'tooth',k=.0015)
def jaw(m):
    Hd=J['head']; h=lambda *a:Hd+V(*a)
    for s in(1,-1): m.tube(h(s*.070,.005,.000),h(s*.066,-.085,-.020),h(s*.045,-.092,-.090),.016,.017,.015,'skin',k=.02)
    m.tube(h(-.050,-.090,-.075),h(0,-.100,-.262),h(.050,-.090,-.075),.012,.016,.012,'skin',k=.02); m.ell(h(0,-.110,-.155),(.026,.020,.026),'skin',k=.02)
    m.ell(h(0,-.088,-.080),(.040,.012,.065),'gum',k=.014); m.ell(h(0,-.074,-.095),(.022,.012,.060),'organ',k=.008)
    m.tube(h(-.049,-.080,-.062),h(0,-.084,-.250),h(.049,-.080,-.062),.007,.009,.007,'gum',k=.008); n=15
    for i in range(n):
        t=i/(n-1); s=1-t; q=h(-.049,-.076,-.060)*s*s+h(0,-.080,-.254)*2*s*t+h(.049,-.076,-.060)*t*t; L_=.022+.016*(i%3==0); m.cone(q,q+V(0,L_,-.002),.0078,.0020,'tooth',k=.0015)
def torso(m):
    m.begin()
    m.ell((0,1.76,.105),(.175,.290,.135),'skin',k=.06); m.ell((0,1.99,.045),(.185,.080,.095),'skin',k=.05); m.ell((0,1.93,.190),(.150,.150,.090),'skin',k=.06)
    m.cone((0,1.55,.115),(0,1.24,.105),.105,.088,'skin',k=.07); m.ell((0,1.17,.10),(.105,.090,.080),'skin',k=.05)
    for s in(1,-1):
        m.ell((s*.112,1.225,.055),(.022,.095,.050),'skin',k=.028,R=euler(0,s*20,s*-32)); m.tube((s*.05,1.15,.17),(s*.12,1.17,.15),(s*.15,1.25,.05),.012,.016,.012,'skin',k=.022)
        m.ell((s*.105,1.86,.215),(.075,.125,.030),'skin',k=.035,R=euler(0,s*12,s*-8)); m.tube((s*.03,1.955,.235),(s*.10,1.965,.250),(s*.20,1.985,.13),.012,.015,.013,'skin',k=.02)
        m.tube((s*.02,2.02,-.055),(s*.12,2.055,-.055),(s*.23,2.00,.015),.014,.014,.014,'skin',k=.022)
        m.cone((s*.035,2.10,.02),(s*.20,2.00,.03),.045,.040,'skin',k=.04)
    m.tube((-.115,1.225,-.01),(0,1.36,-.06),(.115,1.225,-.01),.010,.014,.010,'skin',k=.03)
    m.ell((0,1.32,-.045),(.105,.115,.055),'skinD',k=.045,op='s')
    for i in range(13):
        y=2.06-.072*i; z=.245-.0013*(i-3)**2*(1 if i<4 else .9); m.ell((0,y,z-.012),(.015,.022,.024),'skin',k=.020)
    m.ell((0,1.735,-.055),(.150,.262,.155),'maw',k=.018,op='s',mk=2.2)     # the second mouth
    m.end(k=0)
    m.ell((0,1.735,.030),(.125,.225,.055),'flesh',k=.012)
    for i in range(7): m.tube((-.115,1.93-.062*i,.005),(0,1.915-.062*i,-.030),(.115,1.93-.062*i,.005),.012,.015,.012,'flesh',k=.018)
    m.ell((.018,1.80,-.045),(.052,.064,.042),'organ',k=.014,R=euler(0,0,25)); m.tube((.02,1.85,-.05),(.05,1.91,-.04),(-.02,1.95,-.01),.014,.012,.013,'organ',k=.012); m.tube((-.05,1.70,-.02),(-.03,1.62,-.07),(.055,1.60,-.02),.018,.022,.017,'organ',k=.014); m.tube((-.06,1.63,-.02),(.01,1.55,-.07),(.06,1.55,-.01),.016,.020,.016,'organ',k=.014)
    for i in range(9):
        a=(i/8-.5)*2.2; m.cone((.080*np.sin(a),1.735+.135*np.cos(a*1.3)-.02,.0),(.060*np.sin(a),1.735+.10*np.cos(a*1.3)-.02,-.060),.0075,.0015,'tooth',k=.003)
def door(m):
    """right half of the ribcage: hinged at the flank, ribs meet at a split sternum lined with teeth"""
    m.begin()
    for i in range(RIBN):
        y=rib_y(i); w=rib_w(i); m.tube((w-.018,y+.030,.110),(w+.082,y-.002,-.130),(.022,y-.040,rib_d(i)),.0150,.0150,.0130,'bone',k=.004)
    for i in range(RIBN-1):
        y=(rib_y(i)+rib_y(i+1))/2; w=(rib_w(i)+rib_w(i+1))/2
        m.tube((w-.024,y+.026,.120),(w+.066,y+.004,-.075),(.100-.025*(i%2),y-.028,-.136),.036,.028,.004,'skin',k=.024)
        m.tube((w-.030,y+.016,.080),(w+.040,y-.004,-.085),(.060+.02*(i%3),y-.030,-.138),.015,.013,.003,'flesh',k=.010)
    m.ell((.15,1.72,.085),(.13,.34,.125),'skin',op='p',k=.022,mk=2.5)   # hide still covers the hinge side
    pts=[(.022,rib_y(i)-.040,rib_d(i)) for i in range(RIBN)]
    for a,b in zip(pts[:-1],pts[1:]): m.cone(a,b,.0125,.0125,'gum',k=.010)
    m.end(k=0)
    rng=np.random.RandomState(5); n=22
    for r in range(2):
        for i in range(n):
            t=(i+.5*r)/(n-.5)*(RIBN-1); j=min(int(t),RIBN-2); q=V(*pts[j])*(1-(t-j))+V(*pts[j+1])*(t-j); L_=.040+.022*rng.rand()+(.026 if (i*7)%5==0 else 0)
            m.cone(q+V(-.004,0,-.008+.018*r),q+V(-.010-L_,rng.uniform(-.006,.006),-.014+.030*r),.0088,.0012,'tooth',k=.002)
    for i in range(RIBN):
        y=rib_y(i); w=rib_w(i)
        for t,l in((.45,.030),(.62,.034),(.78,.028)):
            s=1-t; q=V(w-.018,y+.030,.110)*s*s+V(w+.082,y-.002,-.130)*2*s*t+V(.022,y-.040,rib_d(i))*t*t; m.cone(q,q+nrm(V(-.6,-.12,.75))*l,.0062,.0012,'tooth',k=.003)
def arm(m):
    S,E,W=J['shoulder'],J['elbow'],J['wrist']; U=nrm(E-S);A=nrm(W-E); o=nrm(np.cross(U,V(0,0,-1))); o*=np.sign(o[1]); fw=V(0,0,-1.)
    m.begin()
    m.ell(S+U*.03+o*.006,(.058,.085,.060),'skin',k=.03,R=basis(y=U,x=o)); m.cone(S,E,.046,.034,'skin',k=.03)
    m.ell(S+U*.28+fw*.012,(.030,.16,.034),'skin',k=.03,R=basis(y=U,x=o)); m.ell(S+U*.30-fw*.020,(.028,.17,.028),'skin',k=.03,R=basis(y=U,x=o))
    m.ell(E+fw*-.020,(.036,.046,.040),'skin',k=.022,R=basis(y=U,x=o)); m.ell(E+o*.024,(.022,.032,.026),'skin',k=.018)
    m.cone(E,W,.036,.025,'skin',k=.03); m.ell(E+A*.17+o*.012,(.032,.150,.036),'skin',k=.03,R=basis(y=A,x=o))
    for s in(1,-1): m.tube(E+A*.10+fw*s*.018,E+A*.45+fw*s*.024+o*.012,W+fw*s*.012+o*.006,.009,.008,.008,'skin',k=.014)
    m.end(k=.05)
W_,K_,T_=J['wrist'],J['knuckle'],J['tip']; F_=nrm(K_-W_); N_=nrm(V(.75,.35,-.25)-np.dot(V(.75,.35,-.25),F_)*F_); S_=np.cross(N_,F_)
FG={}
for nm,s,sp,L_ in(('a',.030,.10,1.),('b',-.012,-.04,1.08),('c',-.046,-.20,.92),('t',.045,.70,.72)):
    base=(K_ if nm!='t' else W_+F_*.055)+S_*s; d1=nrm(F_+S_*sp+N_*.12); d2=nrm(F_+S_*sp*.8-N_*.35); d3=nrm(F_+S_*sp*.5-N_*.85); p=[base,base+d1*.115*L_]; p.append(p[1]+d2*.10*L_); p.append(p[2]+d3*.115*L_); FG[nm]=p
def hand(m):
    m.begin(); m.ell((W_+K_)/2,(.026,.105,.048),'skinD',k=.03,R=basis(y=F_,x=N_)); m.cone(W_-F_*.03,W_+F_*.03,.028,.030,'skin',k=.03)
    for nm,p in FG.items():
        r=(.0175,.0150,.0125); s=np.dot(p[0]-W_,S_); d3=nrm(p[3]-p[2])
        m.cone(W_+F_*.02+S_*s*.5,p[0],.018,.0175,'skinD',k=.02); m.cone(p[0],p[1],r[0],r[1],'skinD',k=.012); m.cone(p[1],p[2],r[1],r[2],'skinD',k=.008)
        for j in range(3): m.ell(p[j]+N_*.004,.0195 if j==0 else .0175,'skinD',k=.010)
        m.tube(p[2]-d3*.01,p[2]+d3*.055+N_*.018,p[3],.0135,.0115,.0010,'nail',k=.006)
    m.end(k=.03)
def leg(m):
    T,K,A,B=J['thigh'],J['knee'],J['ankle'],J['ball']; u=nrm(K-T);v_=nrm(A-K); X=V(1,0,0)
    m.begin(); m.cone(T,K,.054,.034,'skin',k=.04); m.ell((T+K)/2+V(.012,.01,-.030),(.036,.18,.040),'skin',k=.035,R=basis(y=u,x=X)); m.ell((T+K)/2+V(0,-.02,.035),(.040,.17,.036),'skin',k=.04,R=basis(y=u,x=X))
    m.ell(K+V(0,0,-.018),(.040,.048,.038),'skin',k=.016); m.cone(K,A,.036,.022,'skin',k=.03); m.ell(K+v_*.15+V(0,0,.028),(.030,.13,.036),'skin',k=.03,R=basis(y=v_,x=X)); m.end(k=.05)
    m.begin(); m.cone(A,B,.027,.026,'skinD',k=.02); m.cone(A,A+V(0,-.02,.06),.024,.014,'skinD',k=.02)
    for x,z,l in((-.05,-.02,.15),(.0,-.04,.18),(.048,-.015,.15)):
        p=B+V(x*.5,0,-.01); q=B+V(x*1.4,.012,z-l*.45); e=B+V(x*1.9,-.050,z-l); m.cone(p,q,.021,.016,'skinD',k=.012); m.tube(q,q*.5+e*.5+V(0,.022,0),e,.0145,.0110,.0012,'nail',k=.007)
    m.end(k=.03)
def hairm(m):
    """rotten ape hide: a matted mane over neck, hump and shoulders, rags on hips and forearms"""
    rng=np.random.RandomState(2); C=V(0,1.86,.22); Nb=J['neck']+V(0,-.05,.07)
    def lock(b,e,r,sag=V(0,.02,.04)): m.tube(b,b*.6+e*.4+sag,e,r,r*.78,.0015,m.flow('hair',nrm(e-b)),k=.016)
    for i in range(60):
        t=rng.rand()**.8; s=rng.choice([-1,1])*rng.rand()**.6; c=J['head']*(1-t/.5)+Nb*t/.5 if t<.5 else Nb*(1-(t-.5)/.5)+C*((t-.5)/.5)
        r=.070+.06*t+(.06 if t>.5 else 0); b=c+V(s*r,.050*(1-abs(s))+.015,.030+.035*t); l=.16+.22*rng.rand(); lock(b,b+V(s*.06,-l,.05+.04*rng.rand()),.022,V(s*.03,.02,.05))
    for sd in(1,-1):
        f=lambda p:p*V(sd,1,1)
        for i in range(12): # shoulder cape
            a=rng.uniform(-1.4,1.4); b=f(J['shoulder']+V(.02+.03*np.cos(a),.050,.02+.055*np.sin(a))); lock(b,b+f(V(.10+.05*rng.rand(),-.17-.15*rng.rand(),.07*np.sin(a))),.021,f(V(.05,.01,0)))
        A=nrm(J['wrist']-J['elbow'])
        for i in range(12): # forearm rags
            t=.02+.040*i; b=f(J['elbow']+A*t+V(.018,.012,.018)); lock(b,b+f(A*.13+V(.045*rng.rand(),-.05,.055+.04*rng.rand())),.017,f(V(.01,.01,.02)))
        for i in range(9): # hip skirt
            a=-1.0+i*.30; b=f(V(.115*np.cos(a)+.012,1.235-.01*(i%2),.075+.095*np.sin(a))); lock(b,b+f(V(.05*np.cos(a),-.22-.13*rng.rand(),.06*np.sin(a))),.021,f(V(.02,.0,.0)))
    for i in range(7): b=V(-.075+.025*i,1.235,-.018+.006*abs(i-3)); lock(b,b+V(0,-.18-.12*rng.rand(),-.02),.019,V(0,0,-.03))
def body():
    m=Model(); mats(m); torso(m); s=len(m.P); arm(m); hand(m); leg(m); m.mirrored(s); m.begin(); headm(m); m.end(k=.04); m.begin(); hairm(m); m.end(k=.012)
    m.ell((0,1.30,-.08),(.12,.17,.10),'bruise',op='p',k=.05)
    for s in(1,-1): m.ell((s*.2,1.98,.02),(.08,.05,.08),'bruise',op='p',k=.04)
    m.ell((0,1.735,-.08),(.160,.274,.140),'lip',op='p',k=.012,mk=3)
    return m
def jawm(): m=Model(); mats(m); jaw(m); return m
def doorm(): m=Model(); mats(m); door(m); return m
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
    m=join([body(),jawm(),doorm(),flip(doorm())]); z=(520,640); t=(1,1,1)
    sheet([render(m,(0,1.5,-6),(0,1.27,0),27,z,t,maxd=9),render(m,(3.6,1.5,-4.4),(0,1.27,0),27,z,t,maxd=9),render(m,(.75,1.95,-1.9),(0,1.95,-.05),27,z,t),render(m,(-2.2,2.0,3.2),(0,1.5,0),27,z,t)],4,'shots/m_a.png')
    m=body(); sheet([render(m,(.55,1.85,-1.5),(0,1.75,0),30,z,t)],1,'shots/m_b.png')
