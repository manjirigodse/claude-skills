// Read-only page peek with a real login (password from .op-secrets-cache.json, never printed, never `op`).
// usage (from repo root): npx tsx ~/.claude/suite-doctor/eforms/tools/peek.ts --user EFCMTNov26HRAdmin1 --path employees [--rows 'css'] [--grep re] [--frame 'css'] [--max N] [--shot f.png] [--wait ms]
import * as fs from "fs";
import * as path from "path";
const REPO = process.cwd();
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { chromium } = require(path.join(REPO, "node_modules/@playwright/test"));
import { SecureSignInLoginPage } from "/Users/manjirigodse/Documents/Manjiri Workspace/qa-automation-playwright/tests/eforms/pageobjectrepository/authentication/SecureSignInLoginPage";
const a: Record<string, string> = {};
for (let i = 2; i < process.argv.length; i += 2) a[process.argv[i].replace(/^--/, "")] = process.argv[i + 1];
const key = a.user || "EFCMTNov26HRAdmin1";
const cfg = JSON.parse(fs.readFileSync(path.join(REPO, "tests/eforms/envconfiguration/qaconfig.json"), "utf8"));
const u = cfg.LoginUsers[key];
if (!u) { console.error("unknown user key", key); process.exit(1); }
const cache = JSON.parse(fs.readFileSync(path.join(REPO, ".op-secrets-cache.json"), "utf8"));
const ref = String(u.Password);
const password = cache[ref];
if (!password) { console.error("password ref not in cache"); process.exit(1); }
const sess = `/tmp/ef-peek-${key}.json`;
const wait = +(a.wait || 25000), max = +(a.max || 6000);
(async () => {
  const b = await chromium.launch({ headless: true });
  const usable = fs.existsSync(sess) && Date.now() - fs.statSync(sess).mtimeMs < 20 * 60 * 1000;
  const ctx = await b.newContext({ viewport: { width: 1600, height: 1000 }, ...(usable ? { storageState: sess } : {}) });
  const p = await ctx.newPage();
  const bad: string[] = [];
  p.on("response", (r: any) => { if (r.status() >= 500 && /neogov/.test(r.url())) bad.push(r.status() + " " + r.url().replace(/\?.*/, "").slice(0, 110)); });
  const spinner = p.locator('[aria-label="Loading spinner"], img[alt="Loading spinner"], [aria-label="Loading..."], img[alt="Loading..."]').first();
  if (!usable) {
    await p.goto(cfg.loginUrlSecureSignIn, { timeout: 60000 });
    await new SecureSignInLoginPage(p).login(u.Username, password);
    await p.waitForURL(/eforms\.qa\.neogov\.net/, { timeout: 60000 });
    await ctx.storageState({ path: sess }); fs.chmodSync(sess, 0o600);
  }
  await p.goto(/^https?:/.test(a.path || "") ? a.path : "https://eforms.qa.neogov.net/" + (a.path || "dashboard-new"), { waitUntil: "domcontentloaded", timeout: 60000 });
  await p.waitForTimeout(2000);
  try { await spinner.waitFor({ state: "hidden", timeout: wait }); } catch { /* report below */ }
  await p.waitForTimeout(1500);
  console.log("URL:", p.url(), "| user:", key);
  if (a.fill) { const [sel, val] = a.fill.split("|||"); await p.locator(sel).first().fill(val); await p.keyboard.press("Enter"); await p.waitForTimeout(2500); try { await spinner.waitFor({ state: "hidden", timeout: 15000 }); } catch {} await p.waitForTimeout(1500); }
  if (a.click) { await p.locator(a.click).first().click(); await p.waitForTimeout(2500); try { await spinner.waitFor({ state: "hidden", timeout: 15000 }); } catch {} await p.waitForTimeout(1500); console.log("after click URL:", p.url()); }
  if (a.click2) { await p.locator(a.click2).first().click(); await p.waitForTimeout(2000); }
  if (a.steps) { for (const st of a.steps.split(";;")) { await p.locator(st).first().click({ force: true }); await p.waitForTimeout(1500); } }
  if (a.upload) { await p.locator("input[type=file]").first().setInputFiles(a.upload); await p.waitForTimeout(3500); }
  if (a.eval) { console.log("EVAL:", JSON.stringify(await p.evaluate(a.eval)).slice(0, 3000)); }
  if (a.pre) await p.waitForTimeout(+a.pre);
  const fr = a.frame ? p.frameLocator(a.frame) : p;
  if (a.rows) {
    const rows = await fr.locator(a.rows).evaluateAll((els: any[]) => els.slice(0, 80).map((e) => e.innerText.replace(/\s+/g, " ").trim().slice(0, 170)));
    console.log(`ROWS(${rows.length}):\n` + rows.join("\n"));
  } else {
    const root = a.frame ? fr.locator("body") : (a.body ? p.locator("body") : p.locator("main").or(p.locator("body")).first());
    let snap = ""; try { snap = await root.ariaSnapshot({ timeout: 20000 }); } catch (e) { snap = "(snapshot failed " + String(e).slice(0, 100) + ")"; }
    if (a.grep) snap = snap.split("\n").filter((l) => new RegExp(a.grep, "i").test(l)).join("\n");
    console.log(snap.slice(0, max));
  }
  if (bad.length) console.log("5xx:", [...new Set(bad)].join(" | "));
  if (a.shot) await p.screenshot({ path: a.shot });
  await b.close();
})().catch((e) => { console.error("PEEK ERROR", String(e).slice(0, 300)); process.exit(1); });
