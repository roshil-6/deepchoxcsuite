# Project rules: 3D game portal

Mission

Transform the existing platform into a cinematic, colourful, instant-play, single-player game portal (casual-portal style). Ship 10 finished 3D games and no 2D games. Remove existing 2D games from the portal. Use original names, art, sound and code. Copy no other company’s branding or assets.

Stack and structure

- TypeScript and Vite; keep the current framework if it is sound.
- Three.js with Rapier physics, loaded per game.
- Each game: /games/<slug>/ with manifest.json, index.ts, logic.ts (pure rules), scene.ts, ai.ts, logic.test.ts, assets/, play/ (vehicles, tracks, missions, help), art/ (models, looks, themes, world), tests/. New files go in a subfolder, never loose. README.md has the full map.
- Three builds: `dist` is public, `dist-studio` (`npm run build:studio`, port 4174) has the autopilot and effect panel for tests and scripts, `dist-fixtures` has sample games. Anything only testers need sits behind `__TOOLS__`. Only `dist` (port 4175) is ever published.
- No keys or private details in src, games or public: everything there reaches the browser.
- One shared SDK: pause, restart, score, save, sound, haptics, multi-touch, keyboard, gamepad, particles, pooling, fixed timestep.
- Offline-capable PWA, ready for Android packaging with Capacitor.

Brand

- The site is called Northrosc. Honeypot Gaming makes it and holds all credits and rights; never credit Northrosc as the maker. Names, links and the mark live in `src/brand.ts`; the lockup is `src/ui/Brand.tsx`. Lilac `--brand` #D7B8FA is for main buttons and chosen items; game accents stay per game.
- Phones and tablets play sideways only (`src/host/sideways.ts`): upright, the match waits behind a turn-your-phone screen. Check HUD and controls with `clearControls` in `tests/browser/helpers.ts`.
- Every game has its own engine, countdown, tunes, cues and knocks in `art/sound.ts`; never reuse another game's. `tests/unit/sound.test.ts` fails if two sound alike.
- Say only what has been checked on the public build. The owner had the offline and install promises, "Trending" and "ready in seconds" removed; do not bring them back. A new category line must fit the games that exist.
- Internal keys still say `slipway` (save key, offline cache). Never rename them: players would lose their scores.
- `SITE_URL=https://… npm run build` adds the full addresses that link previews, canonical links and sitemap.xml need. On Vercel the address is found automatically.
- An address with no file gets `404.html` and the 404 status. A new page needs an entry in `scripts/vite/sharing.ts`, or it will be "not found" on the live site.

Design

- Full-screen cinematic hero with a live game preview, then a dense bento grid: All games, Racing, Simulation, Continue.
- Pages: home, category, search and filters, game, favourites, profile. No leaderboard: the owner had it removed; `/leaderboard` opens home.
- Colours: background #0B0A1F, surface #17153A, violet #7C3AED, cyan #22D3EE, pink #F43F8E, lime #A3E635, amber #FBBF24.
- No dead space: every region has content or designed atmosphere. No orphan grid gaps from 360 px to 4K. Text keeps readable breathing room.
- Game screens fill the viewport; side areas become themed HUD bezels.
- Respect reduced-motion settings.

Definition of done, every game

- Own art direction, icon and cover.
- Written rules, clear win, lose and draw states, no dead ends.
- Tutorial, pause, result and instant rematch.
- Easy, Medium and Hard bots that differ in skill without cheating.
- At least 3 levels, arenas, tracks or modifiers.
- Sound, hit feedback and particles.
- Tests for rules, scoring, collisions and end states.
- No placeholders, grey boxes, TODOs or console errors.

The 10 3D games

| Game | Strict logic |
| Circuit Car Racing | Tyre grip, braking, slipstream, ordered checkpoints, damage |
| Street Drift | Slip angle and speed build combo; wall hit resets |
| Superbike GP | Lean angle, traction limit, high-side crashes |
| Dirt Bike Motocross | Suspension, air pitch, landing angle |
| Powerboat Race | Buoyancy, waves, wakes, buoy gates |
| Flight Sim | Lift, drag, thrust, gravity, stall, landing score |
| Metro Sim | Signals, speed limits, braking curve, doors, timetable |
| Off-Road Rally | Terrain grip, pace notes, rollovers, stage time |
| Monster Truck Arena | Soft suspension, crushables, flip scoring |
| FPV Drone Race | Thrust vectoring, momentum, 3D gates, battery |

Every game is for one player. No two-player mode and no split screen.

Compulsory 3D rendering (all 10)

| Technique | Requirement |
| Procedural modelling and noise | Seeded spline tracks, terrain, buildings, water; fractal noise for surfaces and clouds |
| High-poly clean meshes | Clean topology, smooth normals, no z-fighting, 3 LOD levels |
| PBR materials and textures | Albedo, metalness, normal, roughness and AO maps |
| Ambient occlusion | Baked maps plus GTAO or N8AO |
| Shadows | Cascaded shadow maps, soft directional PCF or VSM |
| GPU instancing | InstancedMesh for trees, crowd, barriers, rails, debris |
| Emissive and bloom | Headlights, brake lights, signals, neon, dials |
| Planar reflections | Water, wet road patches, polished floors |
| Volumetric light and fog | Ray-marched sun shafts, headlight beams, noisy height fog |
| Particles | Smoke, dust, mud, spray, sparks, rain, contrails |
| Motion blur | Speed-based velocity blur, HUD sharp, can be switched off |
| Tone mapping and grading | ACES filmic once, then one colour LUT per time of day |

- Render order: scene and shadows, AO, volumetrics, motion blur, bloom, ACES, grading, anti-aliasing.
- Every effect stays on at all quality tiers; lower tiers reduce resolution, steps and counts.
- Target 60 fps on desktop and flagship phones, 30 fps floor on mid-range Android.
- A debug panel toggles each effect and shows frame rate, draw calls and triangles.

Working rules

Never delete user data or break existing URLs. Never claim something works without running it. Show only finished games in the portal.


Project decisions

- The whole platform is single player (the user's decision, December 29, 2026). This replaces the two-player and split-screen parts of the v2 brief, for finished games and for every game still to come. Rivals are bots. `verdict` treats racer 0 as the player. Saves from before the change keep the first player's name and helmet; old `/search?split=1` links open the full list.
- This is a new project (approved December 28, 2026). The older DEEPCHOX repository is not touched, so there are no old games or URLs to migrate here.
- Only the website design concept was carried over from the v1 brief. There are no 2D games and no Phaser.
- UI is Preact. Player data stays in the browser under one versioned localStorage key.
- `npm run dev:fixtures` and `build:fixtures` load sample games from tests/fixtures. A normal build never contains them.
- Work in the phases of Part B of the brief and stop for review after each one.
- `src/render3d/pipeline.ts` holds the 12 compulsory techniques for every 3D game. Games supply a `Mood`, a scene, an `fx` scene for particles, moving boxes for motion blur, and headlight beams. Put anything to be reflected on the `MIRROR` layer; the mirror plane is y = 0.
- Cascaded shadows use the built-in `SunLight` (two cascades). Lower quality tiers shorten the shadow distance; they never turn shadows off.
- `?debug` opens the debug panel. `?debug=auto` also lets a bot drive the player's car, never records a time, and accepts `&laps=1`.
- `node scripts/profile.mjs <level> <phone|desktop> <tier> [fast]` times each effect. `node scripts/drive.mjs` takes pictures. Both need a preview server of `dist-studio` on port 4174. Set `GAME=flight-sim` for the flight game, and `QUERY=skip=60` to start 60 seconds into a flight.
- Browser tests of the real games are in tests/browser/race.spec.ts and flight.spec.ts and need a graphics chip to finish in time.
- Flight Sim has no bots and no Rapier: `logic.ts` integrates lift, drag, thrust, gravity and the wheels itself. Difficulty is the weather.
- Optional help is listed in a manifest's `assists`, read live with `ctx.assist(id)`, and shown on the game page and in the pause menu. Racing: steering, braking, racing line. Flight: steady flying, flight path, landing help, push up to climb. Landing help halves the landing points.
- Previews are real gameplay. `&film` with `?debug=auto` turns on film cameras; `scripts/film.mjs` records a true 60 fps film (set `FFMPEG` to an ffmpeg program). Each game has `assets/preview.mp4` (640 x 480); the home films are in src/ui/film. Record them again when a game's look changes.
- Flight Sim planes are numbers in `play/planes.ts`: physics, helpers, autopilot, cameras and tests all read a `PlaneSpec`. Airliner looks are in `art/airliner.ts` (own Northrosc livery, no airline or maker logos), their cockpit in `art/flightdeck.ts`. The wheels fold by themselves.
- Missions with `jets: true` use a 25.6 km map, 3 km runways, bigger rings and softened bends. The light plane and the jets have separate places: `vehicles` in the manifest and on each level. `art/town.ts` and `art/sights.ts` lay out cities and landmarks, and `tests/town.test.ts` proves no route hits one.
- `tests/prove.ts` flies every plane over each of its routes in all weathers. Run it after any change to flight numbers or routes: `SHOW=1` prints each flight. Scripts take `PLANE=a380` and so on.
- Trees and buildings in Flight Sim can be hit, so lower tiers plant fewer instead of hiding some.
- Dirt Bike Motocross is a side-view race (the user's decision, December 29, 2026). Riders keep fixed lanes and cannot touch each other. `logic.ts` has its own suspension, air pitch and landing model instead of Rapier. The player has the front lane. Help: balance, landing marker. Tests: tests/browser/bike.spec.ts.
- Summit Trail is a level of Dirt Bike Motocross ridden alone (the user's request, December 29, 2026): 15 stages with logs, rocks, steps, whoops and ramps, a fuel tank, coins, and one new stage opened by each win. `stages.ts` builds the stages from a fixed seed, `climb.ts` has fuel, pick-ups and points, `trail.ts` draws the obstacles. `climb.test.ts` proves a careful rider can finish every stage, so run it after changing any stage number or the bike.
- A level can set `stages` and its own `scoring` in the manifest. The portal then shows a stage picker and hides the bot level. Open stages are saved under `stages` as `game/level`. `STAGE=6` starts `drive.mjs` or `profile.mjs` at stage 6.
- Shared by racing and dirt bike: `src/render3d/venue.ts` (stands, crowd, sponsor boards), `water.ts`, `nature.ts`, and `src/sdk/race.ts` (places, results).
- Keys and thumbs still held when a new match starts keep working (`InputHub.settle`).
- Street Drift (December 29, 2026): 75 s rounds, highest banked score wins, 3 bots. `logic.ts` blends normal tyre forces into its own slide rules (`SLIDE`) once the tail is out; bots and Drift help move only the stick and pedals. Walls, spins and resets wipe the open combo; car-to-car knocks do not. Autopilot extras: `&skip=`, `&time=`, `&film`. Tests: games/street-drift/logic.test.ts, tests/browser/drift.spec.ts.
- Shared by the road games: `src/sdk/circuit.ts` (closed loops), and in `src/render3d/`: `car.ts` (RACER and COUPE), `street.ts` (barriers, lamps), `ground.ts` (terrain), `guide.ts` (arrows on the road).
