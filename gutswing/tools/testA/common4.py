from common import *
import os
def serve4(peer,web,stubs=os.environ.get('STUBS','')):
    s=subprocess.Popen(['node','srv4.cjs',str(peer),str(web)],cwd='/home/claude/gutswing-tools/testA',env={**os.environ,'STUBS':stubs}); time.sleep(1.2); return s
def chrome(p,extra=[]): return p.chromium.launch(executable_path='/usr/bin/google-chrome',args=ARGS+['--autoplay-policy=no-user-gesture-required']+extra)
