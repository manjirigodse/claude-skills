#!/bin/bash
# Local Playwright run with a chosen repeat count and optional HTML report. Detached; waits <=230 s per call.
#
# start:  localrun.sh <label> [--repeat 1|3] [--report none|html] [--trace] [--env K=V ...] -- <spec-or-dir...> [-- extra playwright args]
# wait:   localrun.sh --wait <label>        (re-run until it prints a summary instead of STILL RUNNING)
# env:    PRODUCT (default eforms)  REPO (default git root)  TEST_ENV (default qa)  GREP_INVERT="EF-19050"
# out:    ~/.claude/suite-doctor/<product>/localruns/<yyyymmdd-hhmm>-<label>/  run.log, junit.xml, [html-report/], summary.md
# Always: headless, RETRIES=0, Xray posting OFF, op freshness check off. Only list+junit(+html) reporters: nothing is posted.
# NOT evidence for a merge request: for that use verify3x.sh (always 3x, with zip). Same login user must not run in two
# local runs at once (data-isolation rule 2 + lockout): the caller (lead) guarantees that.
set -u
PRODUCT=${PRODUCT:-eforms}
ROOT=${LOCALRUN_ROOT:-$HOME/.claude/suite-doctor/$PRODUCT/localruns}

summarize() { # $1 = out dir
  OUT="$1" node -e '
const fs=require("fs");const o=process.env.OUT;const meta=JSON.parse(fs.readFileSync(o+"/meta.json","utf8"));let x="";try{x=fs.readFileSync(o+"/junit.xml","utf8")}catch{}
const rows={};for(const m of x.matchAll(/<testcase\b([^>]*?)(\/>|>([\s\S]*?)<\/testcase>)/g)){
  const name=(m[1].match(/name="([^"]*)"/)||[])[1]||"?";const file=((m[1].match(/classname="([^"]*)"/)||[])[1]||"").split(/[\\\/]/).pop();
  const failed=/<(failure|error)\b/.test(m[3]||"");const skipped=/<skipped\b/.test(m[3]||"");
  const k=file+" | "+name.replace(/&amp;/g,"&").replace(/&apos;/g,"\x27").replace(/&quot;/g,"\"").replace(/&gt;/g,">").slice(0,110);
  (rows[k]??={runs:0,pass:0,fail:0,skip:0});const r=rows[k];r.runs++;skipped?r.skip++:failed?r.fail++:r.pass++}
const keys=Object.keys(rows).sort();const n=meta.repeat;
const ok=keys.length>0&&keys.every(k=>rows[k].pass===n&&rows[k].fail===0);
let md=`# local run: ${meta.label}\n- ${meta.branch} @ ${meta.sha}, env ${meta.env}, repeat ${n}, report ${meta.report}, exit ${meta.exit}\n- ${ok?`every test passed ${n} of ${n}`:`NOT every test passed ${n} of ${n}`} (${keys.length} tests)\n`+(meta.report==="html"?`- HTML: ${o}/html-report/index.html\n`:"")+`\n| Test | Runs | Passed | Failed |\n|---|---|---|---|\n`;
for(const k of keys){const r=rows[k];md+=`| ${k.replace(/\|/g,"/").replace(" / "," | ")} | ${r.runs} | ${r.pass} | ${r.fail} |\n`}
if(!keys.length)md+="| (no junit results: see run.log) | | | |\n";
fs.writeFileSync(o+"/summary.md",md);console.log(md.split("\n").slice(0,60).join("\n"))'
  grep -q '^EXIT:[^0]' "$1/run.log" && node "$HOME/.claude/skills/suite-doctor/tools/fails.mjs" "$1/run.log" 2>/dev/null | head -40
  echo "RUN FOLDER: $1"
}

wait_for() { # $1 = out dir
  for i in $(seq 23); do grep -q '^EXIT:' "$1/run.log" 2>/dev/null && break; sleep 10; done
  if grep -q '^EXIT:' "$1/run.log" 2>/dev/null; then
    node -e 'const f=process.argv[1]+"/meta.json",m=JSON.parse(require("fs").readFileSync(f));m.exit=require("fs").readFileSync(process.argv[1]+"/run.log","utf8").match(/^EXIT:(\d+)/m)[1];require("fs").writeFileSync(f,JSON.stringify(m))' "$1"
    summarize "$1"
  else echo "STILL RUNNING: re-run 'localrun.sh --wait $(basename "$1" | sed 's/^[0-9-]*//')'  (folder $1)"; fi
}

if [ "${1:-}" = "--wait" ]; then
  L=${2:?label}; D=$(cat "/tmp/localrun-$L.path" 2>/dev/null) || { echo "unknown label $L"; exit 2; }
  wait_for "$D"; exit 0
fi

LABEL=${1:?label required}; shift
REPEAT=1; REPORT=none; TRACE=off; ENVS=(); SPECS=(); EXTRA=()
while [ $# -gt 0 ]; do case "$1" in
  --repeat) REPEAT=$2; shift 2;; --report) REPORT=$2; shift 2;; --trace) TRACE=on; shift;;
  --env) ENVS+=("$2"); shift 2;; --) shift; break;; *) echo "unknown flag $1 (specs go after --)"; exit 2;; esac; done
while [ $# -gt 0 ]; do [ "$1" = "--" ] && { shift; EXTRA=("$@"); break; }; SPECS+=("$1"); shift; done
[ ${#SPECS[@]} -gt 0 ] || { echo "give at least one spec or directory after --"; exit 2; }
case "$REPEAT" in 1|2|3) ;; *) echo "--repeat must be 1, 2 or 3"; exit 2;; esac
case "$REPORT" in none|html) ;; *) echo "--report must be none or html"; exit 2;; esac

REPO=${REPO:-$(git rev-parse --show-toplevel)}; cd "$REPO" || exit 2
OUT="$ROOT/$(date +%Y%m%d-%H%M)-$LABEL"; mkdir -p "$OUT"; echo "$OUT" > "/tmp/localrun-$LABEL.path"
node -e 'require("fs").writeFileSync(process.argv[1]+"/meta.json",JSON.stringify({label:process.argv[2],repeat:+process.argv[3],report:process.argv[4],env:process.argv[5],branch:process.argv[6],sha:process.argv[7],exit:"?"}))' \
  "$OUT" "$LABEL" "$REPEAT" "$REPORT" "${TEST_ENV:-qa}" "$(git branch --show-current)" "$(git rev-parse --short HEAD)"
RPT=list,junit; [ "$REPORT" = html ] && RPT=list,junit,html
GI=(); [ -n "${GREP_INVERT:-}" ] && GI=(--grep-invert "$GREP_INVERT")
( env ${ENVS[@]+"${ENVS[@]}"} HEADLESS=true TEST_ENV=${TEST_ENV:-qa} RETRIES=0 POST_RESULT_TO_XRAY=false OP_FRESHNESS_CHECK_INTERVAL_MINUTES=100000 \
    PLAYWRIGHT_HTML_REPORT="$OUT/html-report" PLAYWRIGHT_HTML_OPEN=never PLAYWRIGHT_JUNIT_OUTPUT_FILE="$OUT/junit.xml" \
    npx playwright test "${SPECS[@]}" ${GI[@]+"${GI[@]}"} ${EXTRA[@]+"${EXTRA[@]}"} --repeat-each=$REPEAT --project=Chrome --trace=$TRACE --reporter=$RPT > "$OUT/run.log" 2>&1
  echo "EXIT:$?" >> "$OUT/run.log" ) >/dev/null 2>&1 </dev/null &
wait_for "$OUT"
