import shoot
js='''async()=>{const {NavGraph}=await import('/gutswing/js/bots.js');const {Collider}=await import('/gutswing/js/locomotion.js');const c=new Collider(w.colliderGeometry,w.surfaceOf);const t=performance.now(),G=new NavGraph(w,c);let ok=0;for(const[i,j]of w.nav.links)if(G.leg(i,j).ok&&G.leg(j,i).ok)ok++;
const lab=new Int32Array(G.n).fill(-1),sz=[];for(let i=0;i<G.n;i++){if(lab[i]>=0)continue;const st=[i];lab[i]=1;let s=0;while(st.length){const x=st.pop();s++;for(const y of G.adj[x])if(lab[y]<0&&G.leg(x,y).ok&&G.leg(y,x).ok){lab[y]=1;st.push(y)}}sz.push(s)}
const ar={};for(const n of w.nav.nodes)ar[n.area]=(ar[n.area]||0)+1;const out=['A NavGraph: nodes '+G.n+' '+JSON.stringify(ar)+' links ok '+ok+'/'+w.nav.links.length+' components '+sz.sort((a,b)=>b-a).slice(0,5)+' in '+(performance.now()-t|0)+'ms'];
// PVS: render with table vs everything shown; count differing pixels
const gl=R.getContext(),px=()=>{const b=new Uint8Array(1100*700*4);gl.readPixels(0,0,1100,700,gl.RGBA,gl.UNSIGNED_BYTE,b);return b};let worst=0,bad=0,k=0,mx=0;const W=w.nav.nodes.filter(n=>n.area==='ward'&&n.n.y>.7);
for(let i=0;i<W.length;i+=Math.ceil(W.length/70)){const n=W[i],a=i*2.4,p=[n.p.x,n.p.y+.9,n.p.z],q=[p[0]+Math.cos(a),p[1]+.05,p[2]+Math.sin(a)];const r=shot(p,q,95);mx=Math.max(mx,r.draws);const A=px();const hid=[];w.group.traverse(o=>{if(o.name&&o.name.startsWith('ward')&&!o.visible){hid.push(o);o.visible=true}});R.render(scene,cam);const B=px();let d=0;for(let j=0;j<A.length;j+=4)if(Math.abs(A[j]-B[j])+Math.abs(A[j+1]-B[j+1])+Math.abs(A[j+2]-B[j+2])>24)d++;d/=770000;k++;if(d>.0005)bad++;worst=Math.max(worst,d)}
out.push('PVS: '+k+' views, '+bad+' with >0.05% wrong pixels, worst '+(worst*100).toFixed(3)+'%, max draws '+mx);return out.join('\\n')}'''
shoot.run([],js=js)
