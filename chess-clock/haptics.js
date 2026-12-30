// A small vibration on every press. Android: the vibration motor. iPhone: Safari has no vibration
// command, but a real tap on a label wired to a switch gives a tick, so each button gets an
// invisible label. Never lay the switch itself over a button: it grabs swipes and the page can't scroll.
(()=>{
const off=()=>{try{return localStorage.shelfBuzz=='0'}catch{}},ios=!navigator.vibrate&&/iPhone/.test(navigator.userAgent)&&'switch'in HTMLInputElement.prototype;
const DOWN='[data-n].w,[data-n].b,canvas,.hit',PRESS='button,a[href],summary,select,label,input[type=checkbox],input[type=radio],[role=button]',v=n=>{if(!off())try{navigator.vibrate?.(n)}catch{}};
window.canBuzz=ios||!!navigator.vibrate&&matchMedia('(pointer:coarse)').matches;
if(navigator.vibrate){
 // things you play fire on touch; buttons fire on the finished tap, so scrolling past them stays quiet
 addEventListener('pointerdown',e=>{if(e.target.closest?.(DOWN))v(14)},true);
 addEventListener('click',e=>{const t=e.target;if(e.isTrusted&&t.closest?.(PRESS)&&!t.closest(DOWN))v(18)},true);
 let last='';addEventListener('input',e=>{const t=e.target;if(t.type!='range')return;const k=Math.round((t.value-t.min)/((t.max||100)-t.min)*20);if(k!==last){last=k;v(6)}},true);
}
if(!ios)return;
const st=document.createElement('style');st.textContent=':where(button,a[href],summary){position:relative}:where(button,a[href],summary,[data-n].w,[data-n].b){isolation:isolate}label.hz{all:initial;pointer-events:inherit!important;position:absolute!important;inset:0!important;margin:0!important;padding:0!important;opacity:0!important;z-index:9;display:block!important;cursor:pointer;-webkit-tap-highlight-color:transparent}label.hz>input{all:initial;-webkit-appearance:auto!important;appearance:auto!important;position:absolute!important;left:50%!important;top:50%!important;width:1px!important;height:1px!important;min-width:0!important;min-height:0!important;margin:0!important;visibility:hidden!important;pointer-events:none!important}:disabled>label.hz,.hzoff label.hz{display:none!important}';document.head.append(st);
let q=0;const scan=()=>{q=0;document.documentElement.classList.toggle('hzoff',!!off());document.querySelectorAll('button,a[href],summary,[data-n].w,[data-n].b').forEach(b=>{if(b.lastElementChild?.className=='hz'||b.querySelector(':scope>.hz'))return;const l=document.createElement('label'),i=document.createElement('input');l.className='hz';l.setAttribute('aria-hidden','true');i.type='checkbox';i.setAttribute('switch','');i.className='hzi';i.tabIndex=-1;l.append(i);b.append(l)})},ask=()=>{q=q||requestAnimationFrame(scan)};
// the tap belongs to the button underneath, so pass it on and keep the switch itself out of sight of the page
let dx=0,dy=0,w=null;const pass=()=>{const p=w;w=null;if(!p)return;const[b,e]=p;if(!b.disabled)b.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,composed:true,view:window,detail:e.detail||1,clientX:e.clientX,clientY:e.clientY,button:0}));ask()};
addEventListener('pointerdown',e=>{dx=e.clientX;dy=e.clientY},true);
// order: finger tap on the label, the switch flips (that is the tick), then the button does its job
addEventListener('click',e=>{const t=e.target;if(t.className=='hzi')return e.stopImmediatePropagation();if(t.className!='hz')return;e.stopImmediatePropagation();if(Math.hypot(e.clientX-dx,e.clientY-dy)>14)return e.preventDefault();pass();if(t.parentElement){w=[t.parentElement,e];setTimeout(pass)}},true);
addEventListener('input',e=>{if(e.target.className=='hzi')e.stopImmediatePropagation()},true);
addEventListener('change',e=>{if(e.target.className=='hzi'){e.stopImmediatePropagation();pass()}},true);
new MutationObserver(ask).observe(document.documentElement,{childList:true,subtree:true});addEventListener('storage',ask);addEventListener('change',e=>{if(e.target.className!='hzi')setTimeout(ask)});addEventListener('DOMContentLoaded',scan);ask();
})();
