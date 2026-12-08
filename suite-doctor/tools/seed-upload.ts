// One-off: upload ONE document through /documents > Upload Documents. usage: npx tsx seed-upload.ts <file> <docName> <employeeSearch> <folder>
import * as fs from "fs";
import * as path from "path";
const REPO = process.cwd();
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { chromium } = require(path.join(REPO, "node_modules/@playwright/test"));
import { SecureSignInLoginPage } from "/Users/manjirigodse/Documents/Manjiri Workspace/qa-automation-playwright/tests/eforms/pageobjectrepository/authentication/SecureSignInLoginPage";
const [file, docName, emp, folder] = process.argv.slice(2);
const cfg = JSON.parse(fs.readFileSync(path.join(REPO, "tests/eforms/envconfiguration/qaconfig.json"), "utf8"));
const u = cfg.LoginUsers.EFCMTNov26HRAdmin1;
const cache = JSON.parse(fs.readFileSync(path.join(REPO, ".op-secrets-cache.json"), "utf8"));
const sess = "/tmp/ef-peek-EFCMTNov26HRAdmin1.json";
(async () => {
  const b = await chromium.launch({ headless: true });
  const usable = fs.existsSync(sess) && Date.now() - fs.statSync(sess).mtimeMs < 20 * 60 * 1000;
  const ctx = await b.newContext({ viewport: { width: 1600, height: 1000 }, ...(usable ? { storageState: sess } : {}) });
  const p = await ctx.newPage();
  if (!usable) { await p.goto(cfg.loginUrlSecureSignIn); await new SecureSignInLoginPage(p).login(u.Username, cache[u.Password]); await p.waitForURL(/eforms\.qa/, { timeout: 60000 }); await ctx.storageState({ path: sess }); }
  await p.goto("https://eforms.qa.neogov.net/documents", { waitUntil: "domcontentloaded" });
  await p.locator('[aut-id="upload-documents-button"]').first().click();
  // discard any queued leftovers from earlier exploration
  const cancel = p.locator('[aut-id="bulk-upload-v2-cancel-btn"]').first();
  if (await cancel.isVisible().catch(() => false)) { await cancel.click(); await p.waitForTimeout(1500); const ok = p.getByRole("button", { name: /^(Yes|Confirm|Discard|OK)/i }).first(); if (await ok.isVisible().catch(() => false)) await ok.click(); await p.waitForTimeout(1500); }
  await p.locator("input[type=file]").first().setInputFiles(file);
  await p.locator('input[aut-id^="bulk-upload-v2-name-input-"]').first().waitFor({ state: "visible", timeout: 30000 });
  await p.locator('input[aut-id^="bulk-upload-v2-name-input-"]').first().fill(docName);
  const rel = p.getByRole("textbox", { name: /Related To/i }).or(p.getByRole("combobox", { name: /Related To/i })).first();
  await rel.click(); await rel.fill(emp); await p.waitForTimeout(2500);
  await p.screenshot({ path: "/tmp/upl3.png" }); console.log("LISTITEMS:", JSON.stringify(await p.locator("li, [role=listbox] *, .cdk-overlay-container *").evaluateAll((els: any[]) => els.filter((e) => e.children.length === 0 && e.innerText && e.innerText.trim().length > 1).map((e) => e.tagName + ":" + e.innerText.trim().slice(0, 40)).slice(0, 12))));
  await p.locator('span').filter({ hasText: new RegExp(emp + ' \\(') }).first().click(); await p.waitForTimeout(800);
  await p.getByText("Select folder...").first().click(); await p.waitForTimeout(1200);
  const panelRoot = p.getByText("Select Folder", { exact: true }).last();
  await panelRoot.waitFor({ state: "visible", timeout: 15000 });
  await p.getByText("Employee Files", { exact: true }).last().click(); await p.waitForTimeout(1200);
  await p.screenshot({ path: "/tmp/upl3.png" });
  await p.getByText(folder, { exact: true }).last().click(); await p.waitForTimeout(800);
  await p.getByRole("button", { name: "Done" }).last().click(); await p.waitForTimeout(1200);
  await p.locator('button[aut-id^="bulk-upload-v2-save-row-"]').first().click(); await p.waitForTimeout(1500);
  await p.screenshot({ path: "/tmp/upl3.png" });
  const fin = p.locator('[aut-id="bulk-upload-v2-finish-upload-btn"]').first();
  console.log("finish enabled:", await fin.isEnabled());
  if (process.env.COMMIT === "1") { await fin.click(); await p.waitForTimeout(6000); await p.screenshot({ path: "/tmp/upl4.png" }); console.log("FINISHED; url:", p.url()); }
  await b.close();
})().catch((e) => { console.error("ERR", String(e).slice(0, 400)); process.exit(1); });
