# GUTSWING v0.1 - WebXR prototype contract
Site root: /home/claude/bigmoneyyt.github.io/gutswing/ (static GitHub Pages; no build step, no network requests off-site, relative URLs only).
Dev tools/build scripts/tests go in /home/claude/gutswing-tools/ (NOT in the site). DO NOT git commit or push. Only edit files you own.
Target: Meta Quest 2/3 browser WebXR, 72 fps. Budget whole frame: <=130 draw calls, <=450k tris, no realtime shadows, no post-processing, MSAA on, foveation on. No per-frame allocations in hot loops.
three r180 via importmap: "three" -> ./vendor/three.module.min.js ; "three-mesh-bvh" -> ./vendor/three-mesh-bvh.js
Units metres, Y up, -Z forward. Original art only: never copy Gorilla Tag meshes, names, logos, maps.
Tone: splatstick horror. Gore only between cartoon-proportioned apes/monsters. No blood on the player's view/camera. No humans.

## Quality bar (the user is very picky)
No blocky primitive look, no floaty/broken arms, no "AI slop". Organic sculpted forms, confident silhouettes, baked AO in vertex colours, coherent materials. Render screenshots, LOOK at them with Read, and iterate until they are truly good.

## A - core & gameplay. Owns: index.html, js/main.js, js/locomotion.js, js/xrinput.js, js/modes.js, js/bots.js, js/settings.js
## B - characters & gore. Owns: js/ape.js, js/monster.js, js/gore.js, assets/*.bin|*.glb|*.json|*.png for characters
## C - world, lobby, computer, audio. Owns: js/world.js, js/terminal.js, js/audio.js, world assets

### B exports
ape.js: `await loadApe()`; `createApe({color:0x..., local:false})` -> {
  group: Object3D (world-space root, add to scene),
  update(dt, pose) pose={head:{pos:Vector3,quat:Quaternion}, left:{pos,quat}, right:{pos,quat}, fingers?:{left:{index,grip,thumb},right:{...}} 0..1} all WORLD space. Hands go exactly at pose hand positions (palm centre). Two-bone IK, elbows out/down, arm never stretches: if out of reach the shoulder/clavicle leans, then hand stays at pose.
  setColor(hex), setInfected(bool) (rot look: exposed ribs, fungus, glowing eyes), setBlood(0..1) (blood on hands/forearms),
  sever('left'|'right') / regrow(side) (arm becomes jagged bone claw with the SAME reach), wound(worldPoint, amount), setVisible(bool), dispose() }
  local:true = the player's own body seen in first person: head hidden, torso+arms visible and correct when looking down.
  Hand quaternion convention: three.js grip space (controller.grip): B must map to palm so a relaxed controller grip gives natural palm-down fists/hands. Hands have thumb + 2 thick fingers.
  Proportions: head-centre to ground ~ player real; arms long: usable reach 1.5 m from head centre max; hand contact sphere radius 0.05; head collider radius 0.15; body capsule r 0.15 h 0.5 below head. No legs needed below hips? -> give a gorilla torso with short tucked legs like a fan game ape.
monster.js: `await loadMonster()`; `createMonster()` (Choirmaw: tall thin pale ape-thing whose ribcage opens sideways as a second mouth with rows of small teeth; readable at 30 m) -> { group, update(dt, {pos, vel, yaw, state:'idle'|'stalk'|'chase'|'scream'|'attack', climbNormal?}), setMouth(0..1), dispose }  Limb animation procedural with planted hands/feet (no sliding).
gore.js: `createGore(scene, world)` -> { hit(point, dir, power 0..1, color?), burst(apeOrPos, dir, color) (whole body splits: chunks, ribs, spine, limbs + blood), limb(point, dir, color, side), update(dt), setLevel('goo'|'bloody'|'feral'), clear() }
  Pools only: 40 chunks, 80 wall/floor splats (instanced decals that fade wet red -> brown), 300 instanced blood droplets. Chunks bounce with world.raycast then sleep.
  gore levels: goo = neon slime no body parts; bloody = blood no severed pieces; feral = everything.

### C exports
world.js: `await buildWorld(scene, renderer)` -> {
  colliderGeometry: BufferGeometry (indexed, static, world space, watertight-ish, simplified), surfaceOf(faceIndex) -> {type:'bark'|'concrete'|'bone'|'metal'|'meat'|'ice'|'wood'|'dirt', slip:number|null}  (slip null => default),
  spawn: {lobby:{pos,yaw}, forest:{pos,yaw}[], ward:{pos,yaw}[]}, nav: {nodes:[{p:Vector3, n:Vector3 surface normal, area:'lobby'|'forest'|'ward'}], links:[[i,j]...]} dense graph incl. tree trunks/branches/walls/ceilings so bots can climb,
  areaAt(pos)-> 'lobby'|'forest'|'ward', generators:[{pos, setProgress(0..1), setOn(bool), object}], exits:[{pos,setOpen(bool)}], terminalPos, mirror?, killY, update(dt, playerPos), raycast(origin,dir,maxDist)-> {point,normal,distance,faceIndex}|null }
  Places joined physically by tunnels (no loading): The Stump (hollow giant tree lobby w/ climbing playground), Gutterwood (dead forest, tall climbable trees, branches), Ward Nine (abandoned ape hospital, 2 floors, vents, loops, sick green + emergency red).
  Spawn floors at y=0-ish. Baked-look lighting in vertex colours/procedural canvas textures (generated once), fog, max 1 directional + 1 hemisphere light, distance culling per area.
terminal.js: `createTerminal(world, settings, handlers)` -> { group, update(dt, handPositions:[Vector3,Vector3]) , press(key), setStatus(text) } GUTS-OS computer: beige curved green CRT (canvas texture), big physical keys pressed by hands/finger tips with travel + click + debounce. Tabs: MODE (CASUAL/TAG/INFECTION/ROT), COLOR (R G B 0-9), TURN (SNAP/SMOOTH/OFF + speed), GORE (GOO/BLOODY/FERAL), ROOM ("PRIVATE ROOMS COMING NEXT UPDATE"), HELP. Calls settings.set(key,val) and handlers.startMode(id).
audio.js: `createAudio()` -> { unlock(), setListener(camera), play(name, {pos?, gain?, rate?}), loop(name,{pos|object,gain})->{setGain,setPos,stop}, setHeartbeat(0..1) } All synthesised WebAudio (no files). names: slap_bark slap_concrete slap_metal slap_meat slap_dirt slap_wood slap_bone, hit, crack, tear, splat, burst, scream, ribs_creak, hum, tag, round_start, round_end, key, gen_on, generator, ambience_lobby, ambience_forest, ambience_ward

### A details
settings.js: `settings.get(k)`, `set(k,v)`, `on(k,fn)`; persisted in localStorage (try/catch). keys: mode turnMode turnSpeed gore colorR colorG colorB (0-9) vignette
locomotion.js: faithful port of /home/claude/another-axiom/gorillalocomotion/Player.cs using three-mesh-bvh sphere casts. Real prefab values: velocityHistorySize 8, maxArmLength 1.5, unStickDistance 1, velocityLimit 0.4, maxJumpSpeed 6.5, jumpMultiplier 1.1, minimumRaycastDistance 0.05, defaultSlideFactor 0.03, defaultPrecision 0.995; mass 1, drag 0, gravity 9.81, zero-friction body, head r .15, body capsule r .15 h .5. Infected: mult 1.3 / max 8.5.
Every module must handle missing siblings gracefully only during dev; final code assumes contract.

## ADDENDUM 2 - MULTIPLAYER (user request, now part of v0.1)
- Players: up to 10 per room. Public rooms fill with bots up to 6 total apes; a bot leaves whenever a real player joins. PRIVATE ROOMS (code) HAVE ZERO BOTS, ever. settings/const BOTS_ENABLED in bots.js so bots can later be removed in one line. In a private room alone, TAG etc. wait for 2+ players (Casual always works); Rot with no bots needs 2+ and one PLAYER becomes the monster/hunter (use ape setInfected look for a player-hunter; AI Choirmaw may still hunt since it is a monster, not a bot: default = AI Choirmaw hunts).
- Bots must be genuinely good: predictive interception, juking, breaking line of sight, climbing to escape, teamwork (split up in infection, some do generators in Rot), human reaction delay 180-350 ms, mistakes occasionally, varied skill/personality. No cheating speed, no wall knowledge beyond recent sight/sound.
- HOST AUTHORITY: whoever hosts the room runs modes.js + bots + monster. Others send pose + requests. Solo/offline = you are the host with no peers; same code path.
- net.js (owned by the lead, not by you) exports `createNet({getProfile})` -> {
   state:'offline'|'connecting'|'online', isHost, room:{code, private}|null, myId, peers: Map<id,{id,name,color:[r,g,b],lastSeen}>,
   joinPublic(), joinPrivate(code), leave(),
   sendPose(Float32Array|plain pose) called at 20 Hz: {h:[x,y,z,qx,qy,qz,qw], l:[...], r:[...], f:[li,lg,lt,ri,rg,rt], s:flags},
   getPose(id, outPose) -> bool  (interpolated ~100 ms behind; fills {head,left,right,fingers} contract pose),
   sendEvent(type, data, toId?) (reliable; to host when toId omitted and we are a client; to everyone when host), 
   setWorldState(obj) host only (<=10 Hz reliable-latest snapshot: mode, phase, timer, roles, scores, generators, exits),
   setNpcPoses([{id,kind:'bot'|'monster',name,color,pose|monsterState}]) host only 15 Hz; getNpc(id,out), npcs Map on clients,
   on(evt, fn): 'join','leave','event'(type,data,fromId),'world'(obj),'host'(isHost, lastWorld),'status'(text),'kicked'(reason),
   kick(id), players(): [{id,shortId,name,isHost,isMe}] }
- A must structure modes.js as: HostSim (authoritative, serialisable world state, can be restored from lastWorld on host migration) + ClientView (applies world + events). Player-vs-player hits/tags: client detects its own hand touching someone, sends event 'hit' {target, side, power, point, dir}; host validates distance generously (<=0.9 m allowing latency) + cooldown and broadcasts 'fx' events (hit, sever, burst, tag, respawn...) that everyone renders with gore/audio.
- main.js: landing page asks once for "META USERNAME" (typed; web pages cannot read it), stored locally, editable; note under it: "Use your headset username, not your real name". Then PLAY ONLINE (public) / private code field / ENTER VR. Name tags float above other players' heads (canvas sprite, readable to 12 m, hidden in Hunt-like situations not needed).
- URL ?room=CODE joins that private room after pressing play.
- terminal.js (C): ROOM tab now REAL: type a 4-10 char code with a full letters+digits keyboard, ENTER -> handlers.joinPrivate(code); RANDOM -> handlers.joinPrivate(random 6 chars); PUBLIC -> handlers.joinPublic(); LEAVE. New PLAYERS tab lists name + short ID + (HOST), select one -> KICK (only if handlers.isHost()) and MUTE-not-applicable. handlers.getStatus() -> {state, code, private, players:[...], isHost}. MODE changes only by host (show HOST PICKS THE MODE).
- No voice chat in v0.1.

# UPDATE 4 (user requests, 2026-12-30). THIS SECTION OVERRIDES EVERYTHING ABOVE
Work ONLY in /home/claude/bigmoneyyt.github.io/gutswing/r/4/ (js, assets) and /home/claude/gutswing-tools/. r/3 is LIVE: never touch it, nor index.html, nor git. The lead publishes. Tests: gutswing-tools/testA/common.py serve(peerPort, webPort, stubs) serves the site; to test r/4 route '**/gutswing/' to index.html with 'r/3/' replaced by 'r/4/' (see audio_vr.py). Ports: A 9200-9219, B 9220-9239, C 9240-9259. Chrome: /usr/bin/google-chrome, args in common.ARGS, no GPU. No further agents. Two cores are shared: be economical.
"Gilla" in the user's words = Gorilla Tag; "Monkra" = Monkrot.

User asked: (1) sound a little quieter; (2) hands a little smaller, about Gorilla Tag size, they like how they look; (3) run speed and wall climbing EXACTLY like Gorilla Tag; (4) monsters in every map; (5) left controller MENU button opens a BE THE MONSTER panel like Monkrot; being the monster has NO NPCs; when nobody is the monster, NPC monsters live in the maps and attack you, but NEVER in the Stump; (6) remove ALL legs: nothing in the game has legs.

## Design
- Every creature is legless and moves with its arms only, Gorilla Tag style. Body bottom ends in a smooth rounded base whose lowest point is 0.49 m below the head centre (= bottom of the body capsule), never lower. No feet, thighs, shins, tails that read as legs, no leg chunks in gore, no corpse props with legs.
- Three monsters: choirmaw (Ward Nine), knucklewright (Gutterwood; broad, low, fists grown into fused bone boulders, tiny head, huge back), tallow (melted candle-wax silverback, dripping folds, lit wick burning in the skull; can appear in both maps).
- Monsters use the SAME pose-driven interface as apes, so NPCs (bot brain drives hands) and players (real hands) share it.

### B: monster.js / ape.js / gore.js
 `await loadMonster()`; `MONSTERS=[{id,name,blurb,home:'forest'|'ward'|'both',color}]`; `createMonsterBody(kind,{local=false})` -> everything createApe returns (group, update(dt,pose), fingertip(side,out), setBlood, sever/regrow, wound, clearWounds, setVisible, dispose, arms/joints used by gore.burst) plus setMouth(0..1). Head may sit above/around the pose head, but hands go exactly to the pose hands; same reach as apes. local:true hides the head, shows monster arms and chest. Portraits: assets/portrait_<id>.webp 512x640, moody render, dark background. 3 fingers for apes stay. gore.burst(body,...) must work for monsters. createApe interface unchanged. Old createMonster removed.
### C: js/menu.js (new), world collider, audio level, props, performance
 `createMenu({scene, settings, audio, getState, onBecome(kind), onGorilla(), onStump()})` -> { group, open(headPos, headQuat), close(), toggle(...), isOpen, update(dt, tips:[Vector3,Vector3], ray:{origin,dir,pressed}|null) }. getState() -> {isMonster, kind, canBecome, reason, monsters: MONSTERS}. Panel floats ~0.65 m in front, slightly below eye line, stays put in the world, closes if you go >2.5 m away. Three portrait cards, big BE THE MONSTER button (or BACK TO GORILLA), GO TO THE STUMP, VOLUME - / + (settings key 'volume' 0..10, default 6), CLOSE. Works by poking with either index fingertip AND by laser + trigger. Hand-made butcher-tag/meat-locker look matching the landing page. Drawn text crisp, texture redrawn only on change.
 Collider: replace the bumpy 146k collider by a SMOOTH one (<= 45k tris): Gorilla Tag surfaces are smooth, and bark ridges / noise knock pushes sideways and ruin wall climbing. Trunks/branches = smooth tapered tubes at the mean surface, walls flat, floors smooth; no micro-bumps, edge cracks or internal faces; max visual gap ~4 cm on hand surfaces. Update nav/validation so it still passes with it. surfaceOf slip: null everywhere except ice and wet meat (Gorilla Tag default grip).
### A: everything else (locomotion, xrinput, main, modes, bots, net, settings, terminal wiring)
 See the A brief. New world ents flag for "is monster" + kind; NPC entries {id, kind:'monster', mk:<monster id>, name, color, pose, flags}. Bump VERSION in net.js to 2.

# UPDATE 7 (user requests, 2026-12-31). THIS SECTION OVERRIDES EVERYTHING ABOVE
Work ONLY in /home/claude/bigmoneyyt.github.io/gutswing/r/7/ (a copy of live r/6), index.html (agent A only) and /home/claude/gutswing-tools/test7/<A|B|C>/ for your own tests. r/6 is LIVE: never touch it. Never run git (no commit, no push): the lead publishes. No browser exists here: test with node (three@0.180 is installed in /home/claude/gutswing-tools/testA/node_modules; see testA/load4.mjs for how modules are copied and imported). Four cores shared by three agents: be economical, no long busy loops.
Keep every working feature. Movement (locomotion.js gains, Player.cs port) must not change. Nothing has legs. Monster ids stay choirmaw / knucklewright / tallow inside the code (assets, network, saved data use them); only names and looks change.
"Gilla" = the Quest game Gilla the user plays. "Lethal Ape" = another fan game the user names as the model for usernames.

## What the user asked for
1. Clicking the game link takes you straight into the game: no typing a username. Use the Meta username automatically if any Meta-supported way exists for a web page (it doesn't: web pages can't read it; only the native Platform SDK can). Nickname can be set on the in-game computer.
2. Working voice chat: hear other players in the room, in normal play and in Be the Monster.
3. Gore setting inside the Be the Monster menu, next to the monster selection; each monster has its own gore.
4. Be the Monster (the existing menu panel, opened with the left menu button, in CASUAL): keep it, don't make another; ONE player is the monster per round.
5. Three monsters: BONE GUY (default, unlocked for all; grabs and overpowers players, like Gilla's Bone Guy), KNUCKLE GUY (like Gilla's Crush Monster: own movement feel and animations, grabs players, crushes, different from Bone Guy), FIRE GUY (both hands visibly on fire with animated flames; grabs like Bone Guy; mini flame burst on a 5 s cooldown that travels forward and makes an impact effect sized to the burst; own fire effects, animations and sounds). All share the grab/close-range system; specials add to it.
6. Levels: earned by surviving a whole Be the Monster round and by winning one. Bone Guy free, Knuckle Guy needs a level, Fire Guy a higher level, configurable. Player sees level, progress to next, unlocked and locked monsters and the level each needs. Progress is saved.
7. Real functionality, multiplayer, no placeholders.

## Mapping
choirmaw -> BONE GUY (pale bone, exposed ribs; ability 'grab'), knucklewright -> KNUCKLE GUY (ability 'crush'), tallow -> FIRE GUY (ability 'flame'). MONSTERS order: Bone Guy, Knuckle Guy, Fire Guy (menu cards follow it).

## Shared interfaces (exact)
### B: monster-list.js
 MONSTERS = [{ id, name, blurb, home, color, ability: 'grab'|'crush'|'flame' }] in the order above. Names exactly 'BONE GUY', 'KNUCKLE GUY', 'FIRE GUY'.
### B: js/monsterfx.js (new)
 export const FLAME = { speed: 11, range: 16, cooldown: 5, radius: (s) => 0.18 + 0.32 * s }   // s = burst size 0.3..1
 export const CRUSH = { radius: (s) => 1.2 + 1.8 * s, cooldown: 4 }
 export function createMonsterFX({ scene, audio, gore }) -> {
   attach(kind, body, { local }) -> { update(dt, pose), dispose() }   // permanent look for one avatar: FIRE GUY both hands burning (animated, lit, seen in first person too), BONE GUY bone dust/rattle, KNUCKLE GUY grit off the fists. Cheap: Quest 2 with 10 players.
   charge(body, side, s)          // FIRE GUY charging glow on one hand, s 0..1 (0 = off)
   flame(id, from[3], dir[3], s)  // draw a burst leaving the hand, flying straight at FLAME.speed until impact(id) or FLAME.range
   impact(id|null, at[3], s, onBody) // explosion/scorch sized by s; ends flame id
   crush(at[3], s)                // KNUCKLE GUY fist-slam shockwave, dust, cracks
   grab(at[3], kind), release(at[3], kind)
   update(dt), clear()
 }
### B: gore.js additions
 gore.monsterKill(target, dir, victimColor, killerKind)  // target = ape body (as gore.burst) or Vector3. Honours setLevel: goo = neon slime only; bloody = blood, nobody comes apart; feral = full. Per killer: choirmaw bone shards + blood; knucklewright flattened crush splat; tallow charred embers, ash, smoke. Must work on every level.
### B: audio.js sound names (add to DEF, synthesised like the others; callers check audio.has(name))
 flame_charge, flame_whoosh, flame_hit, fire_crackle (loop), crush_slam, grab_squelch, bone_rattle, level_up, unlock
### A: net.js
 VERSION = 3. api.voicePeer() -> personal Peer or null. api.peerIdOf(playerId) -> that player's personal PeerJS id (from roster/members) or null. emit('roster') whenever the player list changes. Nothing else in the wire format changes.
### A: js/voice.js (new)
 export function createVoice({ net, audio, settings }) -> { start(), update(listenerCamera, headOf /* id => Vector3|null */), mute(id, on), isMuted(id), level(id) /* 0..1 speaking */, myLevel(), get state() /* 'off'|'asking'|'on'|'listen-only'|'denied' */ }
 main.js creates it, sets game.voice = voice, calls voice.update every frame. Settings keys (already added by the lead): mic (bool, default true), voiceVol (0..10, default 8). audio.voiceBus() (added by the lead) is a GainNode into the master mix (null before audio.unlock()); audio.context() is the AudioContext.
### C: js/progress.js (new)
 export const LEVELS = { xpPerLevel: (lvl) => 100 + 25 * (lvl - 1), unlock: { choirmaw: 1, knucklewright: 3, tallow: 6 }, xp: { survive: 60, apesWin: 25, monsterWin: 100, monsterTry: 20, catch: 10 } }  (configurable in one place)
 export const progress = { level(), xp(), toNext() -> {have, need}, add(xp, why) -> {levelUp, unlocked:[ids]}, isUnlocked(id), needs(id), on(fn) }  saved in localStorage 'gutswing.progress.v1'.
### C: settings use
 menu writes settings 'gore' (goo|bloody|feral) and 'mic'. Game already calls gore.setLevel on change.

## Ownership
A (LINK + VOICE): index.html, js/main.js, js/net.js, js/voice.js, js/terminal.js.
B (MONSTERS + GORE + FX): js/monster-list.js, js/monster.js, js/monsterfx.js, js/gore.js, js/ape.js, js/audio.js (sounds only; keep context()/voiceBus()), assets/*, tools/chars/*.
C (ROUNDS + LEVELS + MENU): js/modes.js, js/menu.js, js/progress.js, js/bots.js, js/xrinput.js, js/settings.js, minimal hook in js/locomotion.js for being held (no tuning changes).
If you need something in a file you don't own, write it in your report as an exact patch; the lead applies it. Don't edit it yourself.

# UPDATE 8 (user request, 2026-12-31 evening). THIS SECTION OVERRIDES EVERYTHING ABOVE
Work ONLY in /home/claude/bigmoneyyt.github.io/gutswing/r/8/ (a copy of live r/7; net VERSION already bumped to 4) and your own tests in /home/claude/gutswing-tools/test8/<H|X|F>/. r/7 is LIVE: never touch it, nor index.html. Never run git. No browser exists: test with node (copy and adapt the r/7 harness in /home/claude/gutswing-tools/test7/C/: real world collider, nav graph, HostSim, ClientView and an in-memory JSON network; point it at r/8). Keep every working feature and the movement (tools/testA/parity.mjs must give identical output to r/7).
The owner's words (Gabriel): "make it so the NPCs, when you're in casual mode, chase you like they do in Gila and they don't just bounce around and have no threat. and make it so you can't fight back unless you like blow them up or something, like in Gila". Gilla is the Quest game the owner plays. He also chose to keep player monsters' higher jumps.

## Design
- NPC monsters (the map monsters in CASUAL when nobody is the monster) become real hunters: they find players in their map quickly, chase directly and persistently, search the last known spot when they lose you, and kill by grabbing (same grab/overpower/struggle system as player monsters, overpower times per kind) as well as their hits. They must be a real threat but escapable with good movement and climbing. No change to Rot or Be the Monster hunts, no NPCs in the Stump (existing rule), and none while a player is the monster (existing rule).
- Players can't hurt NPC monsters with hands: a punch only makes a dull thud and a tiny shove, no hurt, no flinch, no sever. (Player-controlled monsters in Be the Monster still take PLAYER_HP heavy hits, unchanged.)
- The only way to stop an NPC monster: BOMBS. A few lit-fuse bombs lie at spots in each map (forest and ward) in CASUAL only (hidden during a Be the Monster hunt and in other modes). Grab one (grip near it), carry it in that hand, let go to throw it with your hand's speed. A thrown bomb flies with gravity and explodes when it hits anything or after its fuse. NPC monsters inside the blast are blown apart (existing burst gore, plus the blast) and come back much later away from players; apes in the blast are knocked back hard, and a close one loses an arm. Used bombs come back at their spot later.

## Interfaces
### X (bombs.js, new): host + client logic
 export const BOMB = { perMap: 4, respawn: 45, fuse: 3, radius: 3.2, sever: 1.1, knock: 9, reach: 0.3, maxSpeed: 20, monsterBack: 60 }
 export class BombSim { constructor(sim) ; update(dt) ; event(fromId, type, data) /* 'bgrab' {id, side}, 'bthrow' {id, side, p:[3], v:[3]} */ ; snapshot() -> array ; restore(array) ; reset() }
 export class BombView { constructor(game) ; apply(array) ; fx(k, d) /* handles every 'bomb_*' effect */ ; update(dt) /* my own grab/throw detection */ ; present(dt) }
 HostSim and ClientView call these through hooks; X writes the exact patch for modes.js in its report (the lead applies it). Effects go through game.broadcast like the others (never name a data field k).
### F (bombfx.js, new): look and sound
 export function createBombFX({ scene, audio, gore }) -> { add(id) -> { setPos(pos:Vector3, quat:Quaternion|null), setLit(f /* 0 = cold, 0..1 fuse burning */), setVisible(on), dispose() }, pickup(at[3]), blast(at[3], s /* 0.5..1 */), dud(at[3]), update(dt), clear() }
 Sounds via audio.js DEF: bomb_pickup, bomb_fuse (loop), bomb_throw, bomb_blast, monster_thud (a punch that does nothing to an NPC monster).
### H (hunters): bots.js MonsterNPC and the NPC-monster parts of modes.js (_monsters, _wake, _awayNode, _runMonsters, _edible, _lure, NPC specials, the NPC branch of _contact, NPC grabs), and nothing else in modes.js.

## Ownership
H: r/8/js/bots.js and only the NPC-monster functions of r/8/js/modes.js listed above.
X: r/8/js/bombs.js (new); patches for modes.js / main.js / xrinput.js go in its report.
F: r/8/js/bombfx.js (new), r/8/js/audio.js (sounds only), r/8/js/gore.js (if the blast needs new gore), r/8/js/monsterfx.js (only if needed).

# UPDATE 9 (user request, 2026-12-31 night). THIS SECTION OVERRIDES EVERYTHING ABOVE
Work ONLY in /home/claude/bigmoneyyt.github.io/gutswing/r/9/ (a copy of live r/8; net VERSION already bumped to 5), index.html (helper W only) and your own tests in /home/claude/gutswing-tools/test9/<P|R|W>/. r/8 is LIVE: never touch it. Never run git. No browser: test with node (harnesses from test7/C, test8/H, test8/X show how to load the real world, HostSim, ClientView and a JSON network; point them at r/9). Keep every working feature; movement parity (tools/testA/parity.mjs) identical to r/8.
The owner's words (Gabriel): "Fix the hand connection on my player model. My arms and hands look fine, but the hand is only partially connected to the arm, with part of it floating or disconnected. Make the hand properly and seamlessly attached to the arm without changing its current appearance. Also, completely remove the starting menu. I have already asked for this, but it is still there. Instead, create a portal area similar to Gila, where players can walk up to a dedicated Be the Monster selection area. In that area, players should be able to select their monster AND choose their map. Keep all monster and map selection inside this physical in-game area, not in a separate menu. Make it feel like a natural part of the game world."
Reading: "starting menu" = the landing page's tag (name, WHERE, gore, buttons) that the link opens on; "separate menu" = the floating Be the Monster panel (menu.js, left menu button). Both go. A web page still needs one tap to enter VR (browser rule) unless offerSession is accepted; keep just that.

## Design
- Landing page: no tag, no form. Only the GUTSWING mark, a loading bar, and one big PLAY (the whole page is tappable) plus the browser's own Enter VR via offerSession. Private rooms through ?room=CODE links (auto-join) and the computer's ROOM tab; gore, name, sound on the computer and in the monster room.
- The floating panel is gone; the left menu button no longer opens anything (W decides a harmless use or none and says which).
- THE MONSTER ROOM: a portal in the Stump (a doorway that reads as part of the Stump's world, glowing, labelled BE THE MONSTER) takes you (fade + teleport) into a dedicated room that is part of the game world: three monster statues/pedestals (Bone Guy, Knuckle Guy, Fire Guy) with their names, what they do, level needed and LOCKED/UNLOCKED; touch or poke a pedestal's plate to choose that monster; a map board with FOREST and WARD to choose the hunt map; a big physical BE THE MONSTER button/plunger that joins the pick (or leaves it; BACK TO GORILLA when you are the monster); a board showing your level, XP bar, next unlock, the round state (who is in the pick, who is the monster, time left); GORE GOO/BLOODY/FERAL and MIC ON/OFF switches; a return portal to the Stump. Pressing is by poking with index fingertips like the computer (same feel), and the right-hand laser + trigger where that already works for the computer. Safe space: no monster or bomb gets in, no hits there.
- Map choice: the volunteer's chosen map is where their hunt happens (apes moved there, monster spawns there), any monster in any map.

## Interfaces
### W: modes.js
 game.menuState() -> as now plus { map, maps: ['forest','ward'], volunteers: [{id,name,mk,map}], monsterId, phase, timeLeft }. game.become(kind, map) volunteers (map optional; default the monster's home or last choice), game.gorilla(). settings key 'pickMap' remembers the last map.
### R: js/monsterroom.js (new)
 export function createMonsterRoom({ scene, world, settings, audio, getState, onBecome(kind, map), onGorilla(), loadMonsterBody(kind) }) -> { group, colliderParts /* BufferGeometry[] merged into the collider before the Collider is built */, portals /* [{pos, radius, to:{pos,yaw}}] */, update(dt, headPos, tips, ray), isInside(p), dispose() }
 R also edits world.js only to give the room its own area name or make isSafe/areaAt treat it as the Stump (safe), and writes the exact main.js patch (create it after world/game, merge colliderParts before new Collider, run portals each frame with fade + loco.teleport, pass fingertips) in its report.
### P: ape.js / assets / tools/chars: hands only.

## Ownership
P: r/9/js/ape.js, r/9/assets/ape*, r/9/assets/rot*, tools/chars/*.
R: r/9/js/monsterroom.js (new), r/9/js/world.js (safe-area hook only), r/9/js/menu.js (delete when unused, say so).
W: index.html, r/9/js/main.js, r/9/js/modes.js, r/9/js/terminal.js, r/9/js/settings.js, r/9/js/xrinput.js.

# UPDATE 10 (user request, 2027-01-01). THIS SECTION OVERRIDES EVERYTHING ABOVE
Work ONLY in /home/claude/bigmoneyyt.github.io/gutswing/r/10/ (a copy of live r/9; net VERSION already bumped to 6) and your own tests in /home/claude/gutswing-tools/test10/<M|D|V>/. r/9 is LIVE: never touch it, nor index.html. Never run git. No browser: test with node (copy the r/9 harnesses from /home/claude/gutswing-tools/test9/W/* and test9/R and point them at r/10; test9/W/M/t_main.mjs boots the real main.js with stubs). Keep every working feature unless this section removes it; movement parity (tools/testA/parity.mjs) identical to r/9.
The owner's words (Gabriel): "add like custom maps only for be the monster when you're in like the like thing and you're doing the map selection, make it so you can choose between different maps, not the ones that are like in the lobby area in casual, kinda like in Gila where when you're in to be the monster mode, you can select out of like four maps made for only be the monster and then in like 15 seconds it or like 10 seconds or five seconds, it brings you to the mode selection where you can select one monster, two monsters, imposter, and infection you already know how modes work, but for imposter, make it so it looks like a normal monkey, but their eyes like turn bloodshot sometimes, like in Gila and their voice is deeper than the others and in imposter, they don't have to turn into a monster. They, they don't even have a twist to turn into a monster. They can just kill people when imposter, so like it could be a like a monkey killing another monkey, but the only one that can kill is the imposter and make it so no one can fight back at all within the whole entire game". Then: "Remove bombs too".

## Design
- Four maps made only for Be the Monster (never used by Casual/Tag/Infection/Rot): built in code like the monster room, each its own place with its own look, all Gorilla-Tag-climbable (smooth surfaces, walls, beams, trees/pillars to swing on), about 35-50 m across, hiding spots and routes so a hunt is fun, GUTSWING's grim meat/horror art direction, cheap for Quest 2. Working names (the maps helper may improve them): THE KILL FLOOR (slaughterhouse: hooks, rails, carcasses, catwalks), THE DRAIN (sewer: pipes, channels, grates), BONEYARD (dead trees, ribcage arches, fog), THE FURNACE (foundry: chains, vats, glow).
- Flow in the monster room: idle -> someone presses START on the big button -> MAP VOTE (10 s: every player pokes one of the four map boards; votes shown; most votes wins, ties random) -> MODE VOTE (10 s: ONE MONSTER / TWO MONSTERS / IMPOSTER / INFECTION) -> roles (3 s) -> everybody in the server room is moved to the chosen map -> hunt 3:00 -> results 8 s -> everybody back in the monster room -> idle. Players still choose their monster on the pedestals and join the pick with the monster button (volunteers); the room shows the countdown, votes and result on its boards.
- Modes: ONE MONSTER (one monster picked at random from volunteers, last round's monster weighted lower; nobody volunteered: a random player as Bone Guy). TWO MONSTERS (two monsters; with fewer than 3 players it plays as ONE and says so). IMPOSTER (one random player is secretly the imposter: looks exactly like a normal ape, never transforms; their eyes turn bloodshot now and then (short flashes every 10-25 s) which everyone can see; their voice is deeper for everyone who hears it; only the imposter can kill: a heavy hit or a grab from the imposter kills an ape; every other hit does nothing to anyone). INFECTION (one monster starts; every ape it catches rises as a monster too; last ape alive wins; the clock ends with apes alive = apes win; monsters win when no ape is left). Existing grabs, struggle, slams and flames stay for monsters.
- No one can fight back anywhere in the game: apes' hits never hurt a monster (player monsters in every Be the Monster mode can no longer be put down; NPC monsters in Casual and Rot are immune to hands), nor the imposter. Apes slapping apes in Casual/Tag/Infection stays as it is.
- Bombs are removed completely (bombs.js, bombfx.js, their hooks, the HUD hint; the map monsters' bomb-only death goes with them, they simply can't be killed).
- XP: survive/win per mode as now (imposter win = monster win), 2+ players needed.

## Interfaces
### M: js/btmmaps.js (new) + world.js hook
 export const BTM_MAPS = [{ id, name, blurb }]  // four, in the order the boards show them
 export function createBtmMaps({ scene, world }) -> { group, parts /* BufferGeometry[] for the collider, with the same surface attribute the room uses */, maps: { [id]: { box /* Box3 */, spawns /* >= 10 spread [{pos: Vector3, yaw}] */, monsterSpawns /* >= 3, far from ape spawns */, killY } }, areaAt(p) -> id|null, update(dt, headPos) }
 world.addArea(btm) (before the Collider is built; like addRoom): merges parts, areaAt(p) returns the map id inside a map, isSafe is false there, nothing else renders while you're in a map (like the room), each map its own look/fog. Placed far from everything else (e.g. along z = 200 at x = -200, -100, 100, 200). main.js wiring as an exact patch in the report (the lead applies it).
### D: js/modes.js
 game.menuState() adds btm: { ph: 'idle'|'mapvote'|'modevote'|'roles'|'hunt'|'over', left, maps: [{id, name, votes}], modes: [{id, name, votes}], myMap, myMode, map, mode, imposter /* true only on the imposter's own headset */, monsters: [ids] } and keeps the old fields. game.startBtm(), game.voteMap(id), game.voteMode(id); become(kind)/gorilla() as now for choosing and volunteering. Host-authoritative, snapshot/restore, VERSION 6 wire. Teleports use the maps' spawns from world (M) and the monster room's arrival spot for the way back (room.portals / room arrival; read how main.js and monsterroom.js do it, or add a small exported helper request to V).
 For the imposter's look and voice D calls, guarded: avatar.ape.setBloodshot(f) (V, in ape.js) and game.voice.setDeep(on) (V, in voice.js) on the imposter's own headset.
### V: ape.js setBloodshot, voice.js setDeep, monsterroom.js boards
 body.setBloodshot(f 0..1) for apes (clean and rot): the eyes go red, veined, slightly glowing; f animates a flash. voice.setDeep(on): my outgoing voice pitched down about 4-5 semitones (sender side, AudioWorklet from a Blob URL, replaceTrack; fallback that still sounds deeper if worklets are missing); nothing changes when off. monsterroom.js: the FOREST/WARD board becomes the MAP VOTE board (the four BTM_MAPS with a little drawn picture each, name, votes, your vote marked), a MODE VOTE board (four modes with one line each), a countdown/result sign, the big button shows START when idle; everything pokeable and laser-pressable like the rest; reads menuState().btm.

## Ownership
M: r/10/js/btmmaps.js (new), r/10/js/world.js.
D: r/10/js/modes.js, r/10/js/progress.js, r/10/js/terminal.js (HELP text only), r/10/js/bots.js, deleting r/10/js/bombs.js and r/10/js/bombfx.js.
V: r/10/js/ape.js, r/10/js/voice.js, r/10/js/monsterroom.js.
Lead: main.js, index.html, CLAUDE.md. Anything you need in a file you don't own goes in your report as an exact old/new patch.
