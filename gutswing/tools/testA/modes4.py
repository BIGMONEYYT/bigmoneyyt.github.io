from common4 import *
secs=int(sys.argv[1]) if len(sys.argv)>1 else 60
s=serve4(0,9200); errs=[]
RUN=open('modes4.js').read()
import signal
try:
 with sync_playwright() as p:
  b=chrome(p); q=b.new_page(viewport={'width':640,'height':400}); watch(q,errs); t=time.time(); q.goto('http://localhost:9200/gutswing/?manual'); ready(q); print('ready',round(time.time()-t,1),q.inner_text('#vrText'),q.inner_text('#note'))
  assert q.is_enabled('#screen'),errs
  q.evaluate("()=>window.addEventListener('error',e=>console.warn('ERRAT',e.filename,e.lineno,e.colno,e.error&&e.error.stack))")
  q.fill('#name','Tester'); q.click('#where [data-v=solo]'); q.click('#screen')
  for m in (sys.argv[2].split(',') if len(sys.argv)>2 else ['LOBBY','CASUAL-forest','CASUAL-ward','CASUAL-monster','TAG','INFECTION','ROT']): print(q.evaluate(RUN,[m,secs]))
finally: s.kill(); print('errors',len(errs),errs[:3])
