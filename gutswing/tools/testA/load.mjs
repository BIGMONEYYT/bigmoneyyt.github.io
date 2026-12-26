// imports the site's modules under node: copied beside our node_modules so bare imports resolve
import fs from 'fs'; import path from 'path'; import { pathToFileURL } from 'url';
const site='/home/claude/bigmoneyyt.github.io/gutswing/js', out='/home/claude/gutswing-tools/testA/.site';
fs.mkdirSync(out,{recursive:true}); fs.writeFileSync(out+'/package.json','{"type":"module"}');
for(const f of fs.readdirSync(site)) if(f.endsWith('.js')) fs.copyFileSync(path.join(site,f),path.join(out,f));
export const load=(f)=>import(pathToFileURL(path.join(out,f)).href);
