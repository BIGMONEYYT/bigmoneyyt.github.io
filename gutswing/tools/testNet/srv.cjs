const {PeerServer}=require('/home/claude/npmtmp/node_modules/peer');const http=require('http'),fs=require('fs'),path=require('path');
PeerServer({port:9123,host:'127.0.0.1',path:'/',alive_timeout:6000});
const root='/home/claude/bigmoneyyt.github.io';
http.createServer((q,r)=>{const u=q.url.split('?')[0];if(u==='/t.html'){r.setHeader('content-type','text/html');return r.end('<body>')}if(u==='/bans-test.json'){return r.end(global.B||'{"bans":[]}')}if(u==='/setban'){global.B=JSON.stringify({bans:[{id:q.url.split('?')[1],reason:'TEST'}]});return r.end('ok')}
try{const f=fs.readFileSync(path.join(root,u));r.setHeader('content-type',u.endsWith('.js')?'text/javascript':'application/octet-stream');r.end(f)}catch(e){r.statusCode=404;r.end()}}).listen(9124,'127.0.0.1');
