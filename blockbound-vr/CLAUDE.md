# BLOCKBOUND VR notes
- Live: https://bigmoneyyt.github.io/blockbound-vr/ (GitHub Pages, no build step). WebXR, three r180 (vendored). Original game: its own name, blocks, textures, sounds and (later) creatures. Never copy Minecraft's textures, names, characters, sounds or UI look.
- Design contract and module owners: tools/CONTRACT.md. Block table (ids are saved, never renumber): r/1/js/blocks.js.
- Releases: code lives in r/<N>/. For an update copy r/<N> to r/<N+1>, edit there, point index.html (import map + script) at it, keep the last two. Never edit a live release in place.
- Movement: r/1/js/locomotion.js is GUTSWING's Player.cs port with the same Gilla gains (pushGain 1.92, wallGain 1.65, maxJumpSpeed 8.64) plus swimming (SWIM table) and ice slip. voxelcollider.js answers the same casts against block faces that touch air.
- World: world.js (streaming, worker pool, edits, raycast, lighting), worldgen.js + mesher.js (pure, run in worker.js and node), textures.js (tiles painted in code), sky.js, water.js, store.js (IndexedDB 'blockbound', edits only). timeOfDay: 0 sunrise, .25 noon, .5 sunset, .75 midnight; 20 min days.
- Gameplay: gameplay.js (mining fist = trigger + swing; right grip places at the ghost cube; left stick flick / A = hotbar; B = backpack), drops.js, inventory.js, items.js (tools defined for stage two), hud.js (wrist hotbar), audio.js + ambience.js (all sounds synthesised). Player save: localStorage 'blockbound.player.v1'.
- Laptop test: ?screen or S on the page. window.__dig has everything (e.g. __dig.gameplay.give(id, n)).
- Tests (node, no browser here): /home/claude/digswing-tools/{A,B,C,lead} — lost with the container. lead/e2e.mjs runs the real world + movement + gameplay together.
- Stage plan: 2 crafting bench, furnace, chest, tools, health/hunger/food, torches + block light. 3 original creatures. 4 multiplayer (PeerJS like GUTSWING), voice, shared edits via world.onChange, saved shared worlds.
