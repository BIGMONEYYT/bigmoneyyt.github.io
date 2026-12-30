// like load.mjs, for r/4
import fs from 'fs'; import path from 'path'; import { pathToFileURL } from 'url';
const site=process.env.JS||'/home/claude/bigmoneyyt.github.io/gutswing/r/4/js', out='/home/claude/gutswing-tools/testA/.site4'+(process.env.TAG||'');
fs.mkdirSync(out,{recursive:true}); fs.writeFileSync(out+'/package.json','{"type":"module"}');
for(const f of fs.readdirSync(site)) if(f.endsWith('.js')) fs.copyFileSync(path.join(site,f),path.join(out,f));
export const load=(f)=>import(pathToFileURL(path.join(out,f)).href);
