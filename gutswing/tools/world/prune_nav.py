# final pass: drop any link/node that the shipped NavGraph rejects
import shoot,json
from playwright.sync_api import sync_playwright
F='/home/claude/gutswing-next/assets/world.json'
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-proxy-server']);pg=b.new_page();pg.set_default_timeout(200000)
    pg.goto(f'http://127.0.0.1:{shoot.srv.server_port}/tools/view.html');pg.wait_for_function('window.ready')
    ok=pg.evaluate('''async()=>{const {NavGraph}=await import('/gutswing/js/bots.js');const {Collider}=await import('/gutswing/js/locomotion.js');const G=new NavGraph(w,new Collider(w.colliderGeometry,w.surfaceOf));return w.nav.links.map(([i,j])=>G.leg(i,j).ok&&G.leg(j,i).ok)}''');b.close()
J=json.load(open(F));N=J['nav'];L=[l for l,o in zip(N['l'],ok) if o];n=len(N['p']);par=list(range(n))
def f(x):
    while par[x]!=x:par[x]=par[par[x]];x=par[x]
    return x
for i,j in L:par[f(i)]=f(j)
from collections import Counter
m=Counter(f(i) for i in range(n)).most_common(1)[0][0];keep=[i for i in range(n) if f(i)==m];mp={k:q for q,k in enumerate(keep)}
print('dropped nodes',[(N['p'][i],N['a'][i]) for i in range(n) if i not in mp],'links',len(N['l'])-len(L))
J['nav']={k:[N[k][i] for i in keep] for k in 'pna'};J['nav']['l']=[[mp[i],mp[j]] for i,j in L if i in mp and j in mp];json.dump(J,open(F,'w'),separators=(',',':'))
S=[J['spawn']['lobby'],*J['spawn']['forest'],*J['spawn']['ward']];P=[(J['nav']['p'][i]) for i in range(len(keep)) if J['nav']['n'][i][1]>.7]
near=lambda q:min(sum((a-b)**2 for a,b in zip(q,x))**.5 for x in P)
print('nearest floor node: spawns max %.2f gens %s exits %s'%(max(near(s['pos']) for s in S),[round(near(g['pos']),2) for g in J['generators']],[round(near(e['pos']),2) for e in J['exits']]))
