# GUTSWING notes
- Live: https://bigmoneyyt.github.io/gutswing/ (GitHub Pages, no build step). WebXR, three r180. Full design doc and contract: tools/CONTRACT.md.
- Releases: code+assets live in r/<N>/. For every update copy r/<N> to r/<N+1>, edit there, point index.html (3 places) at it, keep only the last two. Never edit a live release in place: headsets would mix cached files. If network messages change, bump VERSION in net.js so old and new clients don't meet.
- Bans: bans.json {"v":1,"bans":[{"id":"<8+ chars of player ID, lower case>","name":"note","reason":"","until":null}]}. Checked on joining and every 2 minutes. IDs are shown in the lobby computer's PLAYERS tab.
- Bots: BOTS_ENABLED in js/bots.js. Private rooms never have bots.
- Movement (js/locomotion.js) is a direct port of Another Axiom's MIT GorillaLocomotion with its real prefab values. Don't retune it.
- Models are sculpted in code (tools/chars, tools/world), not Blender. They are stand-ins until real artists replace them before a store release.
- Store build: Feral gore is likely to break Meta's content rules (dismemberment); default to Goo/Bloody there. Real Meta usernames need the native Platform SDK.
- Tests: tools/testA, tools/testNet (paths assume /home/claude/gutswing-tools and the site at /home/claude/bigmoneyyt.github.io).
