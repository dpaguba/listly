#!/bin/sh
folder=$(cd "$(dirname "$0")" && pwd -P)
app="$folder/app"
node="$app/node"

if [ ! -f "$node" ]; then
  echo 'Listly cannot start: this file must stay in the folder "Listly", next to the folder "app".'
  exit 1
fi

# macOS marks every downloaded file, and blocks the image library inside even after this file was
# allowed. Opening this file is the permission for the whole app, so the mark goes from its folder only.
/usr/bin/xattr -dr com.apple.quarantine "$app" 2>/dev/null

unset NODE_OPTIONS NODE_PATH
if ! "$node" --version >/dev/null 2>&1; then
  echo "Listly cannot start on this Mac. It needs macOS 13.5 or newer and the download for its chip:"
  echo "macos-arm64 for Apple chips, macos-x64 for Intel. The Apple menu > About This Mac shows both."
  exit 1
fi

export LISTLY_HOME="${LISTLY_HOME:-$HOME/Library/Application Support/Listly}"
export LISTLY_OPEN="${LISTLY_OPEN:-1}"

echo "Keep this window open while you use Listly. Press Control+C here to stop it."
exec "$node" "$app/server/dist/index.js"
