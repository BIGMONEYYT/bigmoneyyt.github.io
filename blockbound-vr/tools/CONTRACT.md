# BLOCKBOUND — design contract (stage one)

BLOCKBOUND is an ORIGINAL block-world survival/building game for Meta Quest 3 / 3S in the browser (WebXR, three.js r180,
no build step, GitHub Pages). You are a blocky ape in a huge generated world and you move ONLY with your arms, Gilla style
(arm-swing, no joystick walking, no teleport). You mine, pick up what drops, build, and later craft and survive with friends.

## Originality rules (hard)
This is NOT a Minecraft recreation. Genre mechanics (voxel world, chunks, mining, placing, hotbar, crafting) are fine.
Do NOT use or imitate: Minecraft's name, logo, textures (no copying the look of grass_block, the creeper face, etc.),
sounds, fonts, UI layouts (no grey slotted Minecraft inventory look), characters (Steve/Alex, creepers, Endermen,
villagers…), splash text or any of its assets. Our names are in js/blocks.js (Corerock, Glint Ore, Ember Bloom…).
Textures are painted in code by us with our own palette: warmer, chunkier, hand-painted-pixel style, 16x16.
HUD style: warm paper/ink look, rounded chunky slots, our own colours (see the palette below).

Palette for UI: ink #1d1a16, paper #efe3c6, moss #5f8f3a, ember #d2572b, sky #7fb6e6, gold #e7b43c.

## Scale and world
- 1 block = 1 metre. World height 0..127 (Y up). Sea level = 40. Y=0 is Corerock (unbreakable).
- Chunks are 16 x 16 columns, 128 tall, stored as Uint8Array(16*16*128) of block ids, index = x + z*16 + y*256
  (x,z local 0..15). Rendered as sections of 16 high so empty/underground sections can be skipped and culled.
- Infinite in x/z (practically ±30 000), deterministic from a 32-bit seed.
- Block table: js/blocks.js (shared, owned by the lead; ask before changing; ids are saved, never renumber).

## Files (blockbound/r/1/js/) and owners
| file | owner | what |
|---|---|---|
| blocks.js, settings.js, main.js, ../../index.html | lead | table, settings, boot + loop + XR session |
| world.js, worldgen.js, mesher.js, worker.js, textures.js, sky.js, water.js, store.js | A | terrain, meshing, rendering, lighting, saving edits |
| voxelcollider.js, locomotion.js, xrinput.js, hands.js | B | arm-swing movement against voxels, input, hands |
| gameplay.js, inventory.js, items.js, drops.js, hud.js, audio.js | C | break/place, drops, pickup, hotbar, sounds, player save |
Each owner may add more files with their own prefix idea, but must not edit another owner's files. Need a change in
someone else's file? Write it in your final report for the lead.

All modules are ES modules importing three as `import * as THREE from 'three'` (index.html has the import map to
./r/1/vendor/three.module.min.js). No other libraries. No network fetches other than our own files.

## Interfaces

### world.js (A)
```js
export async function createWorld({ scene, renderer, camera, seed, saveName, settings, onProgress }) // -> world
world.getBlock(x, y, z)            // integer world coords -> id; y<0 -> CORE, y>127 -> AIR, not loaded -> UNLOADED (255)
world.setBlock(x, y, z, id)        // -> true if changed. Re-meshes the chunk (and neighbours on borders) fast (<1 frame
                                   //    budget on main thread; meshing may be async in the worker but must appear within ~100 ms).
                                   //    Records the edit for saving. Calls every world.onChange listener (x,y,z,oldId,newId).
world.onChange                     // Set of listeners (x,y,z,oldId,newId) — multiplayer (stage 4) will hook here.
world.isLoaded(x, z)               // chunk with this column is loaded (voxels present)
world.raycast(origin, dir, maxDist, { liquids=false } = {}) // voxel DDA over solid/cross blocks (and water if liquids)
                                   // -> { x, y, z, id, nx, ny, nz, point: Vector3, distance } | null
world.update(dt, headPos)          // stream chunks around headPos (view distance from settings.viewDistance, nearest first,
                                   // limited work per frame), move the sun/shadow camera, animate water/sky, day cycle
world.ready(x, z, radius=2)        // Promise: resolves when the chunks within radius (in chunks) of column x,z are loaded AND meshed
world.spawnPoint()                 // Vector3 of a good HEAD position: dry land near (0,0), 1.2 m above the ground block top
world.surfaceY(x, z)               // y of the top solid block in that column (loaded chunks), or -1
world.isWater(x, y, z)             // convenience for float coords (floors them)
world.underwater(headPos)          // true when the head is inside a water block (main tints the view)
world.atlas                        // { texture: THREE.Texture, uv(tileName) -> [u0, v0, u1, v1] } for held/dropped item cubes
world.blockMaterial                // the opaque block material (items and the crack overlay reuse its look)
world.sunDir                       // Vector3 toward the sun (for sounds/ambience decisions, later mob AI)
world.timeOfDay                    // 0..1 (0.25 = noon-ish sunrise→noon ordering is A's choice, document it)
world.biomeAt(x, z)                // 'forest'|'plains'|'desert'|'snow'|'mountains'|'ocean'|'beach' — used for ambience
world.save()                       // Promise: flush edits to storage now (also done automatically every ~5 s and on pagehide)
world.stats                        // { chunks, triangles, pending } for the debug line
```
- Generation + meshing run in a module Web Worker pool (2 workers; `new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })`).
  Main thread keeps each chunk's voxels for gameplay/collision. Pure functions (worldgen.js, mesher.js) must also import
  and run in node for tests.
- Biomes: forest (oak trees, tall grass, blooms), plains, desert (sand, sandstone under, cactus, dry bush), snow (snowy grass,
  pines, frozen ice on water), mountains (high stone peaks with snow caps), ocean (deep water, sand/gravel/clay floor),
  beaches. Smooth transitions, large scale (biomes hundreds of metres across). Caves: 3D noise worms/cheese caves, some
  open to the surface; ores by depth (coal common, iron mid, gold deep, glint rare deepest). No caves cut under water
  (or seal them) so oceans don't drain visually.
- Lighting: sun directional light + hemisphere/ambient, per-vertex ambient occlusion, a sky-light value so caves and
  overhangs go dark (cave entrances fade). Sun shadows (settings.shadows) from one directional shadow map that follows the
  player (~40 m), updated each frame or every other frame. Fog that matches the sky so chunk edges fade out.
  Day/night cycle (about 20 minutes per day); nights dim but still playable, moon and stars.
- Water: own transparent mesh per chunk (top surface slightly below block top, sides where water meets air), animated
  waves in the shader, fresnel sky reflection, sun glint. Underwater: blue fog tint (main asks world.underwater).
- Leaves/glass/ice cut-out or alpha-tested (no sorting problems). Cross plants sway gently in the vertex shader.
- Saving (store.js): edits per chunk in IndexedDB database 'blockbound', store per saveName, key "cx,cz" -> compact edits
  (only changed cells, so the save stays small). Applied when the chunk is generated. Falls back to memory if
  IndexedDB is missing.
- Performance budget (Quest 3S): 72 fps, < 150 draw calls, < 700k triangles visible at view distance 5. Don't block a
  frame for more than ~4 ms with chunk work.

### voxelcollider.js / locomotion.js / xrinput.js / hands.js (B)
```js
export class VoxelCollider { constructor(world) }   // same queries as GUTSWING's Collider (locomotion.js):
//   sphereCast(origin, r, dir, dist, hit) rayCast(origin, dir, dist, hit) penetration(start, end, r, outNormal)
//   gather(start, end, r) with _list/_listN, surfaceOf(face) -> { type: blocks[id].sound, id, slip }
//   face in Hit = the block id hit (or any int surfaceOf understands). Unity-like rules: ignore back faces and shapes
//   the cast starts inside; solid = blocks.SOLID[id] (UNLOADED is solid).
```
- locomotion.js: keep GUTSWING's ported Player.cs core and its current gains (pushGain 1.92, wallGain 1.65,
  maxJumpSpeed 8.64 …). The user wants it FASTER and more powerful than Gorilla Tag — the GUTSWING gains already are
  (that is the Gilla feel they asked for). Remove the three-mesh-bvh dependency (the triangle Collider class can be
  dropped). Add: swimming (buoyancy, water drag, strokes with the hands inside water push you — arm-swing swimming),
  a `loco.inWater` flag and `loco.headInWater`. Ice uses slip from blocks.js. Keep `onTouch(side, speed, surface, point, normal)`.
- xrinput.js: XRInput and ScreenInput (laptop test) giving, per hand (`input.left`, `input.right`):
  `pos, quat` (rig space), `trigger` 0..1, `grip` 0..1, `stick {x, y}`, `a`/`b` held (A/X, B/Y), plus edge flags
  `triggerDown, gripDown, gripUp, aDown, bDown` (true for the one frame they were pressed/released), `connected, regained`,
  `fingers {index, grip, thumb}`; `input.head {pos, quat}`; `input.turnAxis` (right stick x); `input.pulse(side, strength, ms)`;
  `input.menuPressed` (left menu button / Y edge). ScreenInput: WASD + mouse look drive the fake arms (like GUTSWING),
  Space jump, E climb; mouse left = right hand trigger (swing/hit), mouse right = right grip (place), wheel and 1–9 =
  hotbar (`input.hotbarDelta`, `input.hotbarSet` = -1 or 0..8), `input.aim {pos, quat, ok}` = head ray on the laptop
  and the right controller ray in VR. `input.screen` = true for ScreenInput.
- hands.js: `createHands({ scene, loco, input })` -> hands. Original blocky ape hands + forearms (chunky box fingers,
  curl from fingers values, a fur-toned colour, no Minecraft look). Drawn at the collided hand position (loco.left.last /
  loco.right.last) like Gorilla Tag so they stop on surfaces. `hands.anchor(side)` -> Object3D in the palm where a held
  item is parented (item's +Y up along the fist, +Z forward out of the fist). `hands.tip(side, out)` -> world point of
  the knuckles (hit point). `hands.update(dt)`. `hands.setVisible(bool)`.
- Tests in node against a fake world (flat ground, walls, steps, a pool of water). Movement feel must match GUTSWING's
  (same simulated run speed on flat ground within a few %) and never tunnel through blocks at full Gilla speed.

### gameplay.js and friends (C)
```js
export function createGameplay({ scene, camera, world, loco, hands, input, audio, settings }) // -> gp
gp.onTouch(side, speed, surface, point, normal) // main wires loco.onTouch to this (C plays the hand-slap sounds here too)
gp.update(dt)                                   // every frame after loco.step
gp.save()                                       // player state now (also every 10 s and on pagehide)
gp.load() -> { head: Vector3, yaw } | null      // saved player position to resume at (main teleports there)
gp.inventory                                    // stage two crafting/chests use it (see inventory.js API below)
export function createAudio() // -> audio: unlock(), play(name, { pos, gain, rate }), loop(name,{gain}) -> {setGain, setPos, stop},
                              //    setListener(camera), setVolume(0..10). Procedural WebAudio sounds, no files.
```
- Breaking: swing a hand into a block with the trigger held (a "mining fist"). Each strike (onTouch with speed > ~1.2 m/s,
  or the held tool's head passing through a block face at speed) deals damage = swing strength x tool multiplier; a
  block breaks when damage >= hardness. Crack overlay (our own crack texture, 10 stages) on the damaged block, dig sound,
  haptic pulse, little block-coloured particles. Damage decays if you stop for a few seconds. Bare hands break anything
  breakable (slowly); `needs` tier decides whether it drops. Plants break in one touch without the trigger.
  Without the trigger held, hands only move you (no accidental mining while running).
- Drops: a small spinning cube (block texture from world.atlas) that falls with simple voxel physics, bobs on the ground,
  merges with nearby same drops, and is picked up when it comes within ~1 m of the head or a hand (flies in, pop sound),
  or grabbed with the grip. Full inventory leaves it on the ground. Despawn after 5 minutes.
- Placing: the selected hotbar item is held in the RIGHT hand (hands.anchor('right')). Holding a block shows a ghost
  cube at the cell in front of the right knuckles (the cell containing hands.tip + 0.1 m forward), snapped to the grid,
  only where the cell is replaceable and touches a solid block face, and not where the player's head/body is.
  Right grip places it there (place sound, pulse). This is physically putting the block where your hand is.
  Laptop: mouse right places at the raycast face, mouse left hits the raycast block (same damage rules).
- Hotbar: 9 slots, stacks of 64 (tools 1), shown on the inside of the LEFT wrist in VR (turn your wrist to look) and at
  the bottom of the screen on the laptop. Left stick flick left/right changes the slot (with a click sound); also the A
  button cycles forward. B opens/closes a 27-slot backpack panel floating in front of you; poke a slot with a fingertip
  (or point + trigger) to pick a stack up, poke another to put it/swap. Keep it simple and solid.
- items.js: item ids >= 256 for non-block items (tools: wood/stone/iron pick, axe, shovel, blade — defined now with tier and
  speed, made by crafting in stage two). Block items share their block id. `itemInfo(id)`, `makeItemMesh(id, atlas)`.
- inventory.js: `new Inventory(36)`; slots[i] = { id, count } | null; add(id, n) -> leftover; remove(slot, n); selected 0..8;
  toJSON/fromJSON; onChange listeners. Used by hud and (later) crafting/chests/multiplayer.
- Player save: localStorage 'blockbound.player.v1' = { v:1, head:[x,y,z], yaw, inv, selected } per world saveName.
- Sounds (audio.js): procedural WebAudio, original: hand slaps per surface family (stone, dirt, grass, sand, gravel,
  wood, leaves, snow, glass, water splash), dig hits and breaks per family, place, pop pickup, hotbar click, swim strokes,
  ambience loops: wind (louder high up), forest birds by day, crickets at night, waves near ocean, cave drips underground.
  AudioContext at 48 kHz aware (use ctx.sampleRate everywhere).

### main.js (lead)
Boot: create renderer (WebXR, local-floor, foveation, 72 Hz), world, collider, loco, input, hands, audio, gameplay.
Frame: input.sample → loco local poses → snap turn → loco.step → rig → hands.update → world.update → gameplay.update →
render. Landing page with the BLOCKBOUND mark and PLAY IN VR; ?screen or S = laptop test. window.__dig exposes objects for
tests.

## Later stages (design for them, don't build them now)
2: crafting (a crafting bench you poke), furnace, chest, tools, health + hunger + food, fall damage, torches + block light.
3: original creatures (day animals and night monsters of our own design) with animations.
4: multiplayer rooms (PeerJS like GUTSWING), see each other's arms, proximity voice, shared edits (world.onChange),
   host-saved worlds friends return to.
Keep state changes going through small functions (setBlock, inventory.add/remove) so they can be sent over the network.

## Testing
No browser or headset in this sandbox. Node tests only: put them in /home/claude/blockbound-tools/<A|B|C>/ (outside the repo).
`import 'three'` works from /home/claude (node_modules/three links to the vendored build). Keep DOM/WebGL use behind
functions so pure parts are testable. Before finishing, `node --check` every file you own and run your tests.

# UPDATE 2 (Jan 2): bigger player, Gilla-style hands and arms, crafting, stations
Release folder: r/2 (copy of r/1). Edit ONLY r/2. Block ids 31..43 added in r/2/js/blocks.js (BENCH, CHEST x4 facings,
FURNACE x4, FURNACE_LIT x4; fields station, facing, base, front tile; helpers FACING, withFacing, facingToward).
Coal Ore now drops item 273 (Coal), Glint Ore drops 277 (Glint Gem).

## Player size (lead + B)
settings.playerScale = S (default 1.8). main.js scales the rig (rig.scale = S, so the world looks smaller and you are
about 2 blocks tall) and feeds loco local poses multiplied by S. B adds `loco.setScale(S)` that scales every length in
the movement (arm length, head/body/hand radii, body offsets, unstick distance, velocityLimit, swim constants, floating
height) and jump caps by sqrt(S); exposes `loco.scale`. At S = 1 everything must behave exactly as before.
Everyone: read `loco.scale` (default 1) for anything sized to the body: hands mesh, held items, wrist HUD, panels,
reach, magnet radius, head/body checks in placing, swing-speed thresholds (world speeds grow by S).

## Item ids (C adds them to items.js; tools stay 256..271)
272 STICK, 273 COAL, 274 CHARCOAL, 275 IRON_INGOT, 276 GOLD_INGOT, 277 GLINT_GEM. Materials stack to 64.

## Recipes (A writes r/2/js/recipes.js — pure data + matching, node testable)
`matchRecipe(grid, w)` grid = array of w*w item ids (0 empty, w 2 or 3) -> { id, count } | null. Shaped recipes match
anywhere in the grid and mirrored left/right; shapeless where marked. `craft(grid, w)` -> consumes one of each used
input and returns the result. Block ids with facings count as their `base`. Logs = OAK_LOG or PINE_LOG.
Standard genre recipes (mechanics only):
- log -> 4 planks (any slot); 2 planks stacked vertically -> 4 sticks; 2x2 planks -> Crafting Bench;
  8 planks ring (3x3, centre empty) -> Chest; 8 cobble (or mossy cobble / basalt) ring -> Furnace; 2x2 sand -> Sandstone.
- Tools from material M (planks -> wood, cobble/basalt -> stone, iron ingot -> iron, glint gem -> glint) and sticks S:
  pick = MMM/.S./.S.  axe = MM./MS./.S. (mirrored too)  shovel = .M./.S./.S.  blade = .M./.M./.S.
Smelting (furnace): iron ore -> iron ingot, gold ore -> gold ingot, sand -> glass, cobble -> stone, log -> charcoal,
clay -> (nothing yet). 10 s per item. Fuel seconds: coal 80, charcoal 80, log 15, planks 15, bench 15, chest 15, stick 5,
wooden tools 10.

## Stations (A writes r/2/js/stations.js; C draws and drives the panels)
`createStations(world)` -> st: `st.at(x,y,z)` -> station state for a station block (created on first use), kinds:
bench (no storage: its 3x3 grid is returned to the player when the panel closes), chest { slots[27] }, furnace
{ input, fuel, output (each {id,count}|null), burn, burnMax, cook } ticked in `st.update(dt)` for furnaces in loaded
chunks (swaps FURNACE* <-> FURNACE_LIT* keeping the facing), `st.broken(x,y,z)` -> list of stacks to drop (C spawns
them), persisted via `world.blockData` (A adds to world.js + store.js: get(x,y,z), set(x,y,z,obj), delete; saved with
the world edits; cleared automatically when setBlock changes the block's base). Chest slots use plain {id,count} stacks.

## Opening panels (C)
Inventory button: B (right) or Y (left), laptop Tab. If a hand is touching a station block (hands.touching(side)
from B, or the hand tip inside/within 0.15*S of the block), or else the head ray hits a station within 3*S m, the same
button opens THAT station's panel; otherwise the player's own panel (36 slots + 2x2 crafting + output). Bench panel:
3x3 + output + player slots. Chest: 27 + player slots. Furnace: input, fuel, output, flame + arrow progress + player slots.
Closing returns items left in crafting grids to the inventory (or drops them). Walking away (> 4*S m) closes it.
Poke slots with the right knuckles or point + trigger, as before. Taking the output crafts once.

## Controls (unchanged, confirm): index trigger (small, front) = dig with the mining fist; grip (big, side) = place.
Placing a station block turns its front to face the player (facingToward + withFacing). If the ghost cell in front of the
hand isn't valid, fall back to a short ray from the right hand (1.5*S m) and place on the face it hits.

## Hands and arms (B) — look like Gilla's, but made by us
We may NOT copy Gilla's model (its licence forbids use in other games). Build our own in that style, using the user's own
GUTSWING hand work as reference (gutswing/r/10/js/ape.js hand(), pxGeometry; /mnt/project-files/gutswing-hand/*.png are
pictures of it): big chunky low-poly ape hands, flat facets, thumb + two thick fingers, dark nails, finger crease
stripes, warm dark fur on the back, lighter palm; thumb follows the face buttons, index follows the trigger, the other
finger follows the grip. Visible arms like Gilla: upper arm + forearm from a shoulder estimated from the head (down and
to the side, following head yaw) to the wrist. When the real arm is straight the drawn arm is straight (arm length taken
from the player's reach, stretch slightly rather than break); when the hand comes closer the elbow bends DOWN and OUTWARD,
never inward across the body. Scaled by loco.scale. One or two draw calls.

## Swim sound (C)
Strokes/splashes were weird and too loud: much quieter, softer (low-passed water swish, no harsh burst), rate-limited,
no slap + splash + stroke stacking on one hand entry.

# UPDATE 3 (Jan 2): world codes with friends (no public lobbies), saved per code
Release folder r/3 (copy of r/2). Edit ONLY r/3. Player's words: "make it so there is no public lobbies, but there's a
section where there's a button, like your menu button, you can click and you can join a code, and that code will be like a
world, and you can play with your friends, and every code, like whatever you do in the world, gets saved. If you and your
friend leave the code and they join the same code the next day, everything you guys did will be the same, and you'll spawn
in the same area."
No server or account exists: peer-to-peer with PeerJS (vendored r/3/vendor/peerjs.min.js, public PeerJS signalling +
the STUN/TURN list GUTSWING uses), exactly like GUTSWING's net.js/voice.js (gutswing/r/10/js). Saving without a server:
EVERY player keeps a full copy of a code's world on their own device (IndexedDB), and when players meet the copies are
merged (last writer wins per cell by timestamp), so whoever comes back first has everything.

## Worlds
- Solo world (default, as now): saveName 'world1:<seed>'. Code world: code = 4..8 chars from GUTSWING's CODE_CHARS
  (cleanCode/randomCode), seed = stable hash of the code, saveName 'code:<CODE>'. Each world keeps its own edits, block data,
  time of day, player position/facing and inventory (gameplay's player save is already keyed by saveName).
- Switching world happens in place (no page reload, stays in VR): main saves, disposes gameplay + world, builds the new
  ones, waits for chunks, places the player at their saved spot for that world (else the world's spawn), fades in.

## Menu button (C)
Left controller MENU button (input.menuPressed; laptop M) opens the WORLDS panel (same poke/ray interaction as the other
panels, our own look): shows the current world (MY WORLD or CODE XXXX + players online), a keypad (CODE_CHARS) with the
typed code, JOIN, NEW CODE (random), MY WORLD (back to solo), LEAVE, a list of recently joined codes (tap to rejoin).
Calls `main.travel({ code })` / `main.travel({ solo: true })` (main passes a `travel` function into createGameplay).

## Net (B): r/3/js/net.js + voice.js + remote.js
`createNet({ getProfile })` -> net: join(code) / leave(); state 'offline'|'connecting'|'online'; isHost; me {id,name};
peers Map; events via net.on(type, fn): 'roster', 'state', 'message' (type, data, fromId); net.send(type, data, toId?) (host
relays, reliable ordered JSON for world traffic); poses unreliable at ~20 Hz (binary like GUTSWING: head + both hands pos/quat
+ fingers, in world space, plus scale). Host = whoever holds the room peer id 'blockbound-1-<CODE>'; if the host leaves,
another player takes over within a few seconds without losing the world. Max 8 players. Auto names like GUTSWING
(e.g. 'APE' + 4 digits) saved in settings.name.
voice.js: GUTSWING's proximity voice (spatial, mute), mic asked on the flat page (PLAY tap) like GUTSWING.
remote.js: other players drawn with B's hands/arms model (posed from the received head + hands) plus an original blocky
ape head and a small chest/shoulders block (NO legs), name tag above, scaled by their scale. Smooth interpolation.

## World sync (A): world.js / store.js / new sync.js
- Every edit carries a timestamp t (ms, Date.now() of the editor, plus player id tie-break). Store keeps t per changed cell
  and per blockData entry (so merges are possible). `world.setBlock(x,y,z,id, { remote, t })`: remote edits apply without
  re-broadcasting; onChange listeners get (x,y,z,old,new,cleared, meta{remote,t}).
- `createSync({ world, stations, net })`: on join, guests send the host a compact digest of their edits per chunk
  (count + newest t + hash); the host sends back whatever is newer and asks for what the guest has newer; the host keeps the
  merged result and everyone ends with the same world. After that every local edit and blockData change is sent live; the
  host orders them. Large worlds go in chunks over several frames (no 1-second freezes). Furnaces tick only on the host
  (stations.setAuthority(bool)); chest/furnace panels send their changes as blockData updates.
- Time of day: host's value wins.

## Drops and panels over the net (C)
- Drops: a broken block's drop is spawned by the breaker and announced (drop id, item, pos, vel); pickups are claimed
  from the host (first claim wins) so an item can't be picked up twice. Thrown items the same.
- Chest/furnace panels: two people can look at one chest; changes go through stations + blockData sync; a panel redraws
  when its station changes.
- HUD: small 'CODE XXXX · 3 players' line on the wrist board while in a code world.

## Main (lead)
Creates net once; passes net + travel into gameplay; wires sync; calls remote.update and voice.update each frame;
?code=XXXX in the link joins that code on load.

# UPDATE 4 (Jan 2): your own colour, and a body that leans and lies down like in Gilla
Release folder r/4 (copy of r/3). Edit ONLY r/4. Player's words: "there should be a settings thing where you can change
your color and whatever color you are, your body, arms, and hand are all that color and make it so if I lean forward in
real life, then my body like leans with it... like in Gila, like if I lay down, my body will lay down".
- settings.colour: hex string (default '#7a4a2a'). One colour tints body, arms and hands together (hand keeps its shape;
  palm/nails may be a darker/lighter shade of the same colour; the player's grey hand file becomes that colour).
- Colour setting (C): on the WORLDS board (menu button), a COLOUR section: a palette of at least 12 swatches plus a
  lighter/darker control, live preview on your own hands/body as you pick, saved to settings.colour. Calls
  `hands.setColour(hex)` and `body.setColour(hex)` (B) and `net.updateProfile()` (A).
- Colour over the net (A, owns net.js colour parts only): profile { name, scale, colour }; roster entries and net.peers
  carry colour; updateProfile() sends a change to everyone live; cleanColour() validates. Tests with the fake PeerJS.
- Body (B, new body.js + hands.js + remote.js): `createBody({ scene, loco | pose source, remote })` -> { update(dt, pose),
  setColour(hex), shoulders(outL, outR), dispose() }. A chunky ape torso (chest + belly, no legs, no hips below the belly)
  hung from a neck point just under and behind the head. Posture comes from the head pose: the torso's up axis follows the
  head's tilt (pitch and roll) with a soft lag, so leaning forward tips the body forward, lying on your back or front lays
  the body flat, tilting sideways leans it sideways; yaw follows the head yaw with a little lag. The arms' shoulders come
  from the body (so arms stay attached when you lean or lie down). Local player: body visible when you look down (hide what
  is within ~0.25*S of the eyes, never cover the view). Remote players: same body from their received head pose, their
  colour from net.peers.get(id).colour. Few draw calls.

# UPDATE 5 (Jan 2): night monsters (zombies and skeletons), health, fighting
Release folder r/5 (copy of r/4). Edit ONLY r/5. Player's words: "when it's nighttime, add monsters like in Minecraft, but
don't make them look bad. I want you to add skeletons. I want you to add zombies."
ORIGINAL designs only: generic blocky undead of our own (no Minecraft zombie/skeleton models, proportions copied 1:1,
textures, colours scheme, or sounds). They must look good: chunky low-poly, detailed, lit, animated.
Night = world.timeOfDay in [0.5, 1) (0 sunrise, 0.25 noon, 0.5 sunset, 0.75 midnight).

## Items (C adds to items.js)
278 BONE ('Bone'), 279 ARROW ('Arrow'), 280 ROT_SCRAP ('Rotten Scrap', food later). Stack 64.

## Models (B): r/5/js/mobmodels.js
`createMobModels({ scene })` -> `{ create(kind) -> rig, createArrow() -> Object3D, dispose() }`, kind 'zombie'|'skeleton'.
rig: `{ object (Object3D in the scene), height, radius, setPose(p), setTint(r,g,b,amount), dispose() }` where p =
{ t, walk (0..1 speed), attack (0..1 swing phase), aim (0..1 bow drawn), hurt (0..1 flash), dead (0..1 fall/fade),
  burn (0..1 smoke/embers), headYaw, headPitch }. Sizes: about 1.9 m tall, 0.6 m wide (blocks are 1 m; the player is a
1.8x ape). Zombie: hunched, ragged clothes, mottled sickly skin, glowing eyes, arms reaching forward, shambling walk.
Skeleton: bone ribs and limbs with gaps, skull with dark sockets and glowing pupils, carries a bow, draws and aims.
Cheap: SkinnedMesh or bone hierarchy, 1-2 draw calls per mob, up to 20 mobs at 72 fps on Quest.

## Mob logic + sync (A): r/5/js/mobs.js
`createMobs({ scene, world, models, net, audio, getPlayers, onHurtMe })` -> mobs:
- `getPlayers()` -> [{ id, head: Vector3, scale, me: bool, alive: bool }] (main builds it: you + remote players' heads).
- Host simulates (solo = host). Spawning: night, on dark ground (no sky light or night surface) 24..64 m from a player, not
  in water, never in sight within 16 m, cap 12 near each player (20 total); also deep in dark caves any time. Despawn if
  > 96 m from everyone. At sunrise, mobs under open sky catch fire (burn 0..1) and die within ~6 s; in shade they live on.
- Voxel physics: gravity, collide (box vs blocks), step up 1 block, jump small gaps, don't walk off > 3 block drops, swim up.
  Simple pathing toward the target (greedy + sidestep around walls; good enough to follow over hills).
- Zombie: wanders, spots a player within 24 m, chases at ~3.2 m/s, melee hit 3 damage (1.5 hearts) every 1 s within reach
  1.3 m of the player's body, knockback. Skeleton: keeps 8-14 m away, strafes, shoots an arrow every ~2 s with line of
  sight; arrows are projectiles (gravity, stick in blocks for 20 s then vanish), hit a player for 2-4 damage.
- `mobs.hitTest(a, b, radius)` -> mob or null (segment vs mob hitboxes, for hands/tools). `mobs.damage(id, amount, dir)`:
  hp zombie 20, skeleton 16; knockback along dir; hurt flash; death anim then drops (zombie: 0-2 ROT_SCRAP; skeleton: 0-2
  BONE, 0-2 ARROW) through a `onDrop(id, count, pos)` callback main gives (gameplay drops).
- Hurting players: if the target is me -> onHurtMe(amount, fromPos); a remote player -> net.send('hurtme', ...) to them.
- Sync over a code: host sends mob snapshots (~10 Hz: id, kind, pos, yaw, anim state, hp) + spawn/die/arrow events;
  guests interpolate and draw only; guest hits go to the host as 'mobhit'. Host change -> new host takes over the mobs.
- Sounds through audio.play(name, {pos}) with names C provides: 'zombie_groan', 'zombie_hurt', 'zombie_die',
  'skeleton_rattle', 'skeleton_hurt', 'skeleton_die', 'bow_shoot', 'arrow_hit', 'mob_burn'.
- `mobs.update(dt)`, `mobs.list` (for tests/debug), `mobs.dispose()`.

## Health and fighting (C): gameplay + new health.js
- Player health 20 (10 hearts) on the wrist board and laptop HUD; slow regen (1 per 4 s when not hurt for 8 s).
  `gp.hurt(amount, fromPos)`: red flash around the view, haptic pulse both hands, hurt sound, knockback via
  loco.velocity.addScaledVector(away, ...). Death at 0: drop the inventory where you died, a DEFEATED notice, respawn at
  world.spawnPoint() after 3 s with full health (gp.onRespawn -> main teleports). Saved with the player.
- Fighting: a hand strike (trigger held or not) whose knuckles move fast (> 2.5 m/s x S) through a mob (mobs.hitTest between
  last and this frame's tip, radius 0.15*S) hits it: damage 1 bare hand (2 at full speed), tools: blade 4/5/6/8 by tier,
  axe 3/4/5/7, pick/shovel 2/3/3/4; cooldown 0.35 s per hand; knockback along the swing; haptics. Laptop: left click on a
  mob in the view ray (4 m) hits it.
- Sounds (audio.js): the mob sound names above, plus 'player_hurt', 'player_die', all procedural and original.

# UPDATE 6 (Jan 2): standard recipes, farm animals, food and hunger
Release folder r/6 (copy of r/5). Edit ONLY r/6. Player's words: "I want the recipes to be the exact same, so if the bed
recipe in Minecraft has wool, you need to add sheep... cows... chickens... a ton of animals... Do not make your own crafting
recipes." Recipes, smelting, drops and food values follow the standard genre (Minecraft) rules EXACTLY: those are game
mechanics. Art, models, textures and sounds stay our own. Item names: plain generic words (Wool, String, Leather...).
Our existing renames: Iron Bar -> 'Iron Ingot', Gold Bar -> 'Gold Ingot', Rotten Scrap -> 'Rotten Flesh' (same id 280),
Blade -> 'Sword' (tool kind key stays 'blade'). Glint = our diamond-tier material (recipes use it where diamond goes).

## New blocks (ids reserved in r/6/js/blocks.js; A defines them fully there)
45 WOOL (white), 46 FARMLAND, 47..54 WHEAT_0..7 (crop stages), 55..58 CARROTS_0..3, 59 TORCH.

## New items (C adds to items.js with our own icons/meshes)
281 STRING, 282 FEATHER, 283 LEATHER, 284 FLINT, 285 EGG, 286 SEEDS, 287 WHEAT, 288 CARROT, 289 BREAD,
290 RAW_BEEF, 291 STEAK, 292 RAW_PORK, 293 COOKED_PORK, 294 RAW_CHICKEN, 295 COOKED_CHICKEN, 296 RAW_MUTTON,
297 COOKED_MUTTON, 298 RAW_RABBIT, 299 COOKED_RABBIT, 300 RABBIT_HIDE, 301 BUCKET, 302 MILK_BUCKET, 303 SHEARS,
304 BOW, 305 BOWL, 306..309 HOE (wood, stone, iron, glint). Eggs and snowballs stack 16, buckets 16 (milk 1), tools 1.

## Recipes (A: recipes.js) — exactly these, shaped ones mirror where the standard game mirrors them
planks x4 <- any log; sticks x4 <- 2 planks vertical; crafting table <- 2x2 planks; chest <- 8 planks ring; furnace <-
8 cobble ring (cobble or basalt, like cobblestone/cobbled deepslate; not mossy); pick MMM/.S./.S.; axe MM/MS/.S; shovel
M/S/S; sword M/M/S; hoe MM/.S/.S (wood=planks, stone=cobble|basalt, iron=iron ingot, glint=glint gem); torch x4 <- coal or
charcoal over stick; bed <- 3 wool over 3 planks; wool <- 2x2 string; bow <- .SX/S.X/.SX (S stick, X string); arrow x4 <-
flint/stick/feather; bucket <- I.I/.I.; shears <- .I/I.; bowl x4 <- P.P/.P.; bread <- 3 wheat in a row; sandstone <- 2x2
sand. Remove every recipe that isn't on this list (the flower bed goes).
Smelting: cobble->stone, sand->glass, iron ore->iron ingot, gold ore->gold ingot, log->charcoal, raw beef/pork/chicken/
mutton/rabbit -> steak/cooked pork/cooked chicken/cooked mutton/cooked rabbit. Fuel seconds (standard): coal/charcoal 80,
log/planks/bench/chest 15, stick 5, wooden tools 10, bow 15, wool 5, bowl 5. 10 s per item.
Block drops (standard): gravel drops flint 10% of the time (else gravel); tall grass drops seeds 12.5%; wheat_7 drops
1 wheat + 0-3 seeds (younger stages: 1 seed); carrots_3 drops 2-5 carrots (younger: 1); farmland drops dirt; torch drops
itself; leaves stay as they are.

## Farming + torches (A: blocks.js definitions, world/mesher/worldgen/textures)
- Hoe (grip... see C) turns grass/dirt into farmland; seeds/carrots planted (placed) on farmland; crops grow a stage every
  ~40-60 s on average while loaded (random ticks); farmland near water stays wet (darker); trampling is off.
  Crops are cross-shaped plants with our own art per stage. Wild carrots: mature CARROTS_3 patches spawn rarely on plains
  and forest grass at generation so players can start carrot farms.
- Torch: small stick with a flame (our own mesh/tile, drawn as a thin post, not a full cube, not solid), placed on top of a
  block (wall torches optional), glows. Real block light: light 14 from torches (and 13 from lit furnaces) spreading like
  sky light with falloff, mixed into vertex light so caves and nights are lit around torches; mobs don't spawn in light >= 8
  (A: give mobs.js a world.blockLightAt(x,y,z) and use it in mobs' darkness test).

## Animal models (B: animalmodels.js)
`createAnimalModels({ scene })` -> { create(kind) -> rig, dispose() } for 'sheep' | 'cow' | 'chicken' | 'pig' | 'rabbit' |
'goat'; rig { object, height, radius, setPose(p), setTint(), setSheared(bool) (sheep), setBaby(bool) (smaller, bigger head),
dispose() }; p = { t, walk 0..1, run 0..1, eat 0..1 (head down grazing), hurt 0..1, dead 0..1, headYaw, headPitch }.
Our own chunky low-poly designs in the same style as the ape/mobs (no Minecraft models/textures), cute and readable,
1 draw call each, ~1-3k triangles. Chicken flaps when falling/running, rabbit hops, goat has horns and a beard.

## Animals, food, hunger (C: animals.js + gameplay/health/items/hud/audio)
- animals.js (same host-authoritative sync pattern as mobs.js, own message types): spawn by day on grass in groups of 2-4
  in fitting biomes (sheep/cows/pigs/chickens plains+forest, rabbits forest/snow/desert edges, goats mountains/snow), cap
  ~16 near a player, persist (don't despawn near players; saved in world blockData-style or a per-chunk list is fine: they
  should still be there when you come back). Wander, graze, flee when hit (run), follow a player holding their food within
  8 m, breed (feed two adults the food -> a baby appears after a moment, parents wait 5 min), babies grow up in 10 min.
  Food: cows/sheep/goats wheat, pigs carrots, chickens seeds, rabbits carrots or Sun Bloom.
- Hits use the same hand/tool fighting as mobs (animals hp: cow 10, sheep 8, pig 10, chicken 4, rabbit 3, goat 10).
- Drops (standard): sheep 1 wool (if not sheared) + 1-2 raw mutton; cow 0-2 leather + 1-3 raw beef; chicken 0-2 feathers +
  1 raw chicken; pig 1-3 raw pork; rabbit 0-1 rabbit hide + 0-1 raw rabbit; goat nothing (standard) except it can be milked.
  Shears (grip on a sheep while holding shears) -> 1-3 wool, sheep sheared until it eats grass (grass -> dirt under it).
  Bucket (grip on a cow or goat) -> milk bucket. Chickens lay an egg every 5-10 min. Eggs thrown (trigger tap drop already
  exists; a thrown egg has a 1/8 chance to hatch a chick).
- Hunger: 20 points as 10 original food icons on the wrist/laptop HUD next to the hearts; drains with activity (exhaustion
  from swinging/moving/being hurt like the standard rules, simplified); health regen only while hunger >= 18; at 0 you lose
  health down to 1 heart. Eating: hold food in the right hand and bring it to your mouth (within ~0.25*S of the head, below
  the eyes) for 1.6 s with munching sounds and crumbs -> restores its food points (standard values: bread 5, steak 8, cooked
  pork 8, cooked chicken 6, cooked mutton 6, cooked rabbit 5, raw beef 3, raw pork 3, raw chicken 2, raw mutton 2, raw rabbit
  3, carrot 3, rotten flesh 4); milk bucket drunk the same way -> empty bucket. Laptop: hold right mouse with food.
- Hoe: grip with a hoe on grass/dirt top -> farmland (A's block). Seeds/carrots go on farmland like placing a block.
- Saved with the player: hunger. Sounds (audio.js, procedural, original): baa-like, moo-like, cluck, oink, rabbit squeak,
  goat bleat (our own synthesised voices, pleasant), eat_munch, burp, shear, milk, egg_pop, hoe_till.
