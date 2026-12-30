# renders j4_port.js, grades and writes assets/portrait_<id>.webp
import io,base64,numpy as np
from PIL import Image,ImageFilter
from shot import run
OUT='/home/claude/bigmoneyyt.github.io/gutswing/r/4/assets/'
G=dict(choirmaw=((58,70,58),.40,.36),knucklewright=((74,58,42),.46,.42),tallow=((96,58,22),.50,.30))
r=run(open('j4_port.js').read())
for (k,(c,cx,cy)),x in zip(G.items(),r):
    im=Image.open(io.BytesIO(base64.b64decode(x['url'].split(',')[1]))).convert('RGB'); a=np.asarray(im).astype(float); W,H=im.size; bg=a[4,4]; y,x_=np.mgrid[0:H,0:W]
    m=np.clip(np.abs(a-bg).max(2)/10,0,1); m=np.asarray(Image.fromarray((m*255).astype('u1')).filter(ImageFilter.GaussianBlur(1.0))).astype(float)/255
    rng=np.random.RandomState(1); n=sum(np.asarray(Image.fromarray((rng.rand(H//s+1,W//s+1)*255).astype('u1')).resize((W,H),Image.BICUBIC)).astype(float)/255*w for s,w in((190,.55),(80,.28),(34,.17)))
    d=np.hypot((x_/W-cx)*.9,y/H-cy); back=np.array(c)[None,None]*np.clip(1-d*1.5,0,1)[...,None]**1.6*(.55+.9*n)[...,None]+bg*.8
    o=a*m[...,None]+back*(1-m)[...,None]; blur=np.asarray(Image.fromarray(np.clip(o,0,255).astype('u1')).filter(ImageFilter.GaussianBlur(22))).astype(float); o=o+np.clip(blur-40,0,255)*.28
    v=np.clip(1.12-.75*np.hypot(x_/W-.5,(y/H-.46)*1.05)**1.7*2.0,.25,1); o=o*v[...,None]+rng.normal(0,3.2,(H,W,1))
    Image.fromarray(np.clip(o,0,255).astype('u1')).resize((512,640),Image.LANCZOS).save(OUT+'portrait_%s.webp'%k,quality=84,method=6)
Image.fromarray(np.concatenate([np.asarray(Image.open(OUT+'portrait_%s.webp'%k).convert('RGB')) for k in G],1)).save('shots/u4_portraits.png')
