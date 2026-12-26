import sys,json,http.server,threading,functools,os
from playwright.sync_api import sync_playwright
from PIL import Image
import io
R='/home/claude/bigmoneyyt.github.io';TL='/home/claude/gutswing-tools'
class H(http.server.SimpleHTTPRequestHandler):
    def translate_path(s,p):
        p=p.split('?')[0]; 
        if p.startswith('/tools'): return TL+p[6:]
        q=p.replace('/gutswing/','/',1); n='/home/claude/gutswing-next'+q
        return n if os.path.exists(n) else R+'/gutswing/r/1'+q
    def log_message(s,*a):pass
    extensions_map={**http.server.SimpleHTTPRequestHandler.extensions_map,'.js':'text/javascript','.webp':'image/webp'}
srv=http.server.ThreadingHTTPServer(('127.0.0.1',0),H);threading.Thread(target=srv.serve_forever,daemon=True).start()
V={'lobby':[([0,1.1,3.2],[0,1.6,-6]),([0,1.1,3.2],[-5,1.1,-1.5]),([3.2,.6,2],[-4,2.4,-3]),([-3,5.6,3],[3,4,-5]),([0,1.1,0],[.5,13,-1]),([-2,1.1,-4],[8,1.4,0])],
'forest':[([-.4,1.1,-28],[0,2.2,-60]),([5,1.0,-44],[-1,2.6,-60]),([-16,1.1,-56],[4,6,-75]),([18,7,-70],[-10,4,-55]),([26,1.1,-52],[-10,3,-50]),([-8,1.1,-80],[-30,3,-72])],
'tunnel':[([0,1.1,-8],[4,1.2,-13]),([5.8,1.1,-17],[1,1.2,-24]),([12,1.1,3],[17,1.2,5.4]),([20,1.2,2],[26,1.2,0])],
'ward':[([25.2,1.1,0],[34,1.4,0]),([33,1.1,-5],[25,1.2,4]),([35.7,1.1,-7],[35.7,1.2,8]),([38,1.1,4],[45,2.5,-3]),([48.5,1.1,4.4],[49,5,-4]),([35.2,.6,-10],[44,1.2,-14]),([47,5.3,-9.5],[56,5.2,-14]),([42,5.3,-6.6],[42,3,2])]}
def run(sets,html='view.html',out='/tmp/s_',views=None,js=None):
    with sync_playwright() as p:
        b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-proxy-server'])
        pg=b.new_page(viewport={'width':1100,'height':700});pg.set_default_timeout(280000)
        pg.on('console',lambda m:print('CON',m.text[:300]) if m.type in('error','warning') and 'GPU stall' not in m.text else 0);pg.on('pageerror',lambda e:print('ERR',e))
        pg.goto(f'http://127.0.0.1:{srv.server_port}/tools/{html}');pg.wait_for_function('window.ready');print('load ms',pg.evaluate('loadMs'))
        if js:print(pg.evaluate(js))
        for s in sets:
            ims=[]
            for i,v in enumerate((views or V)[s]):
                r=pg.evaluate('a=>shot(...a)',list(v));pg.wait_for_timeout(30);im=Image.open(io.BytesIO(pg.screenshot())).convert('RGB');im.save(f'{out}{s}{i}.png');ims.append(im);print(s,i,r)
            W=2 if len(ims)<=6 else 3;n=len(ims);t=Image.new('RGB',(W*900,((n+W-1)//W)*573))
            for i,im in enumerate(ims):t.paste(im.resize((900,573)),((i%W)*900,(i//W)*573))
            t.save(f'{out}{s}.png')
        b.close()
if __name__=='__main__':run(sys.argv[1:] or list(V))
