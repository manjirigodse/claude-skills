#!/bin/bash
# Final verification with EVIDENCE for the merge request: runs the given specs 3 times in a row (--repeat-each=3) and
# keeps an HTML report, a JUnit XML, the run log and a short markdown summary in a dated folder OUTSIDE the repo.
#
# usage:  verify3x.sh <label> <spec-or-dir> [more specs...]        (run from anywhere)
# env:    PRODUCT (default eforms)   REPO (default: current git root)   TEST_ENV (default qa)
#         GREP_INVERT="EF-19050"     optional: tests to leave out (known-failing, documented in the MR)
#         EVIDENCE_ROOT              default ~/.claude/suite-doctor/<product>/evidence
#
# Output: <EVIDENCE_ROOT>/<yyyymmdd-hhmm>-<label>/
#           html-report/   open index.html (attach the zip to the MR)
#           junit.xml      machine-readable results
#           run.log        list-reporter log
#           evidence-summary.md   table: test | runs | passed | failed  (paste into the MR description)
#           evidence.zip   html-report + junit + summary + log
#
# Notes: HEADLESS, RETRIES=0 (a retry would hide a flaky pass), Xray posting OFF, trace OFF to keep the report small
#        (failure screenshots stay). Only Playwright reporters run: nothing is posted anywhere.
#        Takes as long as 3x the specs: run it in the background and wait (see CLAUDE.md "Running Playwright").
set -u
LABEL=${1:?label required}; shift
[ $# -gt 0 ] || { echo "give at least one spec or directory"; exit 2; }
PRODUCT=${PRODUCT:-eforms}
REPO=${REPO:-$(git rev-parse --show-toplevel)}
OUT=${EVIDENCE_ROOT:-$HOME/.claude/suite-doctor/$PRODUCT/evidence}/$(date +%Y%m%d-%H%M)-$LABEL
mkdir -p "$OUT"; cd "$REPO" || exit 2
BRANCH=$(git branch --show-current); SHA=$(git rev-parse --short HEAD)
EXTRA=(); [ -n "${GREP_INVERT:-}" ] && EXTRA=(--grep-invert "$GREP_INVERT")

HEADLESS=true TEST_ENV=${TEST_ENV:-qa} RETRIES=0 POST_RESULT_TO_XRAY=false OP_FRESHNESS_CHECK_INTERVAL_MINUTES=100000 \
PLAYWRIGHT_HTML_REPORT="$OUT/html-report" PLAYWRIGHT_HTML_OPEN=never PLAYWRIGHT_JUNIT_OUTPUT_FILE="$OUT/junit.xml" \
  npx playwright test "$@" ${EXTRA[@]+"${EXTRA[@]}"} --repeat-each=3 --project=Chrome --trace=off --reporter=list,html,junit \
  > "$OUT/run.log" 2>&1
CODE=$?; echo "EXIT:$CODE" >> "$OUT/run.log"

# Summary table from the JUnit XML (one <testcase> per repeat).
OUT="$OUT" BRANCH="$BRANCH" SHA="$SHA" CODE="$CODE" LABEL="$LABEL" GREP_INVERT="${GREP_INVERT:-}" node -e '
const fs=require("fs");const o=process.env.OUT;let x="";try{x=fs.readFileSync(o+"/junit.xml","utf8")}catch{}
const rows={};for(const m of x.matchAll(/<testcase\b([^>]*?)(\/>|>([\s\S]*?)<\/testcase>)/g)){
  const name=(m[1].match(/name="([^"]*)"/)||[])[1]||"?";const file=((m[1].match(/classname="([^"]*)"/)||[])[1]||"").split(/[\\\/]/).pop();
  const failed=/<(failure|error)\b/.test(m[3]||"");const skipped=/<skipped\b/.test(m[3]||"");
  const k=file+" | "+name.replace(/&amp;/g,"&").replace(/&apos;/g,"\x27").replace(/&quot;/g,"\"").replace(/&gt;/g,">").slice(0,110);
  (rows[k]??={runs:0,pass:0,fail:0,skip:0});const r=rows[k];r.runs++;skipped?r.skip++:failed?r.fail++:r.pass++}
const keys=Object.keys(rows).sort();const tot=keys.reduce((a,k)=>(a.runs+=rows[k].runs,a.pass+=rows[k].pass,a.fail+=rows[k].fail,a),{runs:0,pass:0,fail:0});
const allGreen=keys.length>0&&keys.every(k=>rows[k].pass===3&&rows[k].fail===0);
let md=`# 3x verification evidence: ${process.env.LABEL}\n\n- Branch: \`${process.env.BRANCH}\` @ \`${process.env.SHA}\`\n- Mode: headless, retries 0, Xray posting off, \`--repeat-each=3\`\n- Playwright exit code: ${process.env.CODE}\n`+(process.env.GREP_INVERT?`- Excluded on purpose (grep-invert): \`${process.env.GREP_INVERT}\`\n`:"")+
`- Result: **${tot.pass} of ${tot.runs} runs passed, ${tot.fail} failed** across ${keys.length} tests - ${allGreen?"every test passed 3 of 3":"NOT every test passed 3 of 3"}\n\n| Test | Runs | Passed | Failed |\n|---|---|---|---|\n`;
for(const k of keys){const r=rows[k];md+=`| ${k.replace(/\|/g,"/").replace(" / "," | ")} | ${r.runs} | ${r.pass} | ${r.fail} |\n`}
md+=`\nReport: open \`html-report/index.html\` (inside evidence.zip).\n`;
fs.writeFileSync(o+"/evidence-summary.md",md);console.log(md.split("\n").slice(0,9).join("\n"));'

( cd "$OUT" && zip -rq evidence.zip html-report junit.xml evidence-summary.md run.log 2>/dev/null )
echo "EVIDENCE FOLDER: $OUT"; ls -la "$OUT/evidence.zip" 2>/dev/null | awk '{print "zip size:",$5,"bytes"}'
exit $CODE
