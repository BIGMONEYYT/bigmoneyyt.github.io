from common import *
s=serve(0,9136,sys.argv[1]); errs=[]
JS=open(sys.argv[2]).read()
try:
 with sync_playwright() as p:
  b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=ARGS); q=b.new_page(viewport={'width':960,'height':600}); watch(q,errs); q.goto('http://localhost:9136/gutswing/?manual'); ready(q)
  q.click('#where [data-v=solo]'); q.click('#screen')
  n=q.evaluate("async()=>{const AsyncFunction=(async()=>{}).constructor; window.shots=await (new AsyncFunction('g',"+repr(JS)+"))(window.__gut); return shots.length}")
  for i in range(n):
    q.evaluate("async i=>{const c=await shots[i](); }",i); d=q.evaluate("i=>{const g=__gut;g.render();return document.getElementById('view').toDataURL('image/jpeg',.9)}",i)
    import base64; open(f'/tmp/s{i}.jpg','wb').write(base64.b64decode(d.split(',')[1])); print('shot',i,q.evaluate("[__gut.renderer.info.render.calls,__gut.renderer.info.render.triangles,window.note_]"))
finally: s.kill(); print('errors',len(errs))
