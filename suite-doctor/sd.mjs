#!/usr/bin/env node
/**
 * suite-doctor helper: ledger + CI-run ingest + clustering + resume digest.
 * Zero dependencies. All heavy parsing happens here so the model only reads short digests.
 *
 * State (resumable, outside git):   ~/.claude/suite-doctor/<product>/ledger.json   (+ logs/<runId>.log cache)
 * Knowledge (committed, in repo):   <repo>/tests/<product>/knowledge/failure-signatures.json
 *
 * Usage: node sd.mjs <command> <product> [args]
 *   init     <product> [--suite "<text>"] [--repo owner/name]
 *   ingest   <product> <runId|runUrl> [--repo owner/name] [--log-file path]
 *   resume   <product>                         short digest to start a session (<40 lines)
 *   status   <product>                         counts by state / bucket / area
 *   clusters <product> [--all]                 unresolved failures grouped by error signature
 *   next     <product> [--n 5] [--area X]      next work unit (largest unresolved cluster first)
 *   show     <product> <id>                    one test record
 *   set      <product> <id|--cluster SIG> <state> [--bucket B] [--note "..."]
 *   note     <product> "<handoff note>"        append a handoff note shown by resume
 *   phase    <product> <0-5|name>              record the current phase
 *   match    <product> "<error text>"          look the text up in the knowledge signatures
 *   sessions <product> [--env qa]              saved login sessions and their age
 *   dispatch <product> <agent> "<task>" [--ids a,b] [--bg <taskId>]   record an assistant going out (prints D<n>)
 *   landed   <product> <D<n>> "<outcome>"      record that the assistant returned (removes it from in-flight)
 *   inflight <product>                         assistants currently out
 *   drain    <product>                         apply every assistant result in inbox/ (results, landed, signatures, defects), then archive
 *   apply    <product> <file.json>             batch-apply an assistant's result block (clerk only; see references/result-contract.md)
 *
 * States:  new -> triaged -> in-progress -> fixed-unverified -> verified
 *          side exits: app-defect | needs-user | blocked-foundation | wontfix
 */
import fs from "fs";
import os from "os";
import path from "path";
import { spawnSync, execSync } from "child_process";

const HOME = os.homedir();
const STATE_ROOT = path.join(HOME, ".claude", "suite-doctor");
const OPEN = new Set(["new", "triaged", "in-progress", "blocked-foundation"]);
const DONE = new Set(["verified", "wontfix"]);
const STATES = new Set(["new", "triaged", "in-progress", "fixed-unverified", "verified", "app-defect", "needs-user", "blocked-foundation", "wontfix"]);

// ---------- helpers ----------
const die = (m) => { console.error("ERROR: " + m); process.exit(1); };
const ansi = /\x1b\[[0-9;]*m|\^\[\[[0-9;]*m/g;
const stripLine = (l) => l.replace(/^.*?\d{4}-\d\d-\d\dT[\d:.]+Z /, "").replace(ansi, "");
const now = () => new Date().toISOString();

function parseArgs(argv) {
  const pos = [], flags = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) {
      const k = argv[i].slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("--")) flags[k] = true; else { flags[k] = next; i++; }
    } else pos.push(argv[i]);
  }
  return { pos, flags };
}

const dirOf = (product) => path.join(STATE_ROOT, product);
const ledgerPath = (product) => path.join(dirOf(product), "ledger.json");
function load(product) {
  const p = ledgerPath(product);
  if (!fs.existsSync(p)) die(`No ledger for "${product}". Run: node sd.mjs init ${product}`);
  return JSON.parse(fs.readFileSync(p, "utf8"));
}
function save(product, L) {
  fs.mkdirSync(dirOf(product), { recursive: true });
  const tmp = ledgerPath(product) + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(L, null, 1));
  fs.renameSync(tmp, ledgerPath(product));
}
function repoRoot() {
  try { return execSync("git rev-parse --show-toplevel", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); }
  catch { return process.cwd(); }
}
const knowledgeDir = (product) => path.join(repoRoot(), "tests", product, "knowledge");
function loadSignatures(product) {
  const f = path.join(knowledgeDir(product), "failure-signatures.json");
  if (!fs.existsSync(f)) return [];
  try { return JSON.parse(fs.readFileSync(f, "utf8")).signatures ?? []; } catch { return []; }
}
function classify(sigs, text) {
  for (const s of sigs) { try { if (new RegExp(s.match, "i").test(text)) return s; } catch { /* bad regex: skip */ } }
  return null;
}

// ---------- ingest ----------
function runIdFrom(x) { const m = String(x).match(/runs\/(\d+)/); return m ? m[1] : /^[A-Za-z][\w.-]*$/.test(String(x)) ? String(x) : String(x).replace(/\D/g, ""); }

function fetchLog(product, runId, repo, logFile) {
  const cache = path.join(dirOf(product), "logs", `${runId}.log`);
  if (logFile) { fs.mkdirSync(path.dirname(cache), { recursive: true }); fs.copyFileSync(logFile, cache); return cache; }
  if (fs.existsSync(cache)) return cache;
  fs.mkdirSync(path.dirname(cache), { recursive: true });
  const r = spawnSync("gh", ["run", "view", runId, "--repo", repo, "--log"], { encoding: "utf8", maxBuffer: 1 << 29 });
  if (r.status !== 0) die(`gh run view failed: ${(r.stderr || "").slice(0, 300)}`);
  fs.writeFileSync(cache, r.stdout);
  return cache;
}

function areaOf(spec) {
  const p = spec.replace(/\\/g, "/");
  const m = p.match(/tests\/[^/]+\/tests\/(.+)\/[^/]+$/);
  let a = m ? m[1] : path.posix.dirname(p);
  a = a.replace(/^eFormsRegression\//i, "");
  return a || "root";
}
const keyOf = (title) => (title.match(/\bEF-\d+\b/) || title.match(/\bC\d{5,}\b/) || [null])[0];
const specKey = (spec) => keyOf(path.basename(spec.replace(/\\/g, "/")));

function parseLog(text) {
  const lines = text.split("\n").map(stripLine);
  const passedKeys = new Set(), failedBlocks = [], flaky = [], didNotRun = [];
  let summary = {}, section = null, block = null;
  const flush = () => { if (block) failedBlocks.push(block); block = null; };

  for (const l of lines) {
    let m;
    if ((m = l.match(/Test completed: (.+?) -> passed/))) { const k = keyOf(m[1]); if (k) passedKeys.add(k); continue; }
    if ((m = l.match(/^\s+(\d+)\) \[[^\]]+\] › (.+)$/))) { flush(); block = { head: m[2], body: [] }; section = null; continue; }
    if ((m = l.match(/^\s{1,4}(\d+) (failed|flaky|skipped|did not run|passed)\b/))) {
      flush(); summary[m[2]] = +m[1]; section = m[2]; continue;
    }
    if (block) { if (block.body.length < 120) block.body.push(l); continue; }
    if ((section === "flaky" || section === "did not run") && (m = l.match(/^\s+\[[^\]]+\] › (.+)$/))) {
      (section === "flaky" ? flaky : didNotRun).push(m[1]);
    }
  }
  flush();

  const rec = (head, body) => {
    const parts = head.split(" › ").map((s) => s.trim());
    const loc = parts[0].match(/^(.+?\.spec\.ts):(\d+):\d+$/);
    const spec = (loc ? loc[1] : parts[0]).replace(/\\/g, "/"), line = loc ? +loc[2] : 0;
    const title = parts.slice(1).join(" › ");
    const testTitle = parts.length > 2 ? parts[parts.length - 2] : parts[parts.length - 1];
    const step = parts.length > 3 ? parts[parts.length - 1].slice(0, 90) : "";
    const full = body.join("\n");
    const errLine = (body.find((x) => /^\s*(Error|TimeoutError|[A-Za-z]*Error):/.test(x)) || "").trim();
    const mm = full.match(/Missing required config: '[^']+'/);
    const errMsg = mm ? mm[0] : errLine;
    let locator = ((body.find((x) => /^\s*Locator:/.test(x)) || "").replace(/^\s*Locator:\s*/, "")).slice(0, 220);
    if (!locator) { const w = body.find((x) => /^\s*- waiting for (locator|getBy|frameLocator)/.test(x)); if (w) locator = w.replace(/^\s*- waiting for /, "").slice(0, 220); }
    const api = [...new Set([...full.matchAll(/\[API\] (GET|POST|PUT|DELETE|PATCH) (\S+) - Status: (5\d\d)/g)]
      .map((x) => `${x[1]} ${x[2].replace(/^https?:\/\/[^/]+/, "").replace(/\?.*$/, "")} ${x[3]}`))].slice(0, 5);
    const sig = (errMsg.replace(/\d+ms/g, "Nms").replace(/\d+/g, "N") + " | " + (locator || api[0] || "")).slice(0, 200);
    return { spec, line, title, testTitle, step, errMsg: errMsg.slice(0, 200), locator, api, sig, text: errMsg + " " + locator + " " + api.join(" ") + " " + full.slice(0, 1500) };
  };
  const id = (r) => `${r.spec.replace(/\\/g, "/")}:${r.line}`;
  const flakyRecs = flaky.map((h) => rec(h, []));
  const flakyIds = new Set(flakyRecs.map(id));
  const blocks = failedBlocks.map((b) => rec(b.head, b.body));
  const failed = blocks.filter((r) => !flakyIds.has(id(r)));
  const flakyWithDetail = blocks.filter((r) => flakyIds.has(id(r)));
  const haveDetail = new Set(flakyWithDetail.map(id));
  return { summary, passedKeys, failed,
    flaky: [...flakyWithDetail, ...flakyRecs.filter((r) => !haveDetail.has(id(r)))],
    didNotRun: didNotRun.map((h) => rec(h, [])) };
}

function cmdIngest(product, pos, flags) {
  const L = load(product);
  const repo = flags.repo || L.repo || "ngv-dev/qa-automation-playwright";
  const runId = runIdFrom(pos[0] ?? die("ingest needs a run id or URL"));
  if (L.runs.some((r) => r.id === runId)) { console.log(`Run ${runId} already ingested (delete it from ledger.runs to redo).`); return; }
  const logPath = fetchLog(product, runId, repo, flags["log-file"]);
  const parsed = parseLog(fs.readFileSync(logPath, "utf8"));
  const sigs = loadSignatures(product);
  let meta = {};
  if (!flags["log-file"]) {
    const r = spawnSync("gh", ["run", "view", runId, "--repo", repo, "--json", "createdAt,displayTitle,conclusion,event"], { encoding: "utf8" });
    if (r.status === 0) try { meta = JSON.parse(r.stdout); } catch { /* ignore */ }
  }
  L.runs.push({ id: runId, at: meta.createdAt || now(), title: meta.displayTitle || "", event: meta.event || "", ...parsed.summary, ingestedAt: now() });

  const upsert = (r, status) => {
    let k = keyOf(r.testTitle) || keyOf(r.title) || specKey(r.spec) || path.basename(r.spec.replace(/\\/g, "/"), ".spec.ts");
    if (L.tests[k] && L.tests[k].spec !== r.spec) k = `${k}@${path.basename(r.spec.replace(/\\/g, "/"), ".spec.ts")}`;
    const t = L.tests[k] ?? (L.tests[k] = { id: k, state: "new", history: [] });
    Object.assign(t, { title: r.testTitle.replace(/\s@\S+/g, "").slice(0, 120), spec: r.spec, line: r.line, area: areaOf(r.spec) });
    if (status !== "flaky" || !t.sig) Object.assign(t, { step: r.step, errMsg: r.errMsg, locator: r.locator, api: r.api, sig: r.sig || "(flaky - no detail)" });
    t.history.push({ run: runId, status });
    // a previously closed test that fails again re-opens
    if (DONE.has(t.state) || t.state === "fixed-unverified") t.state = "new";
    const hit = classify(sigs, r.text);
    if (hit && !t.bucket) { t.bucket = hit.bucket; t.kb = hit.id; if (t.state === "new") t.state = "triaged"; }
    return t;
  };
  parsed.failed.forEach((r) => upsert(r, "failed"));
  parsed.flaky.forEach((r) => upsert(r, "flaky"));
  parsed.didNotRun.forEach((r) => upsert(r, "didnotrun"));

  // tests now passing: mark history, and advance fixed-unverified -> verified after 1 green run
  const failedIds = new Set(Object.values(L.tests).filter((t) => t.history.at(-1)?.run === runId).map((t) => t.id));
  let nowGreen = 0;
  for (const t of Object.values(L.tests)) {
    const k = keyOf(t.id) || t.id;
    if (!failedIds.has(t.id) && parsed.passedKeys.has(k)) {
      t.history.push({ run: runId, status: "passed" }); nowGreen++;
      if (t.state === "fixed-unverified") t.state = "verified";
    }
  }
  save(product, L);
  const auto = Object.values(L.tests).filter((t) => t.kb && t.history.at(-1)?.run === runId).length;
  console.log(`Ingested run ${runId}: ${JSON.stringify(parsed.summary)}  | failed=${parsed.failed.length} flaky=${parsed.flaky.length} didNotRun=${parsed.didNotRun.length}`);
  console.log(`Auto-classified from knowledge base: ${auto}. Tests now green that were tracked: ${nowGreen}. Log cached: ${logPath}`);
  console.log(`Next: node sd.mjs clusters ${product}`);
}

// ---------- views ----------
const tests = (L) => Object.values(L.tests);
const isOpen = (t) => OPEN.has(t.state);
const lastStatus = (t) => t.history.at(-1)?.status;

function clusterMap(L, includeAll) {
  const m = new Map();
  for (const t of tests(L)) {
    if (!includeAll && !isOpen(t)) continue;
    if (!t.sig || !["failed", "flaky", "didnotrun"].includes(lastStatus(t) ?? "")) continue;
    (m.get(t.sig) ?? m.set(t.sig, []).get(t.sig)).push(t);
  }
  return [...m.entries()].sort((a, b) => b[1].length - a[1].length);
}

function cmdClusters(product, flags) {
  const L = load(product);
  const cl = clusterMap(L, !!flags.all);
  if (!cl.length) return console.log("No open failures.");
  cl.forEach(([sig, ts], i) => {
    const b = [...new Set(ts.map((t) => t.bucket || "?"))].join("/");
    const areas = [...new Set(ts.map((t) => t.area))].slice(0, 3).join(", ");
    console.log(`#${i + 1} x${ts.length} [${b}] ${sig}\n    areas: ${areas}  e.g. ${ts.slice(0, 4).map((t) => t.id).join(" ")}`);
  });
}

function cmdStatus(product) {
  const L = load(product);
  const by = (f) => tests(L).reduce((a, t) => ((a[f(t)] = (a[f(t)] || 0) + 1), a), {});
  console.log("state :", JSON.stringify(by((t) => t.state)));
  console.log("bucket:", JSON.stringify(by((t) => t.bucket || "unclassified")));
  const areas = by((t) => (isOpen(t) ? t.area : "~closed"));
  delete areas["~closed"];
  console.log("open by area:", JSON.stringify(areas));
}

function cmdNext(product, flags) {
  const L = load(product);
  const n = +flags.n || 5;
  let cl = clusterMap(L, false);
  if (flags.area) cl = cl.map(([s, ts]) => [s, ts.filter((t) => t.area.includes(flags.area))]).filter(([, ts]) => ts.length);
  if (!cl.length) return console.log("Nothing open. Run `ingest` on a fresh run to verify, or `status`.");
  const [sig, ts] = cl[0];
  console.log(`WORK UNIT  cluster x${ts.length}  bucket=${ts[0].bucket || "unclassified"}\nsignature: ${sig}`);
  ts.slice(0, n).forEach((t) => console.log(`- ${t.id}  ${t.spec.replace(/\\/g, "/")}:${t.line}  [${t.state}]  ${t.step || ""}`));
  if (ts.length > n) console.log(`... +${ts.length - n} more in this cluster`);
  console.log(ts[0].kb ? `Known fix: knowledge id ${ts[0].kb}` : "No knowledge match yet: after fixing, add a signature to tests/<product>/knowledge/failure-signatures.json");
}

function cmdResume(product) {
  const L = load(product);
  const last = L.runs.at(-1);
  console.log(`# suite-doctor resume: ${product}   phase=${L.phase}   suite=${L.suite || "(not set)"}`);
  console.log(`runs ingested: ${L.runs.length}${last ? `  latest ${last.id} ${last.at?.slice(0, 10) || ""} failed=${last.failed ?? "?"} passed=${last.passed ?? "?"} flaky=${last.flaky ?? "?"}` : ""}`);
  cmdStatus(product);
  console.log("--- top open clusters");
  clusterMap(L, false).slice(0, 5).forEach(([sig, ts], i) => console.log(`#${i + 1} x${ts.length} [${ts[0].bucket || "?"}] ${sig.slice(0, 110)}`));
  const inprog = tests(L).filter((t) => t.state === "in-progress");
  if (inprog.length) console.log("--- IN PROGRESS (resume these first): " + inprog.map((t) => t.id).join(" "));
  const nu = tests(L).filter((t) => t.state === "needs-user");
  if (nu.length) console.log("--- NEEDS USER DECISION: " + nu.map((t) => `${t.id}(${(t.note || "").slice(0, 50)})`).join(" "));
  if ((L.inflight || []).length) {
    console.log("--- IN FLIGHT (assistants out; if this is a NEW window they are dead, re-dispatch or `landed` them):");
    L.inflight.forEach((d) => console.log(`${d.id} ${d.agent} since ${d.at.slice(5, 16)} [${(d.ids || []).join(",")}] ${d.task.slice(0, 80)}`));
  }
  console.log("--- last notes");
  (L.notes || []).slice(-3).forEach((n) => console.log(`[${n.at.slice(0, 16)}] ${n.text}`));
  console.log("--- sessions");
  cmdSessions(product, { env: "qa" }, true);
  console.log(`--- knowledge: ${path.relative(repoRoot(), knowledgeDir(product))}/README.md (read the index only)`);
}

function cmdSessions(product, flags, brief) {
  const env = flags.env || "qa";
  const dir = path.join(repoRoot(), "tests", product, ".auth");
  if (!fs.existsSync(dir)) return console.log(`none (no ${path.relative(repoRoot(), dir)}). Prime: npx tsx tests/${product}/scripts/login-users.ts --env ${env}`);
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(`-${env}.json`));
  const rows = files.map((f) => ({ f, h: (Date.now() - fs.statSync(path.join(dir, f)).mtimeMs) / 36e5 }));
  const fresh = rows.filter((r) => r.h < 8).length;
  console.log(`${files.length} saved (${env}); ${fresh} fresh (<8h), ${files.length - fresh} stale. Prime/refresh: npx tsx tests/${product}/scripts/login-users.ts --env ${env}`);
  if (!brief) rows.forEach((r) => console.log(`  ${r.h < 8 ? "fresh" : "STALE"} ${r.h.toFixed(1)}h  ${r.f}`));
}

function cmdSet(product, pos, flags) {
  const L = load(product);
  const state = pos.at(-1);
  if (!STATES.has(state)) die(`state must be one of: ${[...STATES].join(", ")}`);
  let targets;
  if (flags.cluster) { const idx = +String(flags.cluster).replace("#", "") - 1; const cl = clusterMap(L, false)[idx]; if (!cl) die("no such cluster"); targets = cl[1]; }
  else targets = [L.tests[pos[0]] ?? die(`unknown test id ${pos[0]}`)];
  for (const t of targets) {
    t.state = state; t.updatedAt = now();
    if (flags.bucket) t.bucket = flags.bucket;
    if (flags.note) t.note = flags.note;
  }
  save(product, L);
  console.log(`${targets.length} test(s) -> ${state}`);
}

// ---------- assistants (dispatch board + batch apply) ----------
function cmdDispatch(product, rest, flags) {
  const [agent, ...t] = rest;
  if (!agent || !t.length) die('usage: dispatch <product> <agent> "<task>" [--ids a,b]');
  const L = load(product);
  L.inflight = L.inflight || [];
  L.dispatchSeq = (L.dispatchSeq || 0) + 1;
  const d = { id: "D" + L.dispatchSeq, agent, task: t.join(" "), ids: flags.ids ? String(flags.ids).split(",") : [], bg: flags.bg || "", at: now() };
  L.inflight.push(d);
  save(product, L);
  console.log(d.id);
}
function cmdLanded(product, rest) {
  const [id, ...o] = rest;
  const L = load(product);
  const i = (L.inflight || []).findIndex((d) => d.id === id);
  if (i < 0) die("no in-flight dispatch " + id);
  const [d] = L.inflight.splice(i, 1);
  L.notes.push({ at: now(), text: `${d.id} ${d.agent} landed: ${o.join(" ") || "(no outcome given)"}` });
  save(product, L);
  console.log(`${id} landed`);
}
function cmdApply(product, file) {
  if (!file || !fs.existsSync(file)) die("usage: apply <product> <file.json>");
  const R = JSON.parse(fs.readFileSync(file, "utf8"));
  const L = load(product);
  const bad = [];
  let n = 0;
  for (const r of R.results || []) {
    const t = L.tests[r.id];
    if (!t) { bad.push(`${r.id}: not in ledger`); continue; }
    if (!STATES.has(r.state)) { bad.push(`${r.id}: bad state ${r.state}`); continue; }
    if (r.state === "verified" && !r.evidence) { bad.push(`${r.id}: 'verified' needs "evidence": <verify3x folder>; otherwise use fixed-unverified`); continue; }
    t.state = r.state;
    if (r.bucket) t.bucket = r.bucket;
    if (r.note) t.note = r.note;
    if (r.evidence) t.evidence = r.evidence;
    n++;
  }
  for (const d of R.landed || []) {
    const i = (L.inflight || []).findIndex((x) => x.id === d);
    if (i >= 0) L.inflight.splice(i, 1); else bad.push(`${d}: not in flight`);
  }
  for (const text of R.notes || []) L.notes.push({ at: now(), text });
  if (R.phase) L.phase = R.phase;
  save(product, L);
  console.log(`applied: ${n} test(s), ${(R.notes || []).length} note(s), ${(R.landed || []).length} landed`);
  bad.forEach((b) => console.log("SKIPPED " + b));
}

// inbox: assistants write <inbox>/<D>.json (never the ledger). drain applies them in name order, then moves them to inbox/done.
function cmdDrain(product) {
  const inbox = path.join(dirOf(product), "inbox");
  const files = fs.existsSync(inbox) ? fs.readdirSync(inbox).filter((f) => f.endsWith(".json")).sort() : [];
  if (!files.length) return console.log("inbox empty");
  fs.mkdirSync(path.join(inbox, "done"), { recursive: true });
  for (const f of files) {
    const file = path.join(inbox, f);
    let R;
    try { R = JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { console.log(`SKIPPED ${f}: invalid JSON (${e.message})`); continue; }
    if (R.dispatch && !(R.landed || []).includes(R.dispatch)) R.landed = [...(R.landed || []), R.dispatch];
    fs.writeFileSync(file, JSON.stringify(R));
    console.log(`== ${f} (${R.agent || "?"})`);
    cmdApply(product, file);
    if ((R.signatures || []).length) {
      const sf = path.join(knowledgeDir(product), "failure-signatures.json");
      const K = JSON.parse(fs.readFileSync(sf, "utf8"));
      for (const g of R.signatures) {
        if (!g.id || !g.match || !g.bucket) { console.log(`SKIPPED signature without id/match/bucket`); continue; }
        if (K.signatures.some((x) => x.id === g.id)) { console.log(`signature ${g.id} already exists (clerk: merge by hand)`); continue; }
        K.signatures.push({ id: g.id, match: g.match, bucket: g.bucket, meaning: g.meaning || "", fix: g.fix || "", verified: g.verified === true, evidence: g.evidence || "" });
        console.log(`signature ${g.id} added (verified=${g.verified === true})`);
      }
      fs.writeFileSync(sf, JSON.stringify(K, null, 2) + "\n");
    }
    if ((R.defects || []).length) {
      fs.appendFileSync(path.join(dirOf(product), "defects.md"), R.defects.map((d) => `- [${now().slice(0, 10)}] ${(d.ids || [d.id]).join(",")}: ${d.summary} | evidence: ${d.evidence || "-"}\n`).join(""));
      console.log(`${R.defects.length} defect(s) -> defects.md`);
    }
    if ((R.asks || []).length) console.log("ASKS (user decisions): " + R.asks.join(" | "));
    fs.renameSync(file, path.join(inbox, "done", f));
  }
}

// ---------- dispatch ----------
const { pos: P, flags: F } = parseArgs(process.argv.slice(2));
const [cmd, product, ...rest] = P;
if (!cmd || cmd === "help") { console.log(fs.readFileSync(new URL(import.meta.url), "utf8").split("*/")[0]); process.exit(0); }
if (!product) die("missing <product> (e.g. eforms)");

switch (cmd) {
  case "init": {
    if (fs.existsSync(ledgerPath(product))) console.log("Ledger already exists: " + ledgerPath(product));
    else {
      save(product, { product, createdAt: now(), phase: "0-baseline", suite: F.suite || "", repo: F.repo || "ngv-dev/qa-automation-playwright", runs: [], tests: {}, notes: [] });
      console.log("Created " + ledgerPath(product));
    }
    break;
  }
  case "ingest": cmdIngest(product, rest, F); break;
  case "resume": cmdResume(product); break;
  case "status": cmdStatus(product); break;
  case "clusters": cmdClusters(product, F); break;
  case "next": cmdNext(product, F); break;
  case "show": console.log(JSON.stringify(load(product).tests[rest[0]] ?? "not found", null, 1)); break;
  case "set": cmdSet(product, rest, F); break;
  case "note": { const L = load(product); L.notes.push({ at: now(), text: rest.join(" ") }); save(product, L); console.log("noted"); break; }
  case "phase": { const L = load(product); L.phase = rest[0]; save(product, L); console.log("phase=" + rest[0]); break; }
  case "match": { const s = classify(loadSignatures(product), rest.join(" ")); console.log(s ? JSON.stringify(s, null, 1) : "no knowledge match"); break; }
  case "sessions": cmdSessions(product, F, false); break;
  case "dispatch": cmdDispatch(product, rest, F); break;
  case "landed": cmdLanded(product, rest); break;
  case "inflight": (load(product).inflight || []).forEach((d) => console.log(`${d.id} ${d.agent} ${d.at.slice(0, 16)} [${(d.ids || []).join(",")}] ${d.task}`)); break;
  case "drain": cmdDrain(product); break;
  case "apply": cmdApply(product, rest[0]); break;
  default: die(`unknown command ${cmd}`);
}
