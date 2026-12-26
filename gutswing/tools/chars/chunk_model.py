from ape_model import *
from build_ape import *
def base(): m=Model(); mats(m); return m
def arm_c():
    """forearm and hand, torn off below the elbow"""
    m=base(); E,W=J['elbow'],J['wrist'];A=nrm(W-E); m.begin(); arm(m); h=len(m.P); hand(m); m.scale(h,PALM,HANDK); m.plane(E+A*.09,A,'meat',k=.006,op='s',mk=2); m.end(k=0)
    c=E+A*.09; x=nrm(np.cross(A,V(0,0,1)));y=np.cross(A,x); rng=np.random.RandomState(1)
    m.begin(); m.ell(c+A*.01,(.050,.030,.050),'meat',k=.01,R=basis(y=A,x=x))
    for i in range(9): a=i*.7; d=x*np.cos(a)+y*np.sin(a); m.tube(c+d*.045+A*.02,c+d*.055-A*.02,c+d*rng.uniform(.035,.07)-A*(.03+.04*rng.rand()),.018,.012,.002,('flesh','meat','fat')[i%3],k=.010)
    m.end(k=.004)
    for s in(1,-1): m.cone(c+x*s*.019+A*.02,c+x*s*.021-A*(.075+.02*s),.0145,.0125,'bone',k=.003); m.cone(c+x*s*.021-A*(.07+.02*s),c+x*s*.030-A*(.105+.02*s),.0110,.001,'bone',k=.004)
    return m
def leg_c():
    m=base(); T,K,A_=J['thigh'],J['knee'],J['ankle']; m.begin(); leg(m); d=nrm(K-T); c=T+(K-T)*.42; m.plane(c,d,'meat',k=.006,op='s',mk=2); m.end(k=0); x=nrm(np.cross(d,V(0,1,0)));y=np.cross(d,x); rng=np.random.RandomState(2)
    m.begin(); m.ell(c+d*.01,(.060,.03,.060),'meat',k=.01,R=basis(y=d,x=x))
    for i in range(9): a=i*.7; e=x*np.cos(a)+y*np.sin(a); m.tube(c+e*.055+d*.02,c+e*.066-d*.015,c+e*rng.uniform(.045,.085)-d*(.02+.045*rng.rand()),.020,.013,.002,('flesh','meat','fat')[i%3],k=.010)
    m.end(k=.004); m.cone(c+d*.03,c-d*.07,.021,.019,'bone',k=.003); m.cone(c-d*.065,c-d*.115+x*.01,.016,.001,'bone',k=.005); m.cone(c-d*.065+y*.008,c-d*.09+y*.014,.009,.001,'bone',k=.005); return m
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
CH=dict(arm=(arm_c,1500),leg=(leg_c,1100),ribs=(ribs_c,1100),spine=(spine_c,1200),jaw=(jaw_c,1000),organ=(organ_c,700),gut=(gut_c,900),meat=(meat_c,700),eye=(eye_c,300))
BB=dict(arm=((.40,-1.15,-.35),(.95,-.42,.25)),leg=((-.05,-1.03,-.33),(.42,-.55,.20)),ribs=((-.12,-.18,-.14),(.25,.18,.14)),spine=((-.13,-.27,-.1),(.13,.2,.13)),jaw=((-.13,-.13,-.18),(.13,.09,.14)),organ=((-.12,-.12,-.1),(.13,.17,.1)),gut=((-.17,-.09,-.13),(.25,.12,.13)),meat=((-.16,-.1,-.15),(.16,.15,.15)),eye=((-.06,-.06,-.06),(.06,.06,.12)))
def main():
    parts=[];mods=[]
    for k,(fn,t) in CH.items():
        m=fn(); lo,hi=BB[k]; v,f=polygonise(m,lo,hi,.0026 if k!='eye' else .0016,t,None,mincomp=40); parts.append((v,f,.75 if k in('arm','leg') else 1.1 if k!='eye' else 1.6)); mods.append(m)
    un=unwrap(parts,1024,4); jobs=[(m,q[0],q[1],q[2]) for m,q in zip(mods,un)]
    if '--notex' not in sys.argv: save_tex('gore',*bake(jobs,1024),OUT,q=(80,74,74))
    vv=[];uu=[];arr={};n=0;meta={}
    for k,q in zip(CH,un):
        v=q[0]; c=(v.max(0)+v.min(0))/2; w=v-c; meta[k]=dict(r=round(float(np.sqrt((w**2).sum(1)).max()),4),h=round(float(np.sort(np.ptp(w,axis=0))[0]/2),4),t=len(q[1])); arr[k]=(vcache(q[1],len(v))+n).astype('u2'); vv.append(w);uu.append(q[2]);n+=len(v)
    v=np.concatenate(vv);uv=np.concatenate(uu);qv,o,s=quant(v); arr=dict(pos=qv,uv=np.round(np.clip(uv,0,1)*65535).astype('u2'),ex=np.tile(np.array([255,0,0,0],'u1'),(n,1)),**arr); log(meta); write_bin(OUT+'/gore.bin',dict(bones=[],o=o,s=s,types=meta),arr)
if __name__=='__main__':
    if 'prev' in sys.argv:
        ims=[]
        for k,(fn,t) in CH.items(): lo,hi=map(np.array,BB[k]); c=(lo+hi)/2; r=np.linalg.norm(hi-lo); ims.append(render(fn(),c+V(.5,.55,-.8)*r*1.75,c,28,(330,330),(.95,.4,.2)))
        sheet(ims,5 if len(ims)%5==0 else 3,'shots/g_a.png')
    else: main()
