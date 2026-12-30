import { createApe } from './ape.js';
export const MONSTERS=[{id:'choirmaw',name:'Choirmaw',blurb:'',home:'ward',color:0xd8cdb8},{id:'knucklewright',name:'Knucklewright',blurb:'',home:'forest',color:0x6a5a4a},{id:'tallow',name:'Tallow',blurb:'',home:'both',color:0xe0d090}];
export async function loadMonster(){}
export function createMonsterBody(kind,{local=false}={}){const a=createApe({color:MONSTERS.find(m=>m.id===kind).color,local});a.setMouth=()=>{};a.kind=kind;return a;}
