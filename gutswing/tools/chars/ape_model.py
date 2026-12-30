from sculpt import *
# ---- bind pose joints (right side, +x). origin = head tracking point. Legless: the body ends in a rounded base at y = -.485
class Rig:
    """joints + hand frame of one creature; claw() and build_char.py work from this alone"""
    def __init__(s,J,fing,handk,bend=V(-.05,-.02,-.03),back=V(.70,.70,.05),wp=.088,lift=.0,drop=0.):
        s.J=J; s.S,s.E,s.W=J['shoulder'],J['elbow'],J['wrist']; s.A=nrm(s.W-s.E); s.U=nrm(s.E-s.S); s.LU=np.linalg.norm(s.E-s.S); s.LA=np.linalg.norm(s.W-s.E); s.k=handk
        s.HF=nrm(s.A+bend); s.HN=nrm(np.cross(np.cross(s.HF,back),s.HF)); s.HS=np.cross(s.HN,s.HF)   # finger dir, back-of-hand, thumb side
        s.PALM=s.W+s.HF*wp-s.HN*drop; s.lift=lift; s.ANCHOR=s.PALM+s.HN*lift      # the pose point: contact sphere (r .05) centred here just reaches the palm skin
        s.FING={k:[s.H(*q) for q in v] for k,v in fing.items()}; s.FJ={k:[s.sc(q) for q in v] for k,v in s.FING.items()}
    def H(s,f,n,t): return s.PALM+s.HF*f+s.HN*n+s.HS*t
    def sc(s,p): return s.PALM+(np.array(p)-s.PALM)*s.k
J=dict(head=V(0,-.085,.045),neck=V(0,-.19,.075),chest=V(0,-.285,.080),spine=V(0,-.355,.075),hips=V(0,-.415,.070),
 clav=V(.05,-.215,.045),shoulder=V(.222,-.250,.055),elbow=V(.468,-.500,.070),wrist=V(.690,-.768,.035))
HANDK=.925; HEADK=1.13; HEADC=V(0,-.035,.05)
RG=Rig(J,dict(i=[(.052,.006,.027),(.096,.010,.034),(.130,.002,.038),(.158,-.012,.040)],
 m=[(.050,.006,-.027),(.094,.010,-.032),(.128,.002,-.035),(.155,-.012,-.036)],
 t=[(-.030,-.010,.036),(.002,-.018,.068),(.034,-.024,.086),(.060,-.029,.094)]),HANDK,lift=.017)
armF,HF,HN,HS,PALM,H,FING=RG.A,RG.HF,RG.HN,RG.HS,RG.PALM,RG.H,RG.FING

def mats(m,rot=False):
    hide=(.50,.485,.47) if not rot else (.40,.41,.36)
    m.mat('fur',hide,hide=1,rough=.78,fur=1,flow=(0,-1,.15),ls=1)
    m.mat('skin',(.185,.128,.118) if not rot else (.21,.20,.15),rough=.50,wr=1)
    m.mat('skin2',(.275,.180,.155) if not rot else (.27,.25,.17),rough=.52,wr=.9)     # chest / inner face, warmer
    m.mat('palm',(.36,.225,.195) if not rot else (.27,.23,.17),rough=.46,wr=1)
    m.mat('crease',(.17,.105,.095),rough=.55,wr=.6)
    m.mat('lip',(.215,.110,.105) if not rot else (.22,.15,.15),rough=.38,wr=.6)
    m.mat('nail',(.055,.045,.042),rough=.20)
    m.mat('dark',(.02,.010,.010),rough=.6)
    m.mat('gum',(.33,.07,.07),rough=.22,flesh=.6,wr=.3)
    m.mat('tooth',(.62,.53,.36) if not rot else (.95,.80,.50),rough=.25,wr=.12)
    m.mat('eyew',(.62,.50,.36),rough=.08)
    m.mat('iris',(.75,.30,.03) if not rot else (.9,.75,.12),rough=.05,glow=.12 if not rot else 1)
    m.mat('pupil',(.008,.006,.006),rough=.05)
    m.mat('flesh',(.36,.035,.03),rough=.22,flesh=1,wr=.8)
    m.mat('meat',(.22,.018,.02),rough=.25,flesh=1,wr=1)
    m.mat('bone',(.60,.50,.34),rough=.45,wr=.45)
    m.mat('fat',(.55,.36,.16),rough=.3,flesh=.7,wr=.5)
    m.mat('sinew',(.55,.33,.27),rough=.28,flesh=.7,wr=.4)
    m.mat('fungus',(.42,.20,.07),rough=.55,wr=.35); m.mat('fungus2',(.70,.62,.42),rough=.5,wr=.2)
    m.mat('spore',(.35,.60,.06),rough=.35,glow=.45)
    m.mat('gorebone',(.30,.055,.035),rough=.24,flesh=.8,wr=.5); m.mat('rim',(.17,.02,.018),rough=.28,flesh=.9,wr=1)

def head(m,rot=False):
    f=lambda *fl,**k:m.flow('fur',fl,**k)
    m.begin()
    m.ell((0,.045,.035),(.100,.098,.118),f(0,.1,1),k=.03)
    m.ell((0,.118,.060),(.040,.052,.095),f(0,.35,1),k=.05)           # sagittal crest
    m.ell((0,.03,.115),(.085,.085,.07),f(0,-1,.4),k=.05)              # nuchal mass
    m.ell((.070,-.052,-.005),(.044,.060,.065),f(.35,-1,.35),k=.04); m.ell((-.070,-.052,-.005),(.044,.060,.065),f(-.35,-1,.35),k=.04) # jaw muscle
    # brow shelf
    for s in(1,-1):
        m.tube((0,.040,-.102),(s*.050,.066,-.112),(s*.096,.046,-.044),.021,.027,.019,'skin',k=.022)
        m.ell((s*.070,-.008,-.062),(.030,.024,.034),'skin',k=.028)     # cheek bone
    m.ell((0,.012,-.088),(.030,.040,.030),'skin',k=.025)               # nose bridge
    m.ell((0,-.060,-.098),(.069,.047,.062),'skin2',k=.034)               # muzzle upper
    m.ell((0,-.044,-.135),(.047,.030,.034),'skin2',k=.03)
    m.ell((0,-.112,-.060),(.070,.034,.078),'skin2',k=.026)              # jaw
    m.ell((0,-.118,-.112),(.046,.027,.034),'skin2',k=.026)              # chin
    for s in(1,-1):  # nose wings
        m.ell((s*.021,-.023,-.158),(.019,.0165,.017),'skin',k=.014); m.ell((s*.041,-.030,-.143),(.014,.018,.020),'skin',k=.014)
    m.ell((0,-.018,-.164),(.012,.012,.010),'skin',k=.010)
    paints(m)
    # lips and mouth
    m.tube((-.066,-.091,-.098),(0,-.069,-.208),(.066,-.091,-.098),.007,.0105,.007,'lip',k=.012)
    m.tube((-.062,-.103,-.096),(0,-.102,-.203),(.062,-.103,-.096),.007,.0125,.007,'lip',k=.012)
    m.tube((-.078,-.099,-.082),(0,-.081,-.226),(.078,-.099,-.082),.0028,.0052,.0028,'dark',k=.006,op='s')
    for s in(1,-1):
        m.ell((s*.0225,-.0265,-.171),(.0075,.0062,.012),'dark',k=.006,op='s',R=euler(0,0,s*28))
        m.ell((s*.041,.0125,-.103),(.0265,.0185,.026),'skin',k=.012,op='s')      # sockets
        # smile / nasolabial folds, under-eye bags
        m.tube((s*.036,-.012,-.146),(s*.075,-.030,-.120),(s*.074,-.085,-.092),.0025,.003,.002,'skin',k=.008,op='s')
        m.tube((s*.018,.036,-.120),(s*.010,.052,-.128),(s*.012,.066,-.112),.002,.003,.002,'skin',k=.008,op='s')
    if rot:
        m.ell((.066,-.090,-.092),(.034,.036,.050),'rim',k=.012,op='p',mk=2); m.ell((.062,-.091,-.096),(.030,.024,.044),'meat',k=.008,op='s',R=euler(0,-20,0),mk=2)
    m.end(k=.0)
    if rot:
        m.ell((.027,-.0915,-.085),(.035,.036,.051),'meat',k=.004)
        for i in range(5):
            t=i/4; q=V(.0725-.0022*i-.0006*i*i,0,-.066-.0155*i)
            m.cone(q+V(-.006,-.072,0),q+V(.003,-.089,0),.0092,.0062,'tooth',k=.002); m.cone(q+V(-.006,-.111,0),q+V(.003,-.0925,0),.0090,.0058,'tooth',k=.002)
    s0=len(m.P)
    m.ell((.041,.0095,-.092),.0228,'eyew',k=0)
    m.ell((.0425,.0085,-.1070),(.0132,.0132,.0095),'iris',k=.0); rot or m.ell((.0427,.0085,-.1140),(.0062,.0068,.0040),'pupil',k=0)
    # lids: heavy, angry
    m.tube((.011,.0085,-.112),(.036,.0300,-.133),(.073,.0225,-.092),.0068,.0100,.0072,'skin',k=.004)
    m.tube((.014,.004,-.108),(.042,-.0205,-.124),(.069,.004,-.090),.0045,.0062,.005,'skin2',k=.004)
    # tusks (lower canines) and a few chipped teeth
    m.tube((.034,-.104,-.143),(.040,-.088,-.158),(.0365,-.0675,-.156),.0078,.0066,.0016,'tooth',k=.001)
    m.cone((.0125,-.102,-.158),(.0125,-.0905,-.162),.0048,.0034,'tooth',k=.001)
    # ear
    m.begin(); m.ell((.110,.022,.020),(.012,.030,.022),'skin',k=.01,R=euler(0,-25,-12)); m.ell((.119,.022,.012),(.009,.020,.013),'skin2',k=.006,op='s',R=euler(0,-25,-12)); m.end(k=.014)
    # cheek ruff tufts
    for a,b,r in(((.085,-.02,.005),(.118,-.085,.040),.030),((.080,-.06,.00),(.098,-.130,.040),.030),((.055,-.10,.01),(.060,-.158,.035),.030)): m.cone(a,b,r,.004,f(.3,-1,.5),k=.025)
    m.mirrored(s0)
    m.cone((0,.135,.085),(0,.142,.165),.030,.005,f(0,.1,1),k=.04)     # crest swept back
    # skin mask of the face
    m.ell((0,-.028,-.095),(.0945,.108,.068),'skin',op='p',k=.010) if False else None

def torso(m,headless=False):
    """barrel chest running down into one smooth rounded base, like a hanging punch bag with a gorilla's back"""
    f=lambda *fl,**k:m.flow('fur',fl,**k)
    m.cone((0,-.222,.105) if headless else (0,-.02,.060),(0,-.21,.080),.105 if headless else .088,.120 if headless else .122,f(0,-1,.2) if not headless else f(0,-.5,-1),k=.05)
    if headless: m.ell((0,-.212,.125),(.115,.050,.085),f(0,-.4,-1),k=.09)
    m.ell((0,-.300,.083),(.184,.140,.146),f(0,-1,.1),k=.05)
    m.ell((0,-.366,.072),(.152,.114,.130),f(0,-1,0),k=.045)
    s0=len(m.P)
    m.cone((.02,-.075,.095) if not headless else (.03,-.200,.115),(.185,-.205,.070),.062,.068,f(.8,-.6,.2),k=.05 if not headless else .10)   # trapezius
    m.cone((.180,-.275,.105),(.085,-.405,.095),.074,.040,f(-.35,-1,.05),k=.04)   # lat, wrapping under
    m.ell((.080,-.282,-.046),(.092,.062,.046),'skin2',k=.036,R=euler(0,-22,-14))   # pec
    m.ell((.043,-.378,-.040),(.050,.038,.030),'skin2',k=.040)                      # belly
    m.tube((.0,-.205,-.030),(.09,-.185,-.040),(.19,-.215,.005),.013,.014,.013,f(.9,-.3,-.2),k=.03)    # clavicle
    m.ell((.102,-.262,.178),(.082,.090,.045),f(.1,-1,.1),k=.05)    # scapula
    m.ell((.075,-.375,.150),(.070,.062,.045),f(-.1,-1,-.1),k=.05)  # loin
    m.tube((.085,-.338,-.078),(.135,-.350,-.045),(.170,-.340,.02),.004,.005,.003,f(-.2,-1,0),k=.026,op='s') # under pec
    # hide locks sweeping under to the point of the base: the body is finished, not cut
    rng=np.random.RandomState(9)
    for i in range(13):
        a=(i+.5)/13*np.pi-np.pi/2; r=.128+.010*rng.rand(); b=V(r*np.cos(a)*1.12,-.352+.018*(i%2)-.004*np.cos(2*a),.072+r*np.sin(a)*1.02)
        e=V(.058*np.cos(a),-.459-.006*rng.rand(),.070+.060*np.sin(a)); c=V(.140*np.cos(a),-.432,.071+.130*np.sin(a))
        m.tube(b,c,e,.024,.022,.004,f(*(e-b+V(-.0,-.02,0))),k=.020)
    m.mirrored(s0)
    m.tube((0,-.225,.212),(0,-.32,.258),(0,-.425,.205),.005,.009,.002,f(0,-1,.1),k=.045,op='s')   # spine furrow
    m.tube((0,-.240,-.080),(0,-.30,-.115),(0,-.410,-.072),.003,.005,.003,'skin2',k=.022,op='s')     # sternum line
    m.ell((0,-.335,-.125),(.146,.112,.095),'skin2',op='p',k=.020)
    m.ell((.16,-.235,-.02),(.05,.04,.045),f(.6,-1,-.1),k=.04); m.ell((-.16,-.235,-.02),(.05,.04,.045),f(-.6,-1,-.1),k=.04)
    
def arm(m,upto=None):
    f=lambda d,**k:m.flow('fur',d,**k)
    S,E,W=J['shoulder'],J['elbow'],J['wrist']; U=nrm(E-S); A=nrm(W-E); fwd=V(0,0,-1.)
    bic=nrm(np.cross(np.cross(U,fwd),U)); out=nrm(np.cross(U,fwd)); 
    if out[1]<0: out=-out
    fu=f(U+V(0,-.25,.1)); fa=f(-.0*A+A+V(0,-.15,.35))
    m.begin()
    m.ell(S+U*.012+out*.012,(.092,.106,.094),fu,k=.04,R=basis(y=U,x=out))      # deltoid
    m.cone(S+U*.03,E,.072,.057,fu,k=.04)
    m.ell(S+U*.185+bic*.030,(.044,.100,.042),fu,k=.03,R=basis(y=U,x=out)) # biceps
    m.ell(S+U*.170-bic*.032,(.048,.120,.044),fu,k=.03,R=basis(y=U,x=out)) # triceps
    m.ell(E-bic*.028+U*.004,(.036,.042,.034),fa,k=.03,R=basis(y=U,x=out)) # olecranon
    m.cone(E,E+A*.13,.060,.070,fa,k=.035)
    m.ell(E+A*.105+out*.018,(.058,.118,.064),fa,k=.03,R=basis(y=A,x=out)) # brachioradialis / extensors
    m.ell(E+A*.110-out*.020,(.050,.115,.058),fa,k=.03,R=basis(y=A,x=out)) # flexors
    m.cone(E+A*.13,W-A*.02,.067,.0385,fa,k=.03)
    # hair skirt hanging off the outer forearm, swept to the wrist
    rng=np.random.RandomState(4)
    for i in range(9):   # hair skirt on the outer forearm: overlapping locks that lie down towards the wrist
        t=.030+.021*i; a_=(-1)**i*.012+rng.uniform(-.008,.008); l=.085+.02*rng.rand(); b=E+A*t-HS*(.040-.0010*i)+HN*(.012+a_)
        m.cone(b,b+A*l-HS*(.016-.0012*i+.012*rng.rand())+HN*(.004+a_*.8),(.033-.0017*i),.004,f(A-HS*.25+HN*.05),k=.030)
    for i in range(6):   # locks over the top of the forearm
        t=.06+.036*i; a_=(-1)**i*.020; b=E+A*t+HN*(.036-.0012*i)+HS*a_; m.cone(b,b+A*.080+HN*.003+HS*a_*.3,.031-.0022*i,.005,f(A+HN*.05),k=.028)
    b=E-bic*.030; m.cone(b,b-bic*.034+A*.060,.036,.005,f(A-bic*.4),k=.035)   # elbow tuft
    m.cone(S+U*.01+out*.055,S+U*.135+out*.074,.050,.005,f(U+out*.25),k=.035) # shoulder mantle tufts
    m.cone(S+U*.02+out*.03+fwd*.05,S+U*.140+out*.045+fwd*.058,.040,.004,f(U+out*.15+fwd*.1),k=.03)
    m.cone(S+U*.02+out*.03-fwd*.05,S+U*.140+out*.045-fwd*.062,.040,.004,f(U+out*.15-fwd*.1),k=.03)
    m.cone(W-A*.035,W+HF*.012,.0375,.0345,f(A),k=.02)
    m.end(k=.045)
def hand(m):
    fh=m.flow('fur',HF,ls=.6)
    m.begin()
    B=basis(y=HF,x=HN) # local x=N,y=F,z=S*?  (x cross y = z)
    m.cone(J['wrist']-HF*.012,H(-.045,.001,0),.036,.036,'skin',k=.02)
    m.box(H(.002,.004,0),(.029,.056,.049),.027,'skin',k=.012,R=B)
    m.ell(H(-.030,-.016,-.022),(.022,.036,.024),'palm',k=.016,R=B)             # hypothenar pad
    m.cone(H(-.036,-.013,.022),H(.006,-.019,.047),.024,.021,'palm',k=.016)       # thenar pad
    m.ell(H(.036,-.013,.025),(.019,.022,.023),'palm',k=.014,R=B); m.ell(H(.034,-.013,-.025),(.019,.022,.023),'palm',k=.014,R=B) # finger pads
    m.ell(H(.050,.014,.027),(.019,.020,.019),'skin',k=.014,R=B); m.ell(H(.048,.014,-.027),(.019,.020,.019),'skin',k=.014,R=B)    # knuckles
    for f,rs in(('i',(.0215,.0205,.0190,.0172)),('m',(.0220,.0210,.0192,.0174)),('t',(.0235,.0220,.0200,.0180))):
        P=FING[f]; m.begin()
        for j in range(3): m.cone(P[j],P[j+1],rs[j],rs[j+1],'skin',k=.006 if j else 0)
        for j in range(3):
            ax=nrm(P[j+1]-P[j]); side=nrm(np.cross(ax,HN)) if f!='t' else nrm(np.cross(ax,HS*-.35+HN)); up=np.cross(side,ax); up*=np.sign(np.dot(up,HN))
            R=basis(y=ax,x=up); mid=(P[j]+P[j+1])/2
            m.ell(mid-up*rs[j]*.34,(rs[j]*.80,np.linalg.norm(P[j+1]-P[j])*.52,rs[j]*.93),'palm',k=.007,R=R)      # phalanx pads
            if j: 
                m.ell(P[j]+up*rs[j]*.36,(rs[j]*.80,.0125,rs[j]*.86),'skin',k=.008,R=R)              # knuckle bulge
                for o in(-.0062,0,.0062): m.torus(P[j]+ax*o+up*.002,rs[j]*1.07,.0009,'skin',k=.005,op='s',R=basis(y=ax+up*(.0 if o==0 else np.sign(o)*.18),x=up)) if True else None
                m.ell(P[j]-up*rs[j]*1.28,(.0045,.0018,rs[j]*1.05),'crease',k=.007,op='s',R=R)       # flexion crease
            if j==2:
                tip=P[3]; m.ell(tip+up*rs[3]*.60-ax*.001,(.0085,.0165,.0142),'skin',k=.005,R=basis(y=ax-up*.18,x=up))
                m.ell(tip+up*rs[3]*.74+ax*.003,(.0072,.0168,.0122),'nail',k=.0008,R=basis(y=ax-up*.22,x=up))
        m.end(k=.013 if f!='t' else .018)
    # palm creases
    m.tube(H(.020,-.036,.046),H(.012,-.040,.0),H(.022,-.036,-.050),.0014,.0022,.0014,'palm',k=.006,op='s')
    m.tube(H(.022,-.038,.040),H(-.010,-.044,.018),H(-.052,-.034,.006),.0014,.0024,.0014,'palm',k=.006,op='s')
    m.end(k=.016)
    # fur creeping over the back of the hand
    m.cone(H(-.090,.004,0),H(-.034,.013,.0),.036,.027,fh,k=.022,mk=1.4)
    for s_,l,w in((.026,-.012,.013),(.010,.012,.0135),(-.008,.004,.0135),(-.025,-.004,.013),(.018,.002,.010),(-.017,.010,.010),(.001,.016,.010)): m.cone(H(-.056,.015,s_),H(l,.0270,s_*1.12),w,.0025,fh,k=.010,mk=1.5)
def paints(m):
    f=m.names
    # face skin plate and bare chest: crisp hairline, no geometry change
    m.ell((0,-.030,-.105),(.088,.098,.075),'skin',op='p',k=.012)
    m.ell((0,-.070,-.135),(.064,.055,.075),'skin2',op='p',k=.014)
def claw(m,g=RG,hk=.82,fur='fur',tk=1.):
    """what is left after sever(): torn sleeve of meat, bare humerus, radius/ulna, three splintered bone claws. right side"""
    S,E,W,U,A,L,HF,HN,HS=g.S,g.E,g.W,g.U,g.A,g.LU,g.HF,g.HN,g.HS; H=lambda f,n,t:g.PALM+(HF*f+HN*n+HS*t)*hk
    fwd=V(0,0,-1.); bic=nrm(np.cross(np.cross(U,fwd),U)); out=nrm(np.cross(U,fwd)); out*=np.sign(out[1])
    rng=np.random.RandomState(7); f=lambda d,**k:m.flow('fur',d,**k)
    m.begin()
    m.cone(S+U*L*.36,S+U*L*.56,.070*tk,.056*tk,'meat',k=.01)
    m.ell(S+U*L*.60+bic*.012,(.040*tk,.035,.038*tk),'flesh',k=.03*tk,R=basis(y=U,x=out))
    for i in range(11): # torn muscle bundles and skin flaps round the rim
        a=i/11*2*np.pi+rng.uniform(-.15,.15); d=out*np.cos(a)+bic*np.sin(a); l=.05+.075*rng.rand()**1.4; b=S+U*L*(.44+.03*rng.rand())+d*.050*tk
        e=b+U*l+d*rng.uniform(-.018,.022)+np.cross(U,d)*rng.uniform(-.015,.015)
        m.tube(b,b+U*l*.6+d*.012,e,.021*tk,.013*tk,.0025,('flesh','meat','flesh','fat')[i%4],k=.010)
    for i in range(6): # hide flaps still holding on
        a=i/6*2*np.pi+.4+rng.uniform(-.2,.2); d=out*np.cos(a)+bic*np.sin(a); b=S+U*L*.42+d*.066*tk
        m.tube(b,b+U*.05+d*.012,b+U*(.07+.05*rng.rand())+d*rng.uniform(-.005,.022),.020*tk,.014*tk,.003,f(U),k=.012)
    for i in range(3):
        a=i*2.1+.5; d=out*np.cos(a)+bic*np.sin(a); m.tube(S+U*L*.5+d*.03*tk,S+U*L*.75+d*.034*tk,E-A*.0+d*.022,.0075,.0045,.0045,'sinew',k=.010)
    m.end(k=.0)
    m.begin()
    m.cone(S+U*L*.4,E-U*.05,.0205,.0185,'bone',k=.01)                       # humerus
    m.cone(E-U*.07,E-U*.008,.0185,.026,'bone',k=.02)
    ax=nrm(np.cross(U,A)); 
    for s_ in(1,-1): m.ell(E+ax*s_*.025,(.0225,.0225,.0165),'bone',k=.012,R=basis(y=U,z=ax))
    m.ell(E+U*.012-bic*.026,(.018,.028,.018),'bone',k=.012,R=basis(y=U,x=out))      # olecranon
    La=np.linalg.norm(W-E)
    m.tube(E+ax*.020+A*.01,E+A*La*.5+ax*.045+out*.012,W+ax*.014,.019,.0125,.0165,'bone',k=.008)
    m.tube(E-ax*.016-bic*.006,E+A*La*.5-ax*.034-out*.010,W-ax*.013,.0205,.0135,.014,'bone',k=.008)
    m.tube(E+A*.03+ax*.01,E+A*La*.45+out*.006,E+A*La*.7-ax*.012,.012,.0085,.003,'flesh',k=.012)     # last muscle strip
    m.tube(E+A*.02-ax*.018+out*.012,E+A*La*.4-ax*.03+out*.016,W-ax*.012+out*.008,.006,.0035,.004,'sinew',k=.006)
    m.tube(E+A*.10+ax*.026,E+A*La*.6+ax*.046,W+ax*.016-HN*.008,.0045,.003,.004,'sinew',k=.006)
    m.cone(W-A*.01,g.PALM-HF*.03,.0150,.0140,'bone',k=.01)
    for q,r in((H(-.080,.004,.016),.0195),(H(-.078,.004,-.013),.0195),(H(-.056,.004,.012),.0195),(H(-.054,.004,-.013),.0195),(H(-.040,.004,.028),.017),(H(-.036,.006,.002),.0195),(H(-.040,.002,-.024),.017)): m.ell(q,(r*.85*hk,r*1.05*hk,r*hk),'bone',k=.006,R=basis(y=HF,x=HN)) # carpals
    m.ell(H(-.045,-.006,.0),(.014,.030,.030),'flesh',k=.012,R=basis(y=HF,x=HN))
    # claws: knuckly metacarpal then a long hooked splinter, contact point stays at the palm centre
    for a,b,c,d,r in((H(-.030,.004,.016),H(.040,.014,.024),H(.105,.012,.030),H(.178,-.052,.034),.0150),(H(-.030,.004,-.014),H(.038,.014,-.024),H(.100,.012,-.034),H(.168,-.052,-.040),.0150),(H(-.040,.0,.030),H(.0,-.008,.066),H(.040,-.012,.094),H(.090,-.050,.100),.0140)):
        m.cone(a,b,r*.88,r*.78,'bone',k=.008); m.ell(b,(r*1.22,r*1.2,r*1.25),'bone',k=.008); m.tube(b,c,d,r*1.0,r*.92,.0010,'bone',k=.006)
        t=nrm(d-c); m.tube(b+(c-b)*.55+HN*.004,c+HN*.016,c+t*.022+HN*.020,r*.5,r*.35,.0008,'bone',k=.004)     # side splinter
    m.ell(H(-.004,-.020,.0),(.018,.040,.030),'flesh',k=.014,R=basis(y=HF,x=HN))          # gristly palm web: gives the slap something to land on
    m.tube(H(-.02,-.016,.03),H(.01,-.02,.05),H(.02,-.012,.058),.012,.008,.004,'flesh',k=.01)
    # splintered break where the hide ended
    for i in range(3): 
        a=i*2.1; d=out*np.cos(a)+bic*np.sin(a); m.cone(S+U*L*.66+d*.012,S+U*L*.74+d*.028,.009,.001,'bone',k=.006)
    m.end(k=.006)
    m.ell(S+U*L*.70,(.050*tk,.075,.050*tk),'gorebone',op='p',k=.030,mk=2.2,R=basis(y=U,x=out)); m.ell(E+A*.05,(.028,.05,.034),'gorebone',op='p',k=.012,mk=3,R=basis(y=A,x=out)); m.ell(H(-.02,-.012,0),(.026,.055,.06),'gorebone',op='p',k=.020,mk=2.2,R=basis(y=HF,x=HN))
    for q in(H(.178,-.052,.034),H(.168,-.052,-.040),H(.090,-.050,.100)): m.ell(q,.030,'gorebone',op='p',k=.020,mk=2)
def rot_parts(m):
    """infected: ribs through the right flank, chewed left forearm, bracket fungus, split cheek"""
    c=V(.122,-.318,-.030)
    m.ell(c,(.104,.108,.112),'rim',op='p',k=.016,R=euler(0,-35,0),mk=2.5)
    m.ell(c,(.090,.094,.095),'meat',k=.018,op='s',R=euler(0,-35,0),mk=2)
    m.ell((.03,-.32,.03),(.120,.105,.088),'flesh',k=.01)
    for i in range(5):
        y=-.236-.036*i; w=(.156,.160,.156,.146,.130)[i]
        m.tube((.020,y-.022,-.092+.010*max(0,i-1)),(.150-.006*i,y-.018,-.140+.012*i),(w+.018,y+.014,.020),.0088,.0098,.0100,'bone',k=.004)
    m.tube((.150,-.27,-.052),(.10,-.30,-.090),(.06,-.38,-.065),.006,.004,.007,'sinew',k=.008); m.tube((.150,-.35,-.02),(.11,-.32,-.085),(.07,-.25,-.09),.006,.0035,.007,'sinew',k=.008)
    m.ell(c+V(.02,.02,-.03),(.07,.09,.07),'gorebone',op='p',k=.03,mk=3)
    def shelf(p,n,r,mt='fungus'):
        r=r*1.35
        n=nrm(n); up=V(0,1,0); R=basis(y=up+n*.25,z=n)
        m.ell(np.array(p)+n*r*.35,(r,r*.24,r*.80),mt,k=.007,R=R); m.ell(np.array(p)+n*r*.42+up*r*.10,(r*.72,r*.20,r*.58),'fungus2',k=.005,R=R)
        m.torus(np.array(p)+n*r*.35-up*r*.02,r*.72,r*.10,'fungus2',k=.004,R=R)
    for p,n,r in(((-.235,-.165,.075),(-.6,.3,.5),.050),((-.265,-.215,.10),(-.7,0,.6),.040),((-.215,-.135,.03),(-.6,.6,-.1),.034),((-.285,-.255,.055),(-1,.1,.1),.032),((-.06,.135,.10),(-.7,.6,.3),.034),((-.095,.095,.085),(-1,.2,.3),.042),((-.112,.050,.095),(-1,0,.4),.032),((.07,-.30,.222),(.3,.1,1),.042),((.110,-.345,.195),(.5,0,1),.034),((.05,-.375,.205),(.1,-.1,1),.028)): shelf(p,n,r)
    rng=np.random.RandomState(3)
    for i in range(16):
        p=V(-.20+rng.uniform(-.075,.075),-.20+rng.uniform(-.09,.03),-.035+rng.uniform(-.02,.03)); m.ell(p,rng.uniform(.007,.015),'spore',k=.004)
    # chewed forearm (left): bone window
    E,W=J['elbow']*[-1,1,1],J['wrist']*[-1,1,1]; A=nrm(W-E); hn=HN*[-1,1,1]; hs=HS*[-1,1,1]
    q=E+A*.165+hn*.045+hs*.015
    m.ell(q,(.036,.078,.040),'meat',k=.012,op='s',R=basis(y=A,x=hn),mk=2)
    m.tube(E+A*.06+hs*.010+hn*.006,E+A*.16+hn*.020+hs*.012,E+A*.27+hn*.004,.013,.0115,.013,'bone',k=.005); m.tube(E+A*.06-hs*.020+hn*.004,E+A*.16+hn*.006-hs*.020,E+A*.27-hs*.010,.012,.0105,.012,'bone',k=.005)
    m.tube(E+A*.09+hn*.030,E+A*.15+hn*.026-hs*.01,E+A*.24+hn*.026,.006,.003,.006,'sinew',k=.008)
def ape(rot=False,parts=('head','torso','arm','hand'),headless=False):
    m=Model(); mats(m,rot)
    if 'torso' in parts: torso(m,headless)
    s=len(m.P)
    if 'arm' in parts: arm(m)
    if 'hand' in parts: h0=len(m.P); hand(m); m.scale(h0,PALM,HANDK)
    m.mirrored(s)
    if 'head' in parts:
        m.begin(); s0=len(m.P); head(m,rot); m.scale(s0,HEADC,HEADK); m.end(k=.035)
    if rot: rot_parts(m)
    return m
def clawmodel(rot=False):
    m=Model(); mats(m,rot); claw(m); return m
if __name__=='__main__':
    import sys
    tint=(.95,.40,.20); z=(460,480); c=(0,-.25,.03); r='rot' in sys.argv; m=ape(r)
    if r: tint=(.55,.42,.30)
    ims=[render(m,q,c,28,z,tint) for q in((0,-.2,-2.2),(1.5,0,-1.7),(2.2,-.2,.05),(-1.1,.1,1.9),(.6,-1.6,-1.3))]+[render(ape(r,parts=('torso','arm','hand'),headless=True),(.3,.9,-.9),c,34,z,tint)]
    ims+=[render(m,PALM+HN*.55-HS*.1,PALM+HF*.02,22,z,tint),render(m,PALM-HN*.55+HS*.15,PALM+HF*.02,22,z,tint),render(clawmodel(r),PALM+HS*.7+HN*.5-HF*.2,PALM-HF*.08,38,z,tint)]
    sheet(ims,3,'shots/s_ape%s.png'%('_rot' if r else ''))
    g=np.stack(np.meshgrid(np.linspace(-.25,.25,101),np.linspace(-.52,-.44,81),np.linspace(-.15,.3,91),indexing='ij'),-1).reshape(-1,3).astype('f4'); P,M=m.pack(); d=np.zeros(len(g),'f4'); L.evalpts(fp(P),len(P),fp(M),fp(g),len(g),fp(d),None); print('base y',g[d<0][:,1].min())
