#!/bin/zsh
# The headless Chrome that every .mjs here talks to. Always muted: the game starts its own sound on load.   ./chrome.sh &   (stop it with: kill %1)
exec "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --mute-audio --use-angle=metal --ignore-gpu-blocklist --enable-gpu \
  --no-first-run --no-default-browser-check --disable-extensions --hide-scrollbars --force-color-profile=srgb \
  --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows \
  --remote-debugging-port=${PORT:-9477} --user-data-dir="${0:A:h}/prof" about:blank
