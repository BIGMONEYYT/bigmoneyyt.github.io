import {ss,mix,V} from './lib.mjs';
// moon + dusk sky (linear radiance)
export const SUN={d:V.norm([.52,.70,.38]),c:[.24,.33,.43]};
export function skyRad(x,y,z){const r=skyRaw(x,y,z);return[r[0]*.58,r[1]*.58,r[2]*.60]}
function skyRaw(x,y,z){const w=ss(-.5,1,-x*.9+z*.1),u=Math.max(y,0);const h=[mix(.20,.72,w),mix(.17,.30,w),mix(.23,.14,w)],t=[.10,.155,.23];const k=Math.pow(1-u,2.2);return y<-.05?[.05,.05,.06]:[mix(t[0],h[0],k),mix(t[1],h[1],k),mix(t[2],h[2],k)]}
export function ambient(x,y,z){
 if(z<-21)return{sky:true,far:40,d:4,c:[0,0,0],b:[.05,.06,.075]};
 if(x>23.5)return{far:3,d:1.5,c:[.044,.058,.045],b:[.044,.056,.043]};
 if(Math.hypot(x,z)<8.6){const k=ss(0,13,y);const c=[mix(.030,.022,k),mix(.025,.030,k),mix(.027,.042,k)];return{far:4,d:1.8,c,b:c}}
 if(x>8){const c=[.075,.10,.08];return{far:3,d:1.2,c,b:c}}
 const c=[.085,.095,.12];return{far:3,d:1.2,c,b:c}}
export const lamps=[];
export const lamp=(p,c,r,o={})=>lamps.push({p,c:p[0]>23.5&&p[2]>-20?c.map(q=>q*.47):c,r,...o});
