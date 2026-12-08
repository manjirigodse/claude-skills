#!/bin/bash
# usage: runspec.sh <logname> <spec...>   (detached, waits <=230s, prints compact summary)
cd "/Users/manjirigodse/Documents/Manjiri Workspace/qa-automation-playwright"
N=$1; shift; L=/tmp/$N.log; rm -f $L
(HEADLESS=true TEST_ENV=qa RETRIES=0 POST_RESULT_TO_XRAY=false OP_FRESHNESS_CHECK_INTERVAL_MINUTES=100000 npx playwright test "$@" --project=Chrome --reporter=list > $L 2>&1; echo "EXIT:$?" >> $L) >/dev/null 2>&1 </dev/null &
for i in $(seq 23); do grep -q '^EXIT:' $L 2>/dev/null && break; sleep 10; done
if grep -q '^EXIT:' $L; then node ~/.claude/suite-doctor/eforms/tools/fails.mjs $L; sed -E 's/\x1b\[[0-9;]*m//g' $L | grep -E "^\s+✓\s+[0-9]+ " | sed -E 's/\[Chrome\] › tests\/eforms\/tests\///' | cut -c1-110; else echo "STILL RUNNING: $L"; fi
