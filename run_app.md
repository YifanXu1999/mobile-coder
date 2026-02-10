# Run On Android Phone + Mac (Tailscale Funnel)

## 1) Start backend on Mac

```bash
cd "$(dirname "$0")"
npm install
cp apps/orchestrator/.env.example apps/orchestrator/.env
npm run dev:orchestrator
```

Keep this terminal running.

## 2) Ensure Tailscale is running on Mac

```bash
tailscale up
tailscale status --json
```

If `tailscale` is not found, install from `https://tailscale.com/download`.

## 3) Configure required Funnel mappings

```bash
tailscale funnel --bg --yes --https=443 http://127.0.0.1:8787
tailscale funnel --bg --yes --https=8443 http://127.0.0.1:10001
tailscale funnel --bg --yes --https=10000 http://127.0.0.1:10002
tailscale funnel status --json
```

## 4) Start mobile app on Mac (new terminal)

```bash
cd "$(dirname "$0")"
npm run dev:mobile:funnel
```

Scan the Expo QR code in Expo Go on Android.

## 5) Use the app

- Tap `New Session`
- Send a command, for example:
  - `Create a basic HTML page with a red button`

## Notes

- Users on the phone do not need to install Tailscale.
- The phone connects to your desktop through the public Funnel URL.

## Troubleshooting

1. Ensure Docker Desktop is running (session creation depends on Docker).
2. If startup warns `Tailscale backend is not running`, run `tailscale up`.
3. If startup warns missing funnel mappings, run the three `tailscale funnel --https=...` commands above.
4. If you see `Error: spawn adb ENOENT`:
   - You do not need `adb` for QR-based Expo Go workflow. Restart and scan QR in Expo Go, do not press `a`.
   - If you want CLI Android launching, install platform tools:

```bash
brew install --cask android-platform-tools
adb version
```

5. If you see `Failed to resolve the Android SDK path` and want emulator/USB launch:

```bash
echo 'export ANDROID_HOME=$HOME/Library/Android/sdk' >> ~/.zshrc
echo 'export ANDROID_SDK_ROOT=$ANDROID_HOME' >> ~/.zshrc
echo 'export PATH=$PATH:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator' >> ~/.zshrc
source ~/.zshrc
```

Install Android Studio SDK components if `$HOME/Library/Android/sdk` does not exist.
