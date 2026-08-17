# Shatter

Shatter is a neon top-down space-rock shooter for the browser. The ship flies with inertial momentum in a fixed 1280 x 720 wrapping field while bullets and rocks curve around a solid gravity well at the center. Large rocks are armored, smaller fragments split away as they break, and a guided torpedo gives the ship one heavy shot on a 10-second recharge.

## Install

```sh
npm ci
```

## Development

```sh
npm run dev
```

Open the local Vite URL in a browser.

## Production Build

```sh
npm run build
```

The static site is written to `dist/` with `dist/index.html` as the entry point. It can be served from the root of any static file server.

## Controls

- Menus: `Up`/`Down` or `W`/`S`, confirm with `Enter` or `Space`, back with `Esc`
- Fly: rotate with `Left`/`Right` or `A`/`D`, thrust with `Up` or `W`
- Fire primary: `Space`
- Fire torpedo: `F`
- Pause: `Esc` or `P`
- Mute: `M`
- Debug overlay: backtick

The game exposes `window.__shatter` for deterministic automation, fixed-tick stepping, state snapshots, and scenario setup.
