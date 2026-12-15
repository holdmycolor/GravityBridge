#!/bin/bash
# Run against an isolated, pinned snapshot. Never modifies /Applications.
set -euo pipefail
cd "$(dirname "$0")"
for command_name in node npm curl tar sandbox-exec; do command -v "$command_name" >/dev/null; done
workspace=$(mktemp -d)
workspace=$(cd "$workspace" && pwd -P)
export AGM_SRC="$workspace/source"
mkdir -p "$AGM_SRC" "$workspace/fixture/Resources"
revision=9713fc585877741a28e29b14cfc703014b596ba0
curl -fsSL --retry 1 "https://codeload.github.com/vahapogut/antigravity-add-model/tar.gz/$revision" |
  tar xz -C "$AGM_SRC" --strip-components=1
npm install --prefix "$workspace" --ignore-scripts --no-audit --no-fund --fetch-retries=1 @electron/asar@4.3.0 typescript@6.0.3 electron-log@5.4.3
cp /Applications/Antigravity.app/Contents/Resources/app.asar "$workspace/fixture/Resources/"
original_home="$HOME"
export HOME="$workspace/fixture"
policy='(version 1)(allow default)(deny network-outbound (remote ip "*:*"))(allow network-outbound (remote ip "localhost:*"))'
sandbox-exec -p "$policy" "$(command -v node)" "$AGM_SRC/scripts/deploy.mjs" --check --resources "$HOME/Resources" | grep 'CHECK PASSED'
sandbox-exec -p "$policy" "$(command -v node)" --experimental-strip-types --test *.test.mjs
if [[ ${1:-} == --desktop ]]; then
  app="$HOME/GravityBridge Test.app"
  node "$AGM_SRC/scripts/macos-clone.mjs" --target "$app"
  codesign --verify --deep --strict "$app"
  mkdir -p "$HOME/.gemini/antigravity"
  # The optional IDE installation wizard blocks unattended startup in a fresh test profile.
  profile="$HOME/Library/Application Support/GravityBridge Test"
  mkdir -p "$profile"
  (set -C; printf '%s\n' '{"ide-install-wizard-shown":"true"}' > "$profile/app_storage.json")
  env -i HOME="$HOME" CFFIXED_USER_HOME="$HOME" TMPDIR="$TMPDIR" PATH=/usr/bin:/bin:/usr/sbin:/sbin \
    "$app/Contents/MacOS/Antigravity" --user-data-dir="$HOME/profile" --disable-background-networking \
    --disable-component-update > "$HOME/desktop.log" 2>&1 &
  pid=$!
  trap 'kill -TERM "$pid" 2>/dev/null || true; wait "$pid" || true' EXIT
  for ((i=0;i<60;i++)); do
    port=$(sed -n 's/.*\[Proxy\] Server listening on http:\/\/127.0.0.1:\([0-9]*\).*/\1/p' "$HOME/desktop.log" | head -1)
    [[ -n "$port" ]] && break
    kill -0 "$pid"
    sleep 0.5
  done
  [[ -n "$port" ]] || { echo "未检测到代理启动，请查看 $HOME/desktop.log"; exit 1; }
  HOME="$original_home" node desktop-check.mjs "$HOME" "$port"
fi
