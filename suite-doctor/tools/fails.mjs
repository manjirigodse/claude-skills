#!/usr/bin/env node
// Compact per-failure summary of a Playwright list-reporter log: node fails.mjs <log>
import fs from "fs";
const t=fs.readFileSync(process.argv[2],"utf8").replace(/\x1b\[[0-9;]*m/g,"").split("\n");
const heads=[];t.forEach((l,i)=>{if(/^\s+\d+\) \[Chrome\] › /.test(l))heads.push(i)});
const sum=t.filter(l=>/^\s+\d+ (passed|failed|flaky|skipped|did not run)\b/.test(l)).map(l=>l.trim()).join(" | ");
console.log("SUMMARY:",sum||"(run not finished)");
heads.forEach((h,k)=>{const end=heads[k+1]??t.length;const b=t.slice(h,end);
 const head=b[0].replace(/^\s+\d+\) \[Chrome\] › tests\/eforms\/tests\//,"").split(" › ");
 const spec=(head[0]||"").replace(/\.spec\.ts:\d+:\d+/,"").slice(-46);const step=(head.slice(2).find(x=>/^Step/i.test(x))||head[head.length-1]||"").slice(0,70);
 const err=(b.find(l=>/^\s+(Error|TimeoutError|[A-Za-z]+Error):/.test(l))||"").trim().slice(0,90);
 const loc=((b.find(l=>/^\s+Locator:/.test(l))||b.find(l=>/waiting for /.test(l))||"").replace(/^\s+(Locator:|- waiting for)\s*/,"")).trim().slice(0,130);
 const exp=(b.find(l=>/^\s+Expected( substring| string)?:/.test(l))||"").trim().slice(0,60);const rec=(b.find(l=>/^\s+Received( string)?:/.test(l))||"").trim().slice(0,60);
 const at=(b.find(l=>/^\s+> \d+ \|/.test(l))||"").trim().slice(0,100);const pom=(b.find(l=>/^\s+at .*pageobjectrepository/.test(l))||"").replace(/.*pageobjectrepository\//,"").replace(/\)?$/,"").trim().slice(0,70);
 console.log(`${k+1}. ${spec} | ${step}\n   ${err} ${exp} ${rec}\n   loc: ${loc}\n   ${pom?"pom: "+pom:""} ${at?"| "+at:""}`);});
