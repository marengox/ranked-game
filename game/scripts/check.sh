#!/bin/sh
# Layout check for the game. Headless Chrome (WebGL through SwiftShader)
# loads the game with ?check=1 on the offline fixture and reports, per line:
#   the page does not scroll, nothing spills out of the viewport, panels do not overlap and leave the middle of the
#   stage free, no clipped boxes, no JS errors, charts drawn, a WebGL canvas exists; then the same with a player
#   panel and the boss panel open. Prints one JSON line per season theme x light/dark x window size ("ok":true
#   means all of it). Exit code 1 if any line is not ok, 2 if there is no Chrome or no server.
# The page measures only when it is ready (fonts loaded, layout and stage anchors unchanged for several rendered frames;
# see src/hud/check.js), not after a fixed sleep: a machine that is slow or busy takes longer instead of failing. The
# virtual-time budget below is only a generous ceiling. If a line never finishes, its report says where it stopped.
# Runs do not disturb each other: the dev server gets a free port, and the reports go to a private temp directory
# (screenshots go to $OUT, so two runs at the same time only compete for the pictures).
# After those lines come the ring lines ("ring <theme> <scheme> <w,h> <locs> {...}"): the same check with the heroes put by ?locs= in places that stand them
# differently round the boss (an even three-city spread, nobody placed, two in one city and one far away, ...), at the smallest size, dark and light: wherever the ring
# turns, no foot, head, numeral or tag may sit under a panel or on another hero. Then the tools panel's lines ("tools <theme> <scheme> <w,h> {...}"): the same theme x scheme x size
# matrix, each opening the DAILY LP (weeks), MATCH HISTORY (history) and WORK tabs of Cleo, Ben and Ada (see src/hud/check.js). The tools need the game API, so
# they run only when RANKED_SERVER names a running server with the game API and demo data (npm run trial; the dev server proxies to it). No sleeps: a view is measured when its tab has loaded and
# stopped moving. A tool view fails on page scroll, an element spilling out of the panel, horizontal overflow in a table,
# list or cell, a clipped button, a one-line label broken over two, text under 15px, a panel box that moves or resizes between
# views, an API error or a JS error.
# Screenshots go to $OUT (default /tmp/ranked-game)/<theme>-<scheme>-<w>x<h>.png (+ -player / -boss panels at 1440x900, and
# -tools-weeks / -history / -work, and Ada's -tools-ada-weeks / -work, at 1440x900). Look at them: the check cannot judge art.
#
#   scripts/check.sh                       starts its own servers, checks every theme
#   scripts/check.sh http://localhost:5174/play/   uses a running dev server (or vite preview of a build); its api/ must reach a
#                                          server for the tools lines
#   THEMES="haunted glacier" SIZES="1280,720" scripts/check.sh   fewer lines
#   RING="london,sf,tokyo none" scripts/check.sh   the ring lines (below): which ?locs= to try; RING="" skips them
#   RANKED_SERVER=http://localhost:3000 scripts/check.sh   also the tools lines (TOOLS=0 forces them off)
set -u
dir=$(cd "$(dirname "$0")/.." && pwd)
C=${CHROME_BIN:-$(find "$HOME/Library/Caches/ms-playwright" "$HOME/.cache/ms-playwright" -type f -name chrome-headless-shell 2>/dev/null | head -1)}
[ -x "$C" ] || { echo "chrome-headless-shell not found under the Playwright caches: set CHROME_BIN"; exit 2; }
base=${1:-}
work=$(mktemp -d)
server_url=${RANKED_SERVER:-}
if [ -n "$server_url" ]; then tools=${TOOLS:-1}; else tools=0; fi
freeport() { node -e "const s=require('net').createServer().listen(0,'127.0.0.1',()=>{console.log(s.address().port);s.close()})"; }
server=; port=; app=; appport=; tbase=
# own servers: the app on a database (for the tools) and a dev server proxying to it as Cleo
# own dev server (at /play/, like production), proxying to RANKED_SERVER when given
startvite() { (cd "$dir" && RANKED_SERVER=${3:-http://127.0.0.1:9} exec npx vite --port $1 --strictPort >"$work/$2.log" 2>&1) & }
if [ -z "$base" ]; then
  port=$(freeport)
  startvite $port server "$server_url"; server=$!
  base="http://localhost:$port/play/"
fi
tbase=$base
trap 'kill $server $app 2>/dev/null; for p in $port $appport; do [ -n "$p" ] && lsof -ti tcp:$p 2>/dev/null | xargs kill 2>/dev/null; done; rm -rf "$work"' EXIT INT TERM
waitfor() { for i in $(seq 1 120); do curl -sf -o /dev/null "$1" && return 0; sleep 0.5; done; return 1; }
waitfor "$base" || { echo "no server at $base"; exit 2; }
if [ "$tools" = 1 ]; then
  # the board must really come from the server behind the dev proxy
  curl -sf "${tbase}api/board?demo=1" >/dev/null || { echo "tools: ${tbase}api/board does not answer: is a server with the game API at $server_url? (TOOLS=0 skips the tools lines)"; exit 2; }
fi
curl -sf -o /dev/null "${base}src/main.js" # warm up the module transform (a cold dev server serves the first page slowly)
THEMES=${THEMES:-haunted glacier meadow volcano}
SIZES=${SIZES:-1280,720 1440,900 1920,1080}
out=${OUT:-/tmp/ranked-game}; mkdir -p "$out"
GPU="--use-angle=swiftshader --enable-unsafe-swiftshader --hide-scrollbars --no-first-run"
run() { prof=$(mktemp -d); "$C" --user-data-dir="$prof" $GPU "$@" 2>/dev/null; rm -rf "$prof"; }
# the tools lines keep the scrollbars (classic ones take width, which is what makes a panel's columns jump between tabs)
GPU_BARS="--use-angle=swiftshader --enable-unsafe-swiftshader --no-first-run"
runbars() { prof=$(mktemp -d); "$C" --user-data-dir="$prof" $GPU_BARS "$@" 2>/dev/null; rm -rf "$prof"; }
# report <runner> <args>: the page title (the report) of a ?check=1 page. A browser that is killed or starved on a busy
# machine leaves no report, or one that says "check unfinished"; that says nothing about the layout, so it is run again (up to
# three times). A finished report that says "not ok" is never retried.
report() {
  for attempt in 1 2 3; do
    out=$("$@" | grep -o '<title>[^<]*</title>' | sed -e 's/<title>//' -e 's#</title>##' -e 's/&quot;/"/g' -e 's/&amp;/\&/g' -e 's/&lt;/</g')
    case "$out" in ''|'check unfinished'*) ;; *) break ;; esac
  done
  printf '%s' "$out"
}
ring() { # theme scheme size locs
  res=$(report run --force-prefers-reduced-motion --window-size=$3 --virtual-time-budget=90000 --dump-dom "${base}?fixture=1&check=1&theme=$1&scheme=$2&locs=$4")
  echo "ring $1 $2 $3 $4 ${res:-no report}" > "$work/ring-$1-$2-$3-$4.txt"
}
check() { # theme scheme size
  res=$(report run --force-prefers-reduced-motion --window-size=$3 --virtual-time-budget=90000 --dump-dom "${base}?fixture=1&check=1&theme=$1&scheme=$2")
  echo "$1 $2 $3 ${res:-no report}" > "$work/check-$1-$2-$3.txt"
}
tcheck() { # base theme scheme size players
  res=$(report runbars --force-prefers-reduced-motion --window-size=$4 --virtual-time-budget=90000 --dump-dom "$1?check=1&tools=$5&theme=$2&scheme=$3")
  echo "tools $2 $3 $4 ${res:-no report}" > "$work/tools-$2-$3-$4.txt"
}
tshot() { # theme scheme size file hash
  rm -f "$out/$4.png"
  for attempt in 1 2 3; do # a starved browser can die before it writes the picture
    run --force-prefers-reduced-motion --window-size=$3 --virtual-time-budget=20000 --screenshot="$out/$4.png" "${tbase}?quiet=1&theme=$1&scheme=$2#$5" >/dev/null
    [ -s "$out/$4.png" ] && break
  done
}
shot() { # theme scheme size file [extra query]
  rm -f "$out/$4.png"
  for attempt in 1 2 3; do
    run --force-prefers-reduced-motion --window-size=$3 --virtual-time-budget=20000 --screenshot="$out/$4.png" "${base}?fixture=1&quiet=1&theme=$1&scheme=$2${5:-}" >/dev/null
    [ -s "$out/$4.png" ] && break
  done
}
# jobs run four at a time; wait only for them (never for the dev server we may have started)
pids=""; n=0
spawn() { "$@" & pids="$pids $!"; n=$((n+1)); [ $((n % 4)) = 0 ] && { wait $pids; pids=""; }; return 0; }
# ROSTER=only runs just the offline standings/keyboard acceptance matrix; ROSTER=0 skips it.
if [ "${ROSTER:-1}" != 0 ]; then
  roster() { node "$dir/scripts/roster-check.mjs" "$C" "$base" "$1" "$2" "$3" > "$work/roster-$1-$2-$3.txt" 2>&1; }
  for t in $THEMES; do for sc in dark light; do for s in $SIZES; do spawn roster "$t" "$sc" "$s"; done; done; done
  [ -n "$pids" ] && wait $pids; pids=""
  roster_fail=0
  for file in "$work"/roster-*.txt; do cat "$file"; grep -q '"ok":true' "$file" || roster_fail=1; done
  [ "$roster_fail" = 0 ] || exit 1
  [ "${ROSTER:-1}" != only ] || exit 0
fi
for t in $THEMES; do for sc in dark light; do for s in $SIZES; do spawn check $t $sc $s; done; done; done
[ -n "$pids" ] && wait $pids; pids=""
RING=${RING-london,sf,tokyo none sydney,nyc,berlin}
for t in $THEMES; do for sc in dark light; do for l in $RING; do spawn ring $t $sc 1280,720 $l; done; done; done
[ -n "$pids" ] && wait $pids; pids=""
if [ "$tools" = 1 ]; then
  for t in $THEMES; do for sc in dark light; do for s in $SIZES; do
    spawn tcheck "$tbase" $t $sc $s cleo,ben,ada
  done; done; done
  [ -n "$pids" ] && wait $pids; pids=""
fi
for t in $THEMES; do
  for sc in dark light; do
    for s in $SIZES; do spawn shot $t $sc $s "$t-$sc-$(echo $s | tr , x)"; done
    spawn shot $t $sc 1440,900 "$t-$sc-1440x900-player" "&select=cleo"
    spawn shot $t $sc 1440,900 "$t-$sc-1440x900-boss" "&select=boss"
    [ "$tools" = 1 ] && { for tab in weeks history work; do spawn tshot $t $sc 1440,900 "$t-$sc-1440x900-tools-$tab" "work/cleo/$tab"; spawn tshot $t $sc 1440,900 "$t-$sc-1440x900-tools-ada-$tab" "work/ada/$tab"; done; }
  done
done
[ -n "$pids" ] && wait $pids
fail=0
for t in $THEMES; do for sc in dark light; do for s in $SIZES; do
  line=$(cat "$work/check-$t-$sc-$s.txt" 2>/dev/null || echo "$t $sc $s no report")
  echo "$line"
  case "$line" in *'"ok":true'*) ;; *) fail=1 ;; esac
done; done; done
for t in $THEMES; do for sc in dark light; do for l in $RING; do
  line=$(cat "$work/ring-$t-$sc-1280,720-$l.txt" 2>/dev/null || echo "ring $t $sc 1280,720 $l no report")
  echo "$line"
  case "$line" in *'"ok":true'*) ;; *) fail=1 ;; esac
done; done; done
if [ "$tools" = 1 ]; then
  for t in $THEMES; do for sc in dark light; do for s in $SIZES; do
    line=$(cat "$work/tools-$t-$sc-$s.txt" 2>/dev/null || echo "tools $t $sc $s no report")
    echo "$line"
    case "$line" in *'"ok":true'*) ;; *) fail=1 ;; esac
  done; done; done
fi
echo "screenshots in $out: $(ls "$out"/*.png 2>/dev/null | wc -l | tr -d ' ') files"
[ $fail = 0 ] && echo "all lines ok" || echo "FAILED"
exit $fail
