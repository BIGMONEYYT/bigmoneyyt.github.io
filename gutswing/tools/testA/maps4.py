from common4 import *
s=serve4(0,9208); errs=[]
try:
 with sync_playwright() as p:
  b=chrome(p); q=b.new_page(); watch(q,errs); q.goto('http://localhost:9208/gutswing/?manual'); ready(q); print(q.evaluate(open('maps4.js').read()))
finally: s.kill(); print('errors',len(errs))
