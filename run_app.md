# Run On Android Phone + Mac

## 1) Start backend on Mac

```bash
cd "$(dirname "$0")"
npm install
cp apps/orchestrator/.env.example apps/orchestrator/.env
npm run dev:orchestrator
```

Keep this terminal running.

## 2) Get your Mac LAN IP

```bash
ipconfig getifaddr en0
```

Example output: `192.168.1.25`

## 3) Verify phone can reach backend

On Android browser, open:

`http://192.168.1.25:8787/health`

Expected response:

`{"ok":true,"provider":"mock"}`

## 4) Start mobile app on Mac (new terminal)

```bash
cd "$(dirname "$0")"
EXPO_PUBLIC_ORCHESTRATOR_URL=http://192.168.1.25:8787 npm run -w @thin-ide/mobile start -- --tunnel
```

Scan the Expo QR code in Expo Go on Android.

## 5) Use the app

- Tap `New Session`
- Send a command, for example:
  - `Create a basic HTML page with a red button`

## Troubleshooting

1. Ensure Android phone and Mac are on the same Wi-Fi.
2. Allow incoming connections for Node and Docker in macOS firewall.
3. Try `--lan` instead of `--tunnel` (or vice versa).
4. Ensure Docker Desktop is running (session creation depends on Docker).
5. If you see `Error: spawn adb ENOENT`:
   - You do not need `adb` for QR-based Expo Go workflow. Restart and scan QR in Expo Go, do not press `a`.
   - If you want CLI Android launching, install platform tools:

```bash
brew install --cask android-platform-tools
adb version
```

6. If you see `Failed to resolve the Android SDK path` and want emulator/USB launch:

```bash
echo 'export ANDROID_HOME=$HOME/Library/Android/sdk' >> ~/.zshrc
echo 'export ANDROID_SDK_ROOT=$ANDROID_HOME' >> ~/.zshrc
echo 'export PATH=$PATH:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator' >> ~/.zshrc
source ~/.zshrc
```

Install Android Studio SDK components if `$HOME/Library/Android/sdk` does not exist.
