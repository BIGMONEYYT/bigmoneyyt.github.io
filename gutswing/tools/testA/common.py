import subprocess,time,os,sys
from playwright.sync_api import sync_playwright
ARGS=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-features=WebRtcHideLocalIpsWithMdns']
def serve(peer,web,stubs=''):
    s=subprocess.Popen(['node','srv.cjs',str(peer),str(web)],cwd='/home/claude/gutswing-tools/testA',env={**os.environ,'STUBS':stubs}); time.sleep(1.2); return s
def watch(q,errs,tag=''):
    q.on('console',lambda m:(errs.append(m.text),print(tag,'C',m.type,m.text[:400])) if m.type in('error','warning') and 'GPU stall' not in m.text and 'WebGL' not in m.text else 0); q.on('pageerror',lambda e:(errs.append(str(e)),print(tag,'ERR',e, (e.stack or '')[:600])))
def ready(q,ms=180000): q.wait_for_function("!document.getElementById('screen').disabled||document.getElementById('vrText').textContent==\"DIDN'T LOAD\"",timeout=ms)
