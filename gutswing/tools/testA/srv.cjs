// site server for tests. STUBS=world,ape or STUBS=all forces dev stubs; missing files fall back to stubs.
const {PeerServer}=require('/home/claude/npmtmp/node_modules/peer');const http=require('http'),fs=require('fs'),path=require('path');
const [P,W]=[+process.argv[2]||9133,+process.argv[3]||9134]; if(P) PeerServer({port:P,host:'127.0.0.1',path:'/',alive_timeout:6000});
const root='/home/claude/bigmoneyyt.github.io',stubs='/home/claude/gutswing-tools/stubsA',force=(process.env.STUBS||'').split(',');
const T={'.js':'text/javascript','.html':'text/html','.json':'application/json','.webp':'image/webp','.png':'image/png'};
http.createServer((q,r)=>{let u=decodeURIComponent(q.url.split('?')[0]);if(u.endsWith('/'))u+='index.html';const b=path.basename(u,'.js');let f=path.join(root,u);
 const s=path.join(stubs,path.basename(u)); if(u.includes('/js/')&&fs.existsSync(s)&&(force.includes('all')||force.includes(b)||!fs.existsSync(f))) f=s; if(u==='/iwer.js') f='/home/claude/gutswing-tools/testA/node_modules/iwer/build/iwer.min.js'; if(u.endsWith('bans.json')){r.setHeader('content-type','application/json');return r.end('{"bans":[]}')}
 try{let d=fs.readFileSync(f); if(P&&f.endsWith('peerjs.min.js')) d=d+`;(()=>{const P=window.Peer;window.Peer=class extends P{constructor(i,o){super(i,{...o,host:'localhost',port:${P},path:'/',secure:false,config:{iceServers:[]}})}}})();`;r.setHeader('content-type',T[path.extname(f)]||'application/octet-stream');r.end(d)}catch(e){r.statusCode=404;r.end()}}).listen(W,'127.0.0.1');
