import sys;sys.path.insert(0,'/home/claude/gutswing-tools/world');import shoot
from playwright.sync_api import sync_playwright
F="(()=>{const R=%d;const A=AudioContext;window.AudioContext=class extends A{constructor(o){super({...o,sampleRate:R})}}})()"
JS='''async(all)=>{const e=[];window.onerror=m=>e.push(m);const {createAudio,SOUND_NAMES,volumeGain}=await import('/gutswing/js/audio.js');const a=createAudio();a.setVolume(6);await a.ready();await a.unlock();const c=a.context;const an=c.createAnalyser();an.fftSize=32768;const vn=["knuckle_crack","knuckle_roar","knuckle_grunt","tallow_drip","tallow_hiss"];const hs=vn.map(n=>a.has(n))+" "+a.has("nope");vn.forEach(n=>a.play(n,{pos:{x:0,y:1,z:-1},rate:.55}));
 const out=[hs,c.sampleRate,c.state];const P={x:0,y:1,z:-1};
 // tap whatever reaches the speakers
 const orig=AudioNode.prototype.connect;let miss=[];for(const n of SOUND_NAMES){try{if(/ambience|generator/.test(n)){const l=a.loop(n,{pos:P,gain:.5});await new Promise(r=>setTimeout(r,30));l.setGain(.2);l.stop()}else{a.play(n,{pos:P})}}catch(x){miss.push(n+':'+x)}await new Promise(r=>setTimeout(r,20))}
 out.push('sounds '+SOUND_NAMES.length,'failed '+miss.length+' '+miss.join(),'errors '+e.join());for(const v of[0,1,6,10])out.push('vol'+v+'='+(v?(20*Math.log10(volumeGain(v))).toFixed(1)+'dB':volumeGain(v)));a.setVolume(0);a.setHeartbeat(.5);a.setVolume(10);return out.join(' | ')}'''
MEAS='''async()=>{const {renderSound}=await import('/gutswing/js/audio.js');const r=[];for(const n of ['slap_bark','slap_dirt','slap_concrete','slap_metal','slap_wood','slap_bone','slap_meat','hit','burst','scream','monster_growl','monster_windup','monster_step','knuckle_roar','tallow_hiss','wax_drip','bone_grind','menu_open','key']){const v=await renderSound(n);let pk=0,mx=0,hf=0,tot=0;for(const d of v){for(let i=0;i<d.length;i++)pk=Math.max(pk,Math.abs(d[i]));const W=2205;for(let i=0;i+W<=d.length;i+=W/3|0){let s=0;for(let j=0;j<W;j++)s+=d[i+j]*d[i+j];mx=Math.max(mx,Math.sqrt(s/W))}for(let i=1;i<d.length;i++){hf+=(d[i]-d[i-1])**2;tot+=d[i]**2}}r.push(n.padEnd(16)+'peak '+pk.toFixed(2)+'  loudest 50 ms '+(20*Math.log10(mx)).toFixed(1)+' dBFS  brightness '+Math.sqrt(hf/tot).toFixed(3)+'  bad '+v.some(d=>d.some(x=>!isFinite(x))))}return r.join('\\n')}'''
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--autoplay-policy=no-user-gesture-required','--no-proxy-server'])
    for rate in (48000,44100,96000):
        q=b.new_page();q.set_default_timeout(200000);q.on('pageerror',lambda e:print('ERR',e));q.add_init_script(F%rate);q.goto(f'http://127.0.0.1:{shoot.srv.server_port}/tools/audio.html');print(q.evaluate(JS,1))
        if rate==48000:print(q.evaluate(MEAS))
        q.close()
    q=b.new_page();q.set_default_timeout(200000);q.goto(f'http://127.0.0.1:{shoot.srv.server_port}/tools/audio.html');print('OLD');old=MEAS.replace('/gutswing/js/audio.js','/gutswing_r3/audio.js').replace(",'monster_growl','monster_windup','monster_step','knuckle_roar','tallow_hiss','wax_drip','bone_grind','menu_open'",'')
    import shutil;shutil.copy('/home/claude/bigmoneyyt.github.io/gutswing/r/3/js/audio.js','/home/claude/gutswing-tools/testC/old_audio.js');print(q.evaluate(old.replace('/gutswing_r3/audio.js','/tools/testC/old_audio.js')))
    b.close()
