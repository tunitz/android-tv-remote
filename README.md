# Android TV Remote

A self-hosted, mobile-first Progressive Web App (PWA) for controlling **Android TV** and **Google TV** devices over Wi-Fi using the **Android TV Remote Protocol v2** — the same encrypted mutual-TLS + Protobuf protocol used by the official Google TV mobile app. **No ADB or Developer Mode required.**

## Screenshots

| D-Pad | Swipe Trackpad | Apps Launcher | Multi-TV & Pairing |
| :---: | :---: | :---: | :---: |
| ![D-Pad Remote](docs/screenshots/dpad.png) | ![Swipe Trackpad](docs/screenshots/trackpad.png) | ![Apps Launcher](docs/screenshots/apps.png) | ![TVs and Pairing](docs/screenshots/devices.png) |

## Features

- **Mobile-first tactile UI** — Single-viewport layout (`100dvh` with iOS standalone PWA safe-area handling), immediate pointer-driven press feedback, dark/light/system themes, and optional haptic feedback
- **D-Pad & Full-Height Swipe Trackpad** — Switch seamlessly between a proportional circular D-pad (tap + press-and-hold repeat) and an edge-to-edge gesture trackpad (swipe to navigate, tap OK, two-finger tap Back, long-press OK for Options) with adjustable sensitivity
- **Encrypted mTLS PIN Pairing** — Pair once with the 6-character hexadecimal code shown on your TV; certificates persist locally for automatic reconnection
- **Wake-on-LAN (Deep Sleep Wake)** — Automatically learns each TV's MAC address from the host ARP table (`/proc/net/arp`, editable per TV) so the Power button and Wake actions can wake TVs from Wi-Fi/LAN deep sleep, with automatic WoL fallback if a standby socket goes half-open (background reconnects never auto-wake)
- **Multi-TV Management** — Automatic Wi-Fi discovery via mDNS (`_androidtvremote2._tcp.local`), manual IP fallback, live connection status, quick switching, editing name & MAC address, Wake TV, and re-pairing
- **Customizable App Launcher** — Launch popular streaming apps in one tap, highlight the currently running app, add custom apps by Android package ID or deep link (including one-tap **Add Open App** for whatever is currently running on your TV), remove any app, or restore defaults
- **TV Keyboard & YouTube Search** — Send text directly into focused Android TV inputs via IME (with keycode fallback and optional auto-Enter), or jump straight to YouTube search results / open pasted `youtube.com` and `youtu.be` links via deep links, plus Delete, Space, and Enter controls
- **Media, Volume & Navigation Controls** — Back / Home navigation, holdable Volume +/-, live volume/mute readout, Rewind / Play-Pause / Fast Forward, and desktop keyboard shortcuts
- **Installable PWA** — Add to your iOS or Android home screen for a native full-screen remote experience, with automatic client reload when a new server build is deployed

## Architecture & Stack

Browsers cannot open raw TCP/mTLS sockets (ports `6466`/`6467`) or listen for LAN mDNS multicast packets directly, so this project runs a single-container TypeScript server that serves the PWA and bridges commands over WebSockets:

- **Frontend:** Next.js 16 (App Router, Turbopack), React 19, Tailwind CSS v4, shadcn/ui (Base UI), Web App Manifest & Service Worker
- **Backend Bridge:** Bun + unified HTTP/WebSocket server (`server.ts`, `ws`)
- **TV Protocol:** Custom Base-128 varint-framed Android TV Remote Protocol v2 client (`server/atv-protocol.ts`) built on `protobufjs` and `node-forge` — handles split TCP chunks, coalesced multi-frame packets, feature negotiation, keepalive pings, half-open socket detection, IME counters with keycode fallback, and auto-reconnection
- **Discovery & Wake-on-LAN:** `bonjour-service` for mDNS auto-discovery on Wi-Fi, manual IP support, and `server/wol.ts` for host ARP MAC auto-learning (`/proc/net/arp`) and UDP magic packet broadcast
- **Storage:** Atomic local JSON store (`./data/store.json` locally, `/data/store.json` in Docker) with `0600` permissions for saved TV profiles, MAC addresses, mTLS pairing certificates, and app shortcuts

## Quick Start (Docker Compose)

Recommended for always-on LAN self-hosting:

```bash
docker compose up -d --build
```

By default, Docker Compose binds to port **`3001`** with `network_mode: host` (required on Linux so mDNS auto-discovery, ARP MAC lookup, and Wake-on-LAN broadcasts work on your Wi-Fi network) and persists paired TV certificates in `./data`.

Open `http://<your-server-lan-ip>:3001` on your phone, tap **TVs**, and pair with the 6-character code displayed on your TV.

> **macOS / Windows Docker Desktop:** Host networking behaves differently on Docker Desktop. Comment out `network_mode: host`, uncomment the `ports` mapping in `compose.yaml`, and add your TV by IP address in the **TVs** drawer.

## Local Development

Requires [Bun](https://bun.sh) (`>= 1.3`).

```bash
bun install
bun run dev
```

Open the printed **Network** URL (e.g. `http://192.168.x.x:3000`) on your phone over the same Wi-Fi network as your TV.

### Available Scripts

```bash
bun run dev        # Start unified Next.js + WebSocket dev server
bun run build      # Build production Next.js bundle
bun run start      # Run production server (NODE_ENV=production)
bun run typecheck  # TypeScript type-check
bun run lint       # ESLint
bun run format     # Prettier
```

## Configuration

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3000` (`3001` in Compose) | HTTP & WebSocket listen port |
| `HOSTNAME` | `0.0.0.0` | Network interface bind address |
| `DATA_DIR` | `./data` (`/data` in Docker) | Directory for `store.json` (paired TVs, certs, apps) |
| `LOG_LEVEL` | `info` | Server log verbosity (`debug`, `info`, `warn`, `error`) |
| `LOG_FORMAT` | text | Set to `json` for structured JSON log lines |
| `ATV_DEBUG` | `0` | Set to `1` for verbose Android TV Remote v2 protocol logs |
| `ATV_LOG_TEXT` | `0` | Set to `1` temporarily to include raw typed text in IME debug logs |

### Endpoints

- `GET /api/health` — Server uptime, active WebSocket clients, and connected TV counts
- `GET /api/logs` — Recent in-memory sanitized logs (supports `?limit=200&level=info&scope=...`; sensitive keys such as certs, keys, and PINs are automatically redacted)
- `WS /ws` — Real-time bidirectional remote control and TV state stream

## PWA Notes

- On **iOS Safari** and **Android Chrome**, use **Share → Add to Home Screen** (or **Install App**) for a full-screen standalone remote.
- Service Worker offline caching requires HTTPS (for example via a LAN reverse proxy like Caddy or Tailscale HTTPS) or `localhost`. Plain LAN HTTP still works for full remote control and Add to Home Screen.

## License

MIT
