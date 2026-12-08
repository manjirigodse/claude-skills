// usage: npx tsx api-probe.ts <processId>  -> retries configureInitiation and prints the full error
import * as fs from "fs"; import * as path from "path";
const REPO = process.cwd();
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { chromium } = require(path.join(REPO, "node_modules/@playwright/test"));
import { SecureSignInLoginPage } from "/Users/manjirigodse/Documents/Manjiri Workspace/qa-automation-playwright/tests/eforms/pageobjectrepository/authentication/SecureSignInLoginPage";
import { EFormsDataClient } from "/Users/manjirigodse/Documents/Manjiri Workspace/qa-automation-playwright/tests/eforms/dataclients";
const cfg = JSON.parse(fs.readFileSync(path.join(REPO, "tests/eforms/envconfiguration/qaconfig.json"), "utf8"));
const u = cfg.LoginUsers.EFCMTNov26HRAdmin1; const cache = JSON.parse(fs.readFileSync(path.join(REPO, ".op-secrets-cache.json"), "utf8"));
(async () => {
  const b = await chromium.launch({ headless: true }); const ctx = await b.newContext(); const p = await ctx.newPage();
  await p.goto(cfg.loginUrlSecureSignIn); await new SecureSignInLoginPage(p).login(u.Username, cache[u.Password]); await p.waitForURL(/eforms\.qa/, { timeout: 60000 });
  const c = new EFormsDataClient(p);
  const variants: Record<string, object> = {
    default: {},
    initiatedFor1: { initiatedFor: 1 },
    initiatedFor2: { initiatedFor: 2 },
    assignee1: { assigneeType: 1 },
    initiatedBy_empty_arr_null: { initiatedBy: [1, 4] },
    offsets_null: { schedulingOffset: null, schedulingEndOffset: null },
  };
  for (const [name, v] of Object.entries(variants)) {
    try { await c.process.configureInitiation(v as any, process.argv[2]); console.log("OK  ", name); }
    catch (e) { console.log("ERR ", name, String(e).slice(0, 110).replace(/\n/g, " ")); }
  }
  await b.close();
})();
