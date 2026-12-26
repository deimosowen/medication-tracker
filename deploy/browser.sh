#!/bin/bash
set -euo pipefail
state=/var/lib/medication-journal
app=/opt/medication-journal/app
opts=(--rm --init --cap-drop=ALL --security-opt=no-new-privileges --pids-limit=640 --memory=1152m --shm-size=256m --read-only --tmpfs /tmp:rw,nosuid,nodev,size=230m,mode=1777
 --user "$(id -u medication-journal):$(id -g medication-journal)"
 -v "$app:/app:ro" -v "/opt/medication-journal/browser/display.sh:/usr/local/bin/medlog-display.sh:ro" -v "/opt/medication-journal/browser/policy.json:/etc/chromium/policies/managed/journal.json:ro")
case "${1:-worker}" in
 probe)
   docker run "${opts[@]}" --tmpfs "/profile:rw,size=80m,uid=$(id -u medication-journal),gid=$(id -g medication-journal),mode=0700" medication-invitro:1 --probe
   ;;
 worker)
   exec docker run "${opts[@]}" --name medication-invitro -v "$state/profile:/profile" -v "$state/bridge:/bridge" medication-invitro:1
   ;;
 *) exit 2;;
esac
