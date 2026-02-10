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

To route commands to local Codex CLI and allow local repo sessions:

```bash
cp apps/orchestrator/.env.example apps/orchestrator/.env
```

Set in `apps/orchestrator/.env`:

```bash
AGENT_PROVIDER=codex_cli
ENABLE_LOCAL_WORKSPACE=true
LOCAL_REPOS_ROOT=/Users/<you>
```

### 4) Use Codex locally from terminal

Run Codex directly in your local terminal in your project repo:

```bash
codex
```

### 5) Run mobile app

```bash
npm run -w @thin-ide/mobile start
```

In the mobile app:

1. Set `Codex server URL`:
   - iOS simulator: `http://localhost:8787`
   - Physical phone: `http://<YOUR_MAC_LAN_IP>:8787`
2. Tap `Connect Codex`
3. (Optional) Fill `Local repo path on Mac` with an absolute path, such as `/Users/<you>/my-repo`
4. Tap `New Session`
5. Send command, for example: `Build a React todo app with TypeScript`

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
- Mobile cannot connect: verify phone and Mac are on same network, and use LAN IP instead of `localhost`.

## ngrok multi-port forwarding

This repo includes `ngrok.yml` with tunnels for:

- Orchestrator: `8787`
- App preview ports: `10001` through `10010`

Start all configured tunnels:

```bash
ngrok start --config ./ngrok.yml --all
```

Then use the `orchestrator` tunnel URL as `EXPO_PUBLIC_ORCHESTRATOR_URL` when launching mobile.

When you run:

```bash
npm run -w @thin-ide/orchestrator dev
```

the orchestrator will automatically run `ngrok start --config ./ngrok.yml --all` (from repo root) and print the mobile launch command with the detected `orchestrator` tunnel URL.
