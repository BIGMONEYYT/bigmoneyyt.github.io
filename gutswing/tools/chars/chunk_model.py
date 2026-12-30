from ape_model import *
from pipe import *
OUT='/home/claude/bigmoneyyt.github.io/gutswing/r/4/assets'
def base(): m=Model(); mats(m); return m
def forearm(m,g,armf,handf,tk=1.,cut=.09,stump=('meat','flesh','fat'),bone='bone'):
    """forearm and hand of any creature, torn off below the elbow"""
    E,W,A=g.E,g.W,g.A; m.begin(); armf(m); handf(m); m.plane(E+A*cut,A,stump[0],k=.006,op='s',mk=2); m.end(k=0)
    c=E+A*cut; x=nrm(np.cross(A,V(0,0,1)));y=np.cross(A,x); rng=np.random.RandomState(1)
    m.begin(); m.ell(c+A*.01,(.050*tk,.030,.050*tk),stump[0],k=.01,R=basis(y=A,x=x))
    for i in range(9): a=i*.7; d=x*np.cos(a)+y*np.sin(a); m.tube(c+d*.045*tk+A*.02,c+d*.055*tk-A*.02,c+d*rng.uniform(.035,.07)*tk-A*(.03+.04*rng.rand()),.018*tk,.012*tk,.002,stump[i%3 if i%3 else 1],k=.010)
    m.end(k=.004); q=min(1.,tk)
    for s in(1,-1): m.cone(c+x*s*.019*q+A*.02,c+x*s*.021*q-A*(.075+.02*s),.0145*q,.0125*q,bone,k=.003); m.cone(c+x*s*.021*q-A*(.07+.02*s),c+x*s*.030*q-A*(.105+.02*s),.0110*q,.001,bone,k=.004)
    return m
def arm_c():
    def hd(m): h=len(m.P); hand(m); m.scale(h,PALM,HANDK)
    return forearm(base(),RG,arm,hd)
import mon_choir as MC,mon_knuckle as MK,mon_tallow as MT
def mb(M): m=Model(); M.mats(m); return m
def carm_c(): return forearm(mb(MC),MC.RG,MC.arm,MC.hand,.62,.12)
def maul_c(): return forearm(mb(MK),MK.RG,MK.arm,MK.hand,1.45,.13)
def warm_c(): return forearm(mb(MT),MT.RG,MT.arm,MT.hand,1.15,.10,('meat','flesh','fat'))
def gate_c():
    """half of the choirmaw's rib gate, ripped off its hinge"""
    m=MC.door(); m.begin(); rng=np.random.RandomState(3)
    for i in range(8): y=-.15-.033*i; b=V(.115-.002*(i-3)**2,y,.080); m.tube(b,b+V(.01,.0,.035),b+V(rng.uniform(-.02,.03),rng.uniform(-.03,.01),.045+.045*rng.rand()),.018,.012,.002,('flesh','meat','sinew')[i%3],k=.010)
    m.end(k=.006); return m
def cskull_c():
    m=mb(MC); m.begin(); MC.headm(m); m.end(k=0); h=MC.J['head']; m.begin(); c=h+V(0,-.045,.075); m.ell(c,(.040,.030,.044),'meat',k=.01)
    for i in range(7): a=i*.9; d=V(np.cos(a),0,np.sin(a)); m.tube(c+d*.030,c+d*.036-V(0,.03,0),c+d*.02-V(0,.05+.012*(i%3),0),.013,.009,.002,('flesh','meat','sinew')[i%3],k=.008)
    m.ell(c-V(0,.035,0),(.018,.026,.018),'bone',k=.004); m.end(k=.006); return m
def slab_c():
    """a cobble of callus with the raw side showing"""
    m=mb(MK); m.begin(); m.ell((0,.006,0),(.090,.034,.074),'callus',k=.02); rng=np.random.RandomState(4)
    for i in range(6): a=i*1.05; m.ell((.052*np.cos(a),.022,.042*np.sin(a)),(.036,.022,.032),'callus',k=.016)
    m.cone((-.03,.034,.0),(.012,.066,.008),.020,.006,'chalk',k=.012); m.ell((0,-.018,0),(.078,.018,.062),'meat',k=.010); m.ell((.02,-.026,.01),(.040,.014,.034),'flesh',k=.010)
    for i in range(6): a=i*1.05+.3; d=V(np.cos(a),0,np.sin(a)*.8); m.tube(d*.06+V(0,-.015,0),d*.082+V(0,-.020,0),d*(.098+.02*rng.rand())+V(0,-.034,0),.013,.009,.002,('meat','sinew')[i%2],k=.010)
    m.end(k=0); return m
def wlump_c():
    """a slumped lump of wax, runs and all"""
    m=mb(MT); m.begin(); m.ell((0,0,0),(.066,.056,.056),'wax',k=.02); m.ell((.034,.030,.010),(.044,.036,.040),'wax',k=.026); m.ell((-.036,-.012,-.008),(.040,.040,.042),'waxd',k=.026); rng=np.random.RandomState(5)
    for i in range(9): a=i/9*2*np.pi; b=a+.7; h=lambda u:V(.066*np.cos(u),.012+.006*np.sin(3*u),.056*np.sin(u)); m.cone(h(a),h(b),.0145,.0145,'waxl',k=.012); MT.run(m,h(a),.034+.050*rng.rand(),.0115,'waxl',V(.010*np.cos(a),0,.010*np.sin(a)),k=.012)
    m.ell((0,.052,0),(.030,.018,.028),'meat',k=.010); m.end(k=0); return m
def wskull_c():
    m=mb(MT); m.begin(); MT.head(m); m.plane((0,-.085,.03),V(0,1,.25),'meat',k=.010,op='s',mk=2); m.end(k=0); return m
def ribs_c():
    m=base(); m.begin(); m.ell((.0,0,.02),(.060,.120,.030),'meat',k=.02); m.ell((.03,-.01,.035),(.07,.10,.022),'flesh',k=.02)
    f=m.flow('fur',(0,-1,0)); m.ell((.02,.0,.062),(.075,.105,.018),f,k=.014,mk=2); 
    for i in range(5): y=.088-.044*i; m.tube((-.045,y+.012,.020),(.075,y+.006,.075),(.165-.012*abs(i-2),y-.016,-.055),.0125,.0115,.0095,'bone',k=.008); m.cone((.163-.012*abs(i-2),y-.016,-.053),(.172-.012*abs(i-2)+.006*(i%2),y-.022,-.088),.0090,.001,'bone',k=.006)
    for i in range(4): y=.066-.044*i; m.tube((-.03,y,.02),(.07,y,.062),(.11+.02*(i%2),y-.01,.0),.019,.015,.002,'flesh',k=.012)
    m.end(k=0); return m
def spine_c():
    m=base(); m.begin()
    for i in range(6):
        t=i-2.5; c=V(.012*t*t*.6-.02,.052*t,.004*t); R=euler(0,0,-7*t); m.ell(c,(.029,.0225,.027),'bone',k=.008,R=R); m.tube(c+V(0,0,.015),c+V(0,-.004,.040),c+V(0,-.028,.066),.012,.010,.005,'bone',k=.008)
        for s in(1,-1): m.tube(c+V(s*.012,0,.012),c+V(s*.036,.006,.022),c+V(s*.054,-.004,.026),.010,.0075,.005,'bone',k=.008)
        if i<5: m.ell(c+V(-.001*t,.026,0),(.026,.011,.024),'gum',k=.006)
    m.tube((0,.13,.02),(.05,.05,.02),(-.01,-.16,.025),.012,.015,.003,'flesh',k=.012); m.tube((-.02,-.12,.01),(-.05,-.03,.03),(-.015,.10,.02),.013,.012,.004,'meat',k=.012); m.tube((0,-.13,.0),(.01,-.18,.01),(.03,-.225,.0),.008,.006,.002,'sinew',k=.008); m.end(k=0); return m
def jaw_c():
    m=base(); m.begin()
    for s in(1,-1): m.tube((s*.066,.045,.075),(s*.074,-.040,.060),(s*.050,-.035,-.030),.0165,.018,.0165,'bone',k=.012); m.ell((s*.066,.052,.078),(.014,.012,.018),'bone',k=.01)
    m.tube((-.050,-.035,-.030),(0,-.034,-.125),(.050,-.035,-.030),.0165,.021,.0165,'bone',k=.012); m.tube((-.054,-.018,.030),(0,-.016,-.125),(.054,-.018,.030),.012,.015,.012,'gum',k=.010); m.tube((-.052,-.052,.02),(0,-.062,-.13),(.052,-.05,.0),.014,.020,.012,'skin2',k=.012); m.ell((0,-.030,-.02),(.036,.014,.048),'flesh',k=.014); m.tube((0,-.02,.02),(0,.006,-.03),(.012,-.008,-.115),.020,.018,.013,'gum',k=.012); m.tube((.06,-.03,.05),(.09,-.05,.06),(.10,-.09,.04),.013,.010,.002,'flesh',k=.01); m.end(k=0)
    for i in range(11): t=i/10;s=1-t;q=V(-.053,-.012,.022)*s*s+V(0,-.010,-.122)*2*s*t+V(.053,-.012,.022)*t*t; L_=.052 if i in(3,7) else .021; m.cone(q,q+V(0,L_,-.004),.0088 if L_>.03 else .0082,.0016 if L_>.03 else .005,'tooth',k=.002)
    return m
def organ_c():
    m=base(); m.begin(); m.ell((0,0,0),(.052,.066,.046),'gum',k=.02,R=euler(0,0,22)); m.ell((.026,.040,.004),(.036,.034,.034),'flesh',k=.022); m.ell((-.030,.038,.0),(.030,.030,.030),'flesh',k=.022)
    m.tube((.005,.05,0),(.012,.105,-.004),(.060,.100,.0),.0170,.0155,.0150,'sinew',k=.012); m.tube((-.024,.055,.0),(-.030,.095,.006),(-.050,.118,.01),.0140,.0125,.0120,'meat',k=.012); m.cone((.050,.101,0),(.075,.098,0),.0095,.0095,'dark',k=.002,op='s'); m.cone((-.045,.112,.009),(-.062,.13,.012),.0075,.0075,'dark',k=.002,op='s')
    m.tube((-.02,.03,-.045),(.02,.0,-.056),(.006,-.055,-.030),.0045,.0042,.002,'fat',k=.006); m.tube((.03,.02,-.040),(.035,-.01,-.045),(.028,-.045,-.02),.0035,.003,.002,'sinew',k=.005); m.ell((.030,.02,-.030),(.018,.012,.012),'fat',k=.012); m.end(k=0); return m
def gut_c():
    m=base(); m.begin(); P=[V(-.10,.0,.03),V(-.06,.035,-.05),V(.0,-.01,-.06),V(.07,.035,-.035),V(.085,-.01,.04),V(.02,.045,.06),V(-.045,.0,.035),V(-.01,.05,-.005),V(.045,.055,.0),V(.12,.02,-.02),V(.17,-.01,.03)]
    for i in range(len(P)-2):
        a=(P[i]+P[i+1])/2;b=P[i+1];c=(P[i+1]+P[i+2])/2; m.tube(a,b,c,.0265,.0235 if i%2 else .029,.0265,'sinew' if i%3 else 'gum',k=.004)
    m.ell((0,.0,0),(.07,.015,.05),'fat',k=.014); m.tube((.16,-.004,.026),(.185,-.01,.035),(.205,-.022,.03),.021,.013,.004,'meat',k=.01); m.end(k=0); return m
def meat_c():
    m=base(); rng=np.random.RandomState(6); m.begin(); m.ell((0,0,0),(.066,.040,.052),'meat',k=.02); m.ell((.03,-.01,.02),(.045,.036,.035),'flesh',k=.02); m.ell((-.035,.008,-.012),(.040,.030,.036),'flesh',k=.018)
    f=m.flow('fur',(1,0,.3)); m.ell((0,-.036,.0),(.080,.016,.062),f,k=.010,mk=2); m.ell((0,-.018,0),(.071,.012,.055),'fat',k=.008)
    for i in range(8): a=i*.8; d=V(np.cos(a),0,np.sin(a)); m.tube(d*.05,d*.075+V(0,.01,0),d*(.085+.03*rng.rand())+V(0,rng.uniform(-.02,.03),0),.018,.012,.002,('flesh','meat')[i%2],k=.012)
    m.end(k=.0); m.cone((-.02,.0,-.01),(.055,.075,.012),.0145,.0135,'bone',k=.003); m.cone((.052,.072,.011),(.078,.105,.012),.011,.001,'bone',k=.005); return m
def eye_c():
    m=base(); m.ell((0,0,0),.026,'eyew',k=0); m.ell((0,0,-.0145),(.0165,.0165,.0125),'iris',k=0); m.ell((0,0,-.0228),(.0075,.0082,.0045),'pupil',k=0); m.tube((0,0,.020),(.006,-.006,.050),(-.014,.010,.085),.0095,.0060,.0035,'flesh',k=.008); m.tube((.008,.006,.016),(.016,.010,.04),(.030,-.006,.055),.005,.004,.0015,'sinew',k=.006); return m
CH=dict(arm=(arm_c,1500),ribs=(ribs_c,1100),spine=(spine_c,1200),jaw=(jaw_c,1000),organ=(organ_c,700),gut=(gut_c,900),meat=(meat_c,700),eye=(eye_c,300),carm=(carm_c,1300),gate=(gate_c,1500),cskull=(cskull_c,1300),maul=(maul_c,1700),slab=(slab_c,700),warm=(warm_c,1600),wlump=(wlump_c,900),wskull=(wskull_c,1500))
def bbox(g,p=.16): q=np.array([g.E,g.W,g.H(.18,0,0)]); return q.min(0)-p,q.max(0)+p
BB=dict(arm=bbox(RG),carm=bbox(MC.RG),maul=bbox(MK.RG,.22),warm=bbox(MT.RG),ribs=((-.12,-.18,-.14),(.25,.18,.14)),spine=((-.13,-.27,-.1),(.13,.2,.13)),jaw=((-.13,-.13,-.18),(.13,.09,.14)),organ=((-.12,-.12,-.1),(.13,.17,.1)),gut=((-.17,-.09,-.13),(.25,.12,.13)),meat=((-.16,-.1,-.15),(.16,.15,.15)),eye=((-.06,-.06,-.06),(.06,.06,.12)),
 gate=((-.10,-.46,-.20),(.26,-.06,.24)),cskull=((-.13,.03,-.32),(.13,.40,.20)),slab=((-.14,-.08,-.12),(.14,.10,.12)),wlump=((-.14,-.16,-.13),(.14,.12,.13)),wskull=((-.17,-.16,-.22),(.17,.20,.24)))
BIG=('arm','carm','maul','warm')
RES=1536
def main():
    parts=[];mods=[]
    for k,(fn,t) in CH.items():
        m=fn(); lo,hi=BB[k]; v,f=polygonise(m,lo,hi,(.0030 if k in BIG else .0026) if k!='eye' else .0016,t,None,mincomp=40); parts.append((v,f,.62 if k in BIG else 1.1 if k!='eye' else 1.6)); mods.append(m)
    un=unwrap(parts,RES,4); jobs=[(m,q[0],q[1],q[2]) for m,q in zip(mods,un)]
    if '--notex' not in sys.argv: save_tex('gore',*bake(jobs,RES),OUT,q=(78,68,72))
    vv=[];uu=[];arr={};n=0;meta={}
    for k,q in zip(CH,un):
        v=q[0]; c=(v.max(0)+v.min(0))/2; w=v-c; meta[k]=dict(r=round(float(np.sqrt((w**2).sum(1)).max()),4),h=round(float(np.sort(np.ptp(w,axis=0))[0]/2),4),t=len(q[1])); arr[k]=(vcache(q[1],len(v))+n).astype('u2'); vv.append(w);uu.append(q[2]);n+=len(v)
    v=np.concatenate(vv);uv=np.concatenate(uu);qv,o,s=quant(v); arr=dict(pos=qv,uv=np.round(np.clip(uv,0,1)*65535).astype('u2'),ex=np.tile(np.array([255,0,0,0],'u1'),(n,1)),**arr); log(meta); write_bin(OUT+'/gore.bin',dict(bones=[],o=o,s=s,types=meta),arr)
if __name__=='__main__':
    if 'prev' in sys.argv:
        ims=[]
        for k,(fn,t) in CH.items(): lo,hi=map(np.array,BB[k]); c=(lo+hi)/2; r=np.linalg.norm(hi-lo); ims.append(render(fn(),c+V(.5,.55,-.8)*r*1.75,c,28,(260,260),(.95,.4,.2)))
        sheet(ims,4,'shots/g_a.png')
    else: main()
