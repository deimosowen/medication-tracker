#!/bin/sh
set -eu
umask 077
export DISPLAY=:99
mkdir -p "$HOME"
Xvfb "$DISPLAY" -screen 0 1280x820x24 -nolisten tcp -noreset >/dev/null 2>&1 &
sleep 0.6
if [ "$#" -eq 0 ]; then
    x11vnc -display "$DISPLAY" -localhost -listen 127.0.0.1 -nopw -forever -noshared -rfbport 5900 -quiet -noclipboard -nosetclipboard -nosel -noxdamage >/dev/null 2>&1 &
    socat UNIX-LISTEN:/bridge/screen.sock,unlink-early,mode=0600,fork TCP:127.0.0.1:5900 >/dev/null 2>&1 &
fi
exec node build/server/invitro-worker.js "$@"
