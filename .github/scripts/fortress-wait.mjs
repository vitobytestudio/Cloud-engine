#!/usr/bin/env node
/* الحصن — انتظار اكتمال دورتي النشر لنفس الالتزام قبل أي ضربة على الإنتاج.
   إن لم توجد دورات نشر لهذا الالتزام (دفع بلا نشر) نكمل مباشرة. */
import { execFileSync } from "node:child_process";

const SHA = process.env.GITHUB_SHA || "";
const REPO = process.env.GITHUB_REPOSITORY || "vitobytestudio/Cloud-engine";
const WANT = [
  "NEXUS — نشر على workers.dev",
  "NAKSAB — نشر على workers.dev",
  "VITOSITES — نشر منصة بيع المواقع على workers.dev",
];
const DEADLINE = Date.now() + 35 * 60_000;

const gh = (args) =>
  execFileSync("gh", args, { encoding: "utf8", timeout: 60_000, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, GH_TOKEN: process.env.GH_TOKEN || process.env.GITHUB_TOKEN } });

let pending = new Map(); // name -> runId
for (const w of WANT) {
  try {
    /* --commit غير مدعومة في gh run list — نجلب الأخيرة ونفلتر بالـSHA يدوياً */
    const runs = JSON.parse(gh(["run", "list", "--repo", REPO, "--workflow", w, "--limit", "15", "--json", "databaseId,headSha,status,conclusion"]))
      .filter((r) => r.headSha === SHA);
    if (runs.length) pending.set(w, runs[0]);
  } catch (e) {
    console.log("::warning::تعذر جلب دورات " + w + ": " + String(e).slice(0, 120));
  }
}

if (!pending.size) {
  console.log("::notice::لا دورة نشر لهذا الالتزام — الحصن يعمل مباشرة (المنصتان كما هما)");
  process.exit(0);
}

console.log("::notice::في انتظار دورات النشر: " + [...pending.keys()].join(" + "));
while (pending.size && Date.now() < DEADLINE) {
  for (const [w, r] of [...pending]) {
    try {
      const run = JSON.parse(gh(["run", "view", String(r.databaseId), "--repo", REPO, "--json", "status,conclusion"])); /* run view يعيد كائناً لا مصفوفة */
      if (run.status === "completed") {
        if (run.conclusion !== "success") {
          console.log("::error::دورة النشر " + w + " انتهت بـ" + run.conclusion + " — الحصن لا يضرب منصة غير منشورة");
          process.exit(1);
        }
        console.log("::notice::" + w + " اكتملت بنجاح ✓");
        pending.delete(w);
      }
    } catch (e) {
      console.log("::warning::استطلاع الدورة " + w + " فشل مؤقتاً: " + String(e).slice(0, 100));
    }
  }
  if (pending.size) await new Promise((r) => setTimeout(r, 30_000));
}
if (pending.size) {
  console.log("::error::انتهت مهلة انتظار دورات النشر — الحصن ألغى ضربه");
  process.exit(1);
}
console.log("::notice::كل دورات النشر خضراء — الحصن يبدأ الضرب");
