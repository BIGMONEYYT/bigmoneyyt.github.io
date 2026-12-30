// A small vibration on every press. Android: the vibration motor. iPhone: Safari has no vibration
// command, but a finger that lands on a real switch gives a tick, so each button gets an invisible one.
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
const st=document.createElement('style');st.textContent=':where(button,a[href],summary){position:relative}:where(button,a[href],summary,[data-n].w,[data-n].b){isolation:isolate}input.hz{all:initial;pointer-events:inherit!important;-webkit-appearance:auto!important;appearance:auto!important;position:absolute!important;inset:0!important;width:100%!important;height:100%!important;min-width:0!important;min-height:0!important;max-width:none!important;margin:0!important;padding:0!important;border:0!important;opacity:0!important;z-index:9;display:block!important;cursor:pointer;touch-action:inherit;-webkit-tap-highlight-color:transparent}:disabled>input.hz,.hzoff input.hz{display:none!important}';document.head.append(st);
let q=0;const scan=()=>{q=0;document.documentElement.classList.toggle('hzoff',!!off());document.querySelectorAll('button,a[href],summary,[data-n].w,[data-n].b').forEach(b=>{if(b.lastElementChild?.className=='hz'||b.querySelector(':scope>.hz'))return;const i=document.createElement('input');i.type='checkbox';i.setAttribute('switch','');i.className='hz';i.tabIndex=-1;i.setAttribute('aria-hidden','true');b.append(i)})},ask=()=>{q=q||requestAnimationFrame(scan)};
// the tap belongs to the button underneath, so pass it on and keep the switch itself out of sight of the page
addEventListener('click',e=>{const t=e.target;if(t.className!='hz')return;e.stopImmediatePropagation();const b=t.parentElement;if(b&&!b.disabled)b.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,composed:true,view:window,detail:e.detail||1,clientX:e.clientX,clientY:e.clientY,button:0}));ask()},true);
for(const k of['input','change'])addEventListener(k,e=>{if(e.target.className=='hz')e.stopImmediatePropagation()},true);
new MutationObserver(ask).observe(document.documentElement,{childList:true,subtree:true});addEventListener('storage',ask);addEventListener('change',e=>{if(e.target.className!='hz')setTimeout(ask)});addEventListener('DOMContentLoaded',scan);ask();
})();
