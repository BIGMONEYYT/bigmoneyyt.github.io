import sys,os;sys.path.insert(0,'/home/claude/gutswing-tools/testC');sys.path.insert(0,'/home/claude/gutswing-tools/testA');os.chdir('/home/claude/gutswing-tools/testA')
from common4 import *;from overlay import overlay
s=serve4(9242,9243);errs=[]
try:
 with sync_playwright() as p:
  for lab in('r4','next'):
   b=chrome(p);q=b.new_page();watch(q,errs)
   if lab=='next':overlay(q)
   q.goto('http://localhost:9243/gutswing/?manual');ready(q);print(lab,q.evaluate(open('maps4.js').read()));b.close()
finally:s.kill();print('errors',len(errs))
