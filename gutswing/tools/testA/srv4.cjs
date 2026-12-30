// like srv.cjs but serves r/4 through the landing page. STUBS=monster,menu forces dev stubs; missing files fall back to them.
const {PeerServer}=require('/home/claude/npmtmp/node_modules/peer');const http=require('http'),fs=require('fs'),path=require('path');
const [P,W]=[+process.argv[2],+process.argv[3]]; if(P) PeerServer({port:P,host:'127.0.0.1',path:'/',alive_timeout:6000});
const root='/home/claude/bigmoneyyt.github.io',stubs='/home/claude/gutswing-tools/stubsA4',force=(process.env.STUBS||'').split(','),live=process.env.REL||'4';
const T={'.js':'text/javascript','.html':'text/html','.json':'application/json','.webp':'image/webp','.png':'image/png'};
http.createServer((q,r)=>{let u=decodeURIComponent(q.url.split('?')[0]);if(u.endsWith('/'))u+='index.html';const b=path.basename(u,'.js');let f=path.join(root,u);
if(process.env.OLDAPE&&/\/r\/4\/(js|assets)\/(ape|rot|gore)[._]/.test(u)) f=path.join(root,u.replace('/r/4/','/r/3/'));
 const s=path.join(stubs,path.basename(u)); if(u.includes('/js/')&&fs.existsSync(s)&&(force.includes(b)||!fs.existsSync(f))) f=s; if(u.endsWith('bans.json')){r.setHeader('content-type','application/json');return r.end('{"bans":[]}')}
 try{let d=fs.readFileSync(f); if(u==='/gutswing/index.html') d=d.toString().replaceAll('r/3/','r/'+live+'/'); if(P&&f.endsWith('peerjs.min.js')) d=d+`;(()=>{const P=window.Peer;window.Peer=class extends P{constructor(i,o){super(i,{...o,host:'localhost',port:${P},path:'/',secure:false,config:{iceServers:[]}})}}})();`;r.setHeader('content-type',T[path.extname(f)]||'application/octet-stream');r.end(d)}catch(e){r.statusCode=404;r.end()}}).listen(W,'127.0.0.1');
