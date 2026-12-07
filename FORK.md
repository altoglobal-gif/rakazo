# FORK.md

Notes for the fork `altoglobal-gif/rakazo`: what differs from upstream, and what to check after each
upstream sync.

## Computer theme: Graphite + dock (fork-only)

- Files: `infra/fork/computer-graphite/**`, `.github/workflows/fork-computer-graphite.yml`
- Upstream code changed: **none**. The image replaces desktop config files that the upstream
  runtime already reads, and wraps the `fluxbox` binary.
- Activated by env on the supervisor: `RAKAZO_COMPUTER_IMAGE` and `RAKAZO_COMPUTER_IMAGE_TAG`.
  Unset, or `RAKAZO_DESKTOP_EXTRAS_OFF=1`, and the screen looks like stock upstream.

### How it hooks in

| Piece | Mechanism |
|---|---|
| Theme, window decoration, menu | `infra/fork/computer-graphite/fluxbox.init` and `styles/rakazo-graphite` replace the copies at `/etc/rakazo/fluxbox/init` and `/usr/share/fluxbox/styles/`; the upstream runtime copies the former per display (`desktop-runtime.ts`, and `start.sh` for the primary screen). |
| Dock | `rakazo-desktop-extras` starts one `tint2` dock per display, with launchers for Browser, Terminal, Files and Editor. The Browser launcher runs `$BROWSER`, the per-display launcher upstream sets (`/tmp/rakazo/browser-launch-N`), so each Team bot opens its own Chrome profile. |
| When the dock starts | fluxbox in this image does **not** run `session.screen0.rootCommand`, so the dock cannot start from the init file. Instead `/usr/bin/fluxbox` is a wrapper (`fluxbox-wrapper`) that spawns the dock for `$DISPLAY` once the X socket answers, then `exec -a /usr/bin/fluxbox /usr/bin/fluxbox.real "$@"`. Keeping argv[0] means upstream's `pkill -f "fluxbox -rc ..."` still matches and stops the right screen. |

### Known limits

- The fluxbox toolbar (the light strip with workspace switcher and date) is not restyled or moved
  by the init keys in fluxbox 1.3.7 as shipped here: `session.screen0.toolbar.*` values
  (`visible`, `placement`, `height`) are ignored, and `session.screen0.workspaces` does not change
  the workspace count either. The dock therefore floats over that strip. Hiding the strip needs a
  different mechanism than the rc file.
- `session.screen0.rootCommand` is not executed by this fluxbox build, which is why the wrapper
  exists.
- The desktop is one workspace by default in upstream too; nothing here changes workspaces.

### Rebuild and ship

1. Build locally:
   `docker build -t rakazo/computer-graphite:dev infra/fork/computer-graphite`
2. Point the supervisor at it and restart, then open a computer and check the dock, the Browser
   profile per bot, and Thai text in window titles.
3. CI pins the upstream base by digest and pushes
   `ghcr.io/altoglobal-gif/rakazo-computer-graphite:graphite-<short-digest>`; set
   `RAKAZO_COMPUTER_IMAGE_TAG` to that tag in production rather than `latest`.
4. Rebuild when upstream publishes a new computer image.

### Check after every upstream sync

- `start.sh` and `desktop-runtime.ts` still copy `/etc/rakazo/fluxbox/init` and `apps` per display.
- The per-display browser launcher is still passed as `$BROWSER` to fluxbox.
- The computer image is still Debian with `apt`, ImageMagick, `xterm` and uid 1000, and `fluxbox`
  is still started through `PATH` (the wrapper depends on it).
