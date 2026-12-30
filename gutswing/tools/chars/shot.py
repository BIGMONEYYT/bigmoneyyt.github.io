# usage: shot.py out.png cols w h  < js returning array of {url}
import sys,base64,io,subprocess,os,time,json
from playwright.sync_api import sync_playwright
from PIL import Image
import http.server,threading,functools
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(s,*a): pass
def run(js,out=None,cols=3,quiet=False):
    srv=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Q,directory='/home/claude')); threading.Thread(target=srv.serve_forever,daemon=True).start()
    with sync_playwright() as p:
        b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']); pg=b.new_page()
        errs=[]; pg.on('console',lambda m:(m.type in('error','warning') and 'GPU stall' not in m.text and errs.append(m.text[:1500]))); pg.on('pageerror',lambda e:errs.append('PAGE '+str(e)[:800]))
        pg.goto(f'http://127.0.0.1:{srv.server_port}/gutswing-tools/chars/viewer.html'); pg.wait_for_timeout(500)
        try: pg.wait_for_function('window.ready',timeout=20000)
        except Exception: print(errs); raise SystemExit(1)
        try: r=pg.evaluate('async()=>{await window.ready;'+js+'}')
        except Exception as e: print('ERR',str(e)[:900]); r=None
        for e in errs[:6]: print('CONSOLE',e)
        b.close()
    srv.shutdown()
    if out and r:
        im=[Image.open(io.BytesIO(base64.b64decode(x['url'].split(',')[1]))).convert('RGB') for x in r]; w,h=im[0].size; rows=(len(im)+cols-1)//cols; o=Image.new('RGB',(w*cols,h*rows))
        for i,x in enumerate(im): o.paste(x,(i%cols*w,i//cols*h))
        o.save(out); print([(x['calls'],x['tris']) for x in r])
    return r
if __name__=='__main__':
    pre=sys.argv[5] if len(sys.argv)>5 else ''
    src=pre+(open(sys.argv[4]).read() if len(sys.argv)>4 else sys.stdin.read())
    r=run(src,sys.argv[1] if sys.argv[1]!='-' else None,int(sys.argv[2]) if len(sys.argv)>2 else 3)
    if sys.argv[1]=='-': print(json.dumps(r,indent=1)[:6000])
