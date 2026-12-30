import os,mimetypes
N='/home/claude/gutswing-next/'
def overlay(q):
    for d in('js','assets'):
        for f in os.listdir(N+d):
            p=N+d+'/'+f
            def mk(p): return lambda r: r.fulfill(body=open(p,'rb').read(),content_type='text/javascript' if p.endswith('.js') else 'application/json' if p.endswith('.json') else 'image/webp' if p.endswith('.webp') else 'application/octet-stream')
            q.route('**/r/4/'+d+'/'+f,mk(p))
