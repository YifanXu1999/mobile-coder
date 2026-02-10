# Thin IDE (Local Codex + Mobile Control)

This project provides two ways to work with code on your local machine:

- Local computer: use terminal directly with the `codex` command.
- Mobile device: connect to your local orchestrator, browse project repositories on your local computer, and send build/edit commands to Codex.

## Architecture

- `apps/orchestrator`: Node.js + TypeScript backend that manages sessions, Docker sandboxes, tools, and real-time events.
- `apps/mobile`: Expo React Native client for chat commands, file browsing, logs, and preview.

## Core capabilities

- Session creation and lifecycle management
- Codex/agent command execution through `/api/sessions/:sessionId/command`
- File tree and file content APIs for repository browsing
- Live terminal/log streaming with Socket.IO
- Optional web preview endpoint

## Quick start

### 1) Prerequisites

- Node.js + npm
- Docker Desktop (or equivalent Docker engine)
- Codex CLI installed on your local computer

### 2) Install

```bash
npm install
cp apps/orchestrator/.env.example apps/orchestrator/.env
```

### 3) Run orchestrator on local computer

```bash
npm run dev:orchestrator
```

Default server URL: `http://localhost:8787`

To route commands to local Codex CLI and allow local repo sessions, set in `apps/orchestrator/.env`:

```bash
AGENT_PROVIDER=codex_cli
ENABLE_LOCAL_WORKSPACE=true
LOCAL_REPOS_ROOT=/Users/<you>
TAILSCALE_PREVIEW_PORTS=10001,10002
```

### 4) Use Codex locally from terminal

Run Codex directly in your local terminal in your project repo:

```bash
codex
```

### 5) Run mobile app (Funnel workflow)

```bash
npm run dev:mobile:funnel
```

This script automatically reads your Tailscale Funnel mapping and injects `EXPO_PUBLIC_ORCHESTRATOR_URL`.

Important:
- Mobile users do not need to install Tailscale.
- The phone only needs internet access to reach the public Funnel URL.

## Tailscale Funnel setup

Set up these mappings on your desktop (one-time or when config is reset):

```bash
tailscale up
tailscale funnel --bg --yes --https=443 http://127.0.0.1:8787
tailscale funnel --bg --yes --https=8443 http://127.0.0.1:10001
tailscale funnel --bg --yes --https=10000 http://127.0.0.1:10002
```

Check status:

```bash
tailscale status --json
tailscale funnel status --json
```

If `tailscale` is missing, install from: `https://tailscale.com/download`.

## API sketch

- `GET /health`
- `POST /api/sessions`
  - body supports:
    - `{}` for Docker-backed workspace session
    - `{ "mode": "local", "localWorkspacePath": "/absolute/path/to/repo" }` for local repo session
- `GET /api/sessions/:sessionId`
- `DELETE /api/sessions/:sessionId`
- `GET /api/sessions/:sessionId/tree?path=.`
- `GET /api/sessions/:sessionId/file?path=...`
- `PUT /api/sessions/:sessionId/file`
- `POST /api/sessions/:sessionId/run`
- `POST /api/sessions/:sessionId/preview`
- `POST /api/sessions/:sessionId/command`

## Troubleshooting

- `ENOENT /var/run/docker.sock`: Docker engine is not running.
- `EADDRINUSE 8787`: another process is already using port `8787`.
- Mobile cannot connect: verify orchestrator is running and `tailscale funnel status --json` includes the `8787` mapping.
- Preview URLs are localhost only: configure Funnel mappings for preview ports `10001` and `10002`.
