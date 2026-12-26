import numpy as np,math,json
from PIL import Image,ImageDraw,ImageFont,ImageFilter,ImageChops
from scipy import ndimage as nd
S=2;W=1024*S;rng=np.random.default_rng(3);A=Image.new('RGBA',(W,W),(0,0,0,0));UV={}
F=lambda n,s:ImageFont.truetype(n,int(s*S))
import subprocess
ff=lambda q:subprocess.check_output(['fc-match','-f','%{file}',q]).decode()
ANT,ARC,COM,MON=ff('Anton'),ff('Archivo Black'),ff('Comic Relief:bold'),ff('DejaVu Serif:bold')
def nz(h,w,s,seed=0):
    r=np.random.default_rng(seed);a=0
    for k in(1,2,4): a=a+nd.zoom(r.random((int(h/s*k)+3,int(w/s*k)+3)),(h/(int(h/s*k)+3),w/(int(w/s*k)+3)),order=1)[:h,:w]/k
    a=a/1.75; 
    return np.pad(a,((0,h-a.shape[0]),(0,w-a.shape[1])),mode='edge')
def place(id,im,x,y):
    A.paste(im,(x*S,y*S));w,h=im.size;UV[id]=[x/1024,y/1024,w/S/1024,h/S/1024]
def wear(im,amt=.35,seed=1,warp=0):
    a=np.array(im).astype(float);h,w=a.shape[:2]
    if warp:
        dx=(nz(h,w,60*S,seed+5)-.5)*warp*S;dy=(nz(h,w,60*S,seed+6)-.5)*warp*S;yy,xx=np.mgrid[0:h,0:w];a=np.stack([nd.map_coordinates(a[...,c],[yy+dy,xx+dx],order=1) for c in range(4)],-1)
    n=nz(h,w,5*S,seed)*.6+nz(h,w,34*S,seed+1)*.4;k=np.clip((n-amt)*9,0,1);a[...,3]*=k;a[...,:3]*=(.82+.3*nz(h,w,40*S,seed+2))[...,None];return Image.fromarray(np.clip(a,0,255).astype(np.uint8))
def text(w,h,t,font,size,col,align='m',drips=0,extra=None,rough=.3,warp=8,seed=1,sp=0):
    im=Image.new('RGBA',(w*S,h*S),col[:3]+(0,));d=ImageDraw.Draw(im);f=F(font,size);r=np.random.default_rng(seed)
    x=(w*S-sum(d.textlength(c,font=f)+sp*S for c in t))/2;bx=[]
    for c in t:
        l=d.textlength(c,font=f);yo=r.uniform(-1,1)*(warp*.35)*S;d.text((x,h*S/2+yo),c,font=f,fill=col+(255,),anchor='lm');bx.append((x,l));x+=l+sp*S
    for _ in range(drips):
        b=bx[r.integers(len(bx))];X=b[0]+b[1]*r.uniform(.2,.8);Y=h*S*.5+size*S*.25;L=r.uniform(.12,.4)*h*S;wd=r.uniform(1.6,3.4)*S;d.line([(X,Y),(X,Y+L)],fill=col+(255,),width=int(wd));d.ellipse([X-wd*.8,Y+L-wd,X+wd*.8,Y+L+wd*1.3],fill=col+(255,))
    if extra:extra(d,w*S,h*S)
    return wear(im,rough,seed,warp)
place('chop',text(512,128,'THE CHOP SHOP',ANT,78,(214,196,160),drips=0,seed=4,sp=3,rough=.28),0,0)
im=np.array(text(512,128,'THE CHOP SHOP',ANT,78,(150,18,12),drips=12,seed=4,sp=3,rough=.20));bg=Image.fromarray(np.roll(im,(4*S,-4*S),(0,1)));fg=text(512,128,'THE CHOP SHOP',ANT,78,(226,208,168),seed=4,sp=3,rough=.27);bg.alpha_composite(fg);place('chop',bg,0,0)
place('soon',text(256,64,'OPENING SOON',COM,27,(38,22,16),seed=8,rough=.24,sp=1),512,0)
def arr(d,w,h):d.polygon([(w*.90,h*.5),(w*.84,h*.22),(w*.84,h*.40),(w*.78,h*.40),(w*.78,h*.60),(w*.84,h*.60),(w*.84,h*.78)],fill=(222,206,170,255))
place('gutterwood',text(512,102,'GUTTERWOOD',COM,58,(222,206,170),seed=11,rough=.25,warp=12,sp=2),0,132)
def cross(d,w,h):
    for cx in(.085,.915):d.rectangle([w*cx-9*S,h*.5-28*S,w*cx+9*S,h*.5+28*S],fill=(226,236,206,255));d.rectangle([w*cx-28*S,h*.5-9*S,w*cx+28*S,h*.5+9*S],fill=(226,236,206,255))
place('wardnine',text(512,102,'WARD NINE',ARC,52,(226,236,206),seed=13,rough=.30,warp=1,extra=cross,sp=2),0,238)
def b2(d,w,h):d.text((w/2,h*.80),'INSTITUTE FOR RESTLESS APES',font=F(MON,19),fill=(196,210,170,255),anchor='mm');d.line([(w*.06,h*.64),(w*.94,h*.64)],fill=(196,210,170,255),width=3*S)
im=Image.new('RGBA',(512*S,128*S),(26,46,34,255));d=ImageDraw.Draw(im);d.rectangle([5*S,5*S,507*S,123*S],outline=(196,210,170,255),width=3*S);d.text((256*S,42*S),'WARD NINE',font=F(ARC,58),fill=(232,238,208,255),anchor='mm');b2(d,512*S,128*S);place('board',wear(im,.14,17),0,344)
# exit: running ape pictogram
im=Image.new('RGBA',(256*S,64*S),(12,112,58,255));d=ImageDraw.Draw(im);c=(226,255,226,255);d.text((168*S,32*S),'EXIT',font=F(ARC,46),fill=c,anchor='mm')
P=lambda pts,w:(d.line([(x*S,y*S) for x,y in pts],fill=c,width=w*S,joint='curve'),[d.ellipse([(x-w/2)*S,(y-w/2)*S,(x+w/2)*S,(y+w/2)*S],fill=c) for x,y in pts])
P([(40,26),(58,30)],17);d.ellipse([60*S,12*S,78*S,30*S],fill=c);P([(58,30),(74,40),(84,52)],7);P([(54,32),(46,46),(56,56)],7);P([(38,28),(26,40),(14,38)],8);P([(38,30),(38,46),(28,55)],7);place('exit',im,512,68)
for i,(k,t) in enumerate([('l_theatre','THEATRE'),('l_ward','WARD A'),('l_morgue','MORGUE'),('l_gen','GENERATOR'),('l_canteen','CANTEEN'),('l_records','RECORDS'),('l_chapel','CHAPEL'),('l_iso','ISOLATION')]):
    im=Image.new('RGBA',(200*S,50*S),(222,214,176,255));d=ImageDraw.Draw(im);d.rectangle([3*S,3*S,197*S,47*S],outline=(30,44,34,255),width=2*S);d.text((100*S,25*S),t,font=F(ANT,31),fill=(30,44,34,255),anchor='mm');place(k,wear(im,.16,30+i),770+(i%1)*0,i*54)
# posters
def poster(title,sub,draw,paper,ink):
    im=Image.new('RGBA',(180*S,240*S),paper+(255,));d=ImageDraw.Draw(im);d.rectangle([7*S,7*S,173*S,233*S],outline=ink+(255,),width=2*S);d.text((90*S,26*S),title,font=F(ANT,24),fill=ink+(255,),anchor='mm');d.text((90*S,218*S),sub,font=F(MON,10),fill=ink+(255,),anchor='mm');draw(d,ink+(255,));return wear(im,.17,len(title))
def anat(d,k):
    L=lambda p,w=2:d.line([(x*S,y*S) for x,y in p],fill=k,width=int(w*S),joint='curve')
    d.ellipse([68*S,44*S,112*S,88*S],outline=k,width=2*S);d.ellipse([76*S,60*S,87*S,71*S],fill=k);d.ellipse([93*S,60*S,104*S,71*S],fill=k);d.rounded_rectangle([74*S,80*S,106*S,100*S],6*S,outline=k,width=2*S)
    for i in range(6):L([(79+i*4.4,86),(79+i*4.4,95)],1.4)
    L([(90,100),(90,186)],4)
    for i in range(6):
        w=34-abs(i-2)*3;y=112+i*11
        for s in(-1,1):d.arc([(90-w)*S,(y-8)*S,(90+w)*S,(y+14)*S],0 if s>0 else 90,90 if s>0 else 180,fill=k,width=2*S)
    for s in(-1,1):L([(90+s*30,110),(90+s*52,140),(90+s*56,190)],5);[L([(90+s*56+j*4,190),(90+s*57+j*6,203)],2) for j in(-1,0,1)];L([(90,186),(90+s*18,196),(90+s*16,206)],4)
place('poster1',poster('KNOW YOUR GUTS','FIG. 9  -  RESTLESS APE',anat,(206,192,146),(52,30,22)),560,136)
def shh(d,k):
    d.ellipse([48*S,56*S,132*S,150*S],fill=k);d.ellipse([62*S,84*S,82*S,104*S],fill=(206,190,150,255));d.ellipse([98*S,84*S,118*S,104*S],fill=(206,190,150,255));d.rounded_rectangle([60*S,116*S,120*S,146*S],12*S,fill=(206,190,150,255));d.rounded_rectangle([84*S,104*S,97*S,176*S],6*S,fill=k,outline=(206,190,150,255),width=2*S);d.rounded_rectangle([70*S,152*S,116*S,200*S],14*S,fill=k)
place('poster2',poster('QUIET, PLEASE','IT HEARS YOU FIRST',shh,(206,190,150),(112,22,16)),0,476)
im=Image.new('RGBA',(120*S,120*S),(28,60,44,0));d=ImageDraw.Draw(im);d.text((60*S,60*S),'09',font=F(ARC,84),fill=(24,52,38,255),anchor='mm');place('num',wear(im,.30,51),186,476)
im=Image.new('RGBA',(80*S,160*S),(208,186,80,0));d=ImageDraw.Draw(im);d.polygon([(40*S,8*S),(74*S,60*S),(52*S,60*S),(52*S,152*S),(28*S,152*S),(28*S,60*S),(6*S,60*S)],fill=(200,176,70,255));place('arrow',wear(im,.40,52),310,476)
im=Image.new('RGBA',(100*S,300*S),(0,0,0,0));d=ImageDraw.Draw(im)
for i in range(-3,12):d.polygon([(0,i*36*S),(100*S,(i*36-60)*S),(100*S,(i*36-42)*S),(0,(i*36+18)*S)],fill=(196,164,48,255))
d.rectangle([0,0,5*S,300*S],fill=(196,164,48,255));d.rectangle([95*S,0,100*S,300*S],fill=(196,164,48,255));place('hazard',wear(im,.40,53),394,476)
# blood
def blood(w,h,mask,dark=.5,seed=1):
    m=np.asarray(mask,float);H,WW=m.shape;yy,xx=np.mgrid[0:H,0:WW];wx=(nz(H,WW,11*S,seed+40)-.5)*7*S+(nz(H,WW,4*S,seed+41)-.5)*3*S;wy=(nz(H,WW,11*S,seed+42)-.5)*7*S+(nz(H,WW,4*S,seed+43)-.5)*3*S
    m=nd.map_coordinates(m,[yy+wy,xx+wx],order=1);sd=nd.distance_transform_edt(m>.5)/S;thick=np.clip(nd.gaussian_filter(m,7*S)*1.15,0,1);n=nz(H,WW,22*S,seed)*.6+nz(H,WW,6*S,seed+1)*.4
    rim=np.exp(-((sd-1.3)/1.3)**2)*(sd>0);dry=np.clip((nz(H,WW,38*S,seed+2)-.42)*3,0,1);crk=np.clip(1-np.abs(nz(H,WW,9*S,seed+3)-.5)*26,0,1)*np.clip((thick-.75)*4,0,1)*dry
    pool=np.clip((thick-.45)*1.9,0,1)*np.clip(n*1.5-.15,0,1);v=.50+.45*(1-thick)+.22*(n-.5)-.42*pool-.34*rim;gy,gx=np.gradient(nd.gaussian_filter(thick+n*.10,1.6*S));gl=np.clip((-gy*.8-gx*.6)*S*16-.12,0,1)*pool*(1-dry)
    a=np.zeros((H,WW,4));a[...,0]=142*v*(1-.30*dry)+gl*105+4;a[...,1]=(7+13*dry)*v+gl*46;a[...,2]=(6+7*dry)*v+gl*40;a[...,0]+=crk*22;a[...,1]+=crk*12
    al=np.clip(m*2.4-.7,0,1)*(.50+.50*np.clip(thick*1.5+rim*.7,0,1))*np.clip(.80+.35*n,0,1);a[...,3]=al*250;return Image.fromarray(np.clip(a,0,255).astype(np.uint8))
def splat(w,h,seed):
    r=np.random.default_rng(seed);m=Image.new('L',(w*S,h*S),0);d=ImageDraw.Draw(m);cx,cy=w*S/2,h*S/2;k=[r.uniform(.5,1.0) for _ in range(26)]
    d.polygon([(cx+math.cos(i/26*6.283)*k[i]*w*S*.21,cy+math.sin(i/26*6.283)*k[i]*h*S*.21) for i in range(26)],fill=255)
    for _ in range(70):
        a=r.uniform(0,6.283);D=r.uniform(.16,.46);l=r.uniform(.02,.16)*(1.4 if r.random()<.25 else .7);wd=r.uniform(.8,3.0)**1.5*.0036*w*S;x0,y0=cx+math.cos(a)*(D-l)*w*S,cy+math.sin(a)*(D-l)*h*S;x1,y1=cx+math.cos(a)*D*w*S,cy+math.sin(a)*D*h*S;d.line([(x0,y0),(x1,y1)],fill=255,width=max(1,int(wd)));d.ellipse([x1-wd,y1-wd,x1+wd,y1+wd],fill=255)
    q=nd.gaussian_filter(np.array(m).astype(float),2.0*S)>104
    for _ in range(150):
        a=r.uniform(0,6.283);D=r.uniform(.22,.49)*w*S;R0=r.uniform(.4,1.5)*S;X,Y=int(cx+math.cos(a)*D),int(cy+math.sin(a)*D);q[max(0,int(Y-R0)):int(Y+R0)+1,max(0,int(X-R0)):int(X+R0)+1]=True
    return blood(w,h,q,seed=seed)
for i,(x,y) in enumerate([(516,380),(0,724),(240,724)]):place(f'splat{i+1}',splat(236,236,60+i),x,y)
def hand(seed,n):
    r=np.random.default_rng(seed);m=Image.new('L',(150*S,150*S),0);d=ImageDraw.Draw(m);R=lambda x,y,a:d.ellipse([(x-a)*S,(y-a)*S,(x+a)*S,(y+a)*S],fill=255)
    d.rounded_rectangle([48*S,72*S,102*S,122*S],22*S,fill=255)
    for (x0,y0,x1,y1,w) in[(60,76,50,24,22),(90,76,100,24,22),(98,104,132,80,19)]:d.line([(x0*S,y0*S),(x1*S,y1*S)],fill=255,width=w*S);R(x1,y1,w/2)
    for x in((58,92) if n else ()):d.line([(x*S,110*S),((x+r.uniform(-3,3))*S,r.uniform(128,148)*S)],fill=255,width=5*S)
    a=np.array(m)>100;a&=nz(150*S,150*S,8*S,seed)>.36;return blood(150,150,a,seed=seed)
place('hand',hand(70,1),740,436);place('hand2',hand(72,0),740,590)
yy,xx=np.mgrid[0:300*S,0:130*S];cr=nd.zoom(np.random.default_rng(82).random((3,46)),(100*S,130*S/46),order=1)[:300*S,:130*S];bend=np.sin(yy/(300.*S)*2.6)*13*S;st=nd.map_coordinates(cr,[yy,np.clip(xx+bend,0,130*S-1)],order=1)*.62+nz(300*S,130*S,13*S,81)*.38
half=(44-19*yy/(300.*S))*S;off=np.abs(xx-65*S+bend*.75)/half;prof=np.clip(1.15-off**2.2,0,1);fade=1-.66*(yy/(300.*S))**1.1;q=st*.80+.44*prof*fade;q*=np.clip(yy/(16.*S),0,1)
place('smear',blood(130,300,(q>.66)&(off<1.2),seed=5),892,436)
q=nd.zoom(np.random.default_rng(92).random((1,30))**1.6,(1,150*S/30),order=1)[0][:150*S];g=np.zeros((220*S,150*S,4));y=np.arange(220*S)/(220*S);n=nz(220*S,150*S,14*S,93)
al=np.clip(1-y[:,None]/(q[None,:]*1.1+.08),0,1)**.7*(.4+.6*n);g[...,0]=40;g[...,1]=32;g[...,2]=16;edge=np.clip(np.minimum(np.arange(150*S),150*S-1-np.arange(150*S))/(16.*S),0,1);g[...,3]=al*edge*210*np.clip(y[:,None]*30,0,1);place('drip',Image.fromarray(g.astype(np.uint8)),520,740)
# bleed colour under alpha, downsample
a=np.array(A).astype(float);al=a[...,3:]/255;b=np.stack([nd.gaussian_filter(a[...,c]*al[...,0],6) for c in range(3)],-1)/(nd.gaussian_filter(al[...,0],6)[...,None]+1e-4);a[...,:3]=np.where(al>.02,a[...,:3],b)
Image.fromarray(np.clip(a,0,255).astype(np.uint8)).resize((1024,1024),Image.LANCZOS).save('/home/claude/bigmoneyyt.github.io/gutswing/assets/world-decals.webp',quality=86,method=6,exact=True)
json.dump({k:[round(v,5) for v in u] for k,u in UV.items()},open('/tmp/decal_uv.json','w'))
bgk=Image.new('RGBA',(1024,1024),(120,128,112,255));bgk.alpha_composite(A.resize((1024,1024)));bgk.save('/tmp/decals.png')
