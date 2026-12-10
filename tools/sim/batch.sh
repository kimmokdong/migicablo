#!/usr/bin/env bash
# Run N seeds of a bot/cards policy in parallel and print one summary line per seed.
# usage: bash tools/sim/batch.sh <bot> <cards> <minutes> <seed...>
bot=$1; cards=$2; mins=$3; shift 3
for s in "$@"; do (npx tsx tools/sim/run.ts --seed $s --bot $bot --cards $cards --minutes $mins 2>&1 | grep -E "survived|level @|seals" | tr '\n' ' ' | sed "s/^/$s: /"; echo) & done; wait
