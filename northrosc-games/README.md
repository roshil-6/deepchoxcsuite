# Northrosc

3D racing and flying games for the browser, by Honeypot Gaming. All rights reserved, see [LICENSE](LICENSE).

## Everyday commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Opens the site for development |
| `npm run build` | Makes the public site in `dist/` |
| `npm test` | Rules, physics and brand tests |
| `npm run test:browser` | Builds everything and plays it in a real browser |
| `npm run build:studio` | Site with test tools in `dist-studio/`. Never publish it |
| `npm run brand` | Redraws icons and share pictures |

## Where things are

| Folder | Holds |
| --- | --- |
| `games/<name>/` | One game: `manifest.json` (its card), `index.ts` (start), `logic.ts` (rules), `scene.ts` (what you see), `ai.ts` (opponents or autopilot) |
| `games/<name>/play/` | Vehicles, tracks, missions, driving help |
| `games/<name>/art/` | Models, scenery, colours, weather, and the game's own sounds (`sound.ts`) |
| `games/<name>/tests/` | Longer tests |
| `src/portal/` | Pages, search, addresses, offline play |
| `src/host/` | The frame around a running game: pause, score, controls |
| `src/sdk/` | Shared by all games: input, sound, saving, physics |
| `src/render3d/` | Shared 3D graphics |
| `src/ui/` | Logo, tiles, icons, styles |
| `scripts/` | Filming, pictures and speed checks; `scripts/vite/` holds build steps |
| `tests/` | Site-wide tests |
| `public/` | Files served as they are |

## Keeping it safe

- Publish only `dist/`. It has no test tools and no source maps, and each script carries the rights notice.
- Code that runs in a browser can always be read by a determined person. Never put a password or key in `src/`, `games/` or `public/`; keep it in `.env`, which git ignores.
- `vercel.json` holds the security headers, including the rule that stops other sites from showing these games in a frame.
