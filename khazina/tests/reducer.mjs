/* ═══ اختبار الدفتر المحاسبي — سيناريو كامل وفق مواصفة المالك ═══
   التوزيع 40/25/20/15، الكاش قبل الاستثمار (سقف 2-3 أشهر)، الذهب والأسهم،
   النصاب والحول والزكاة 2.5%، التطهير الربع سنوي، توافق السجلات القديمة. */
"use strict";
await import("../public/ledger.js");
const Ledger = globalThis.KZLedger;

let pass = 0, fail = 0;
const OK = (n, c, x = "") => { c ? (pass++, console.log("✓ " + n)) : (fail++, console.log("✗ " + n + " — " + x)); };
const close = (a, b, eps = 0.02) => Math.abs(a - b) < eps;
const now = new Date();
const dom = (mAgo, day) => new Date(now.getFullYear(), now.getMonth() - mAgo, Math.min(day, 28)).getTime();
const today = () => new Date(now.getFullYear(), now.getMonth(), Math.max(1, now.getDate() - 1)).getTime();
const FX = { usdDzd: 135, eurDzd: 147 };

/* ─── الالتزامات التاريخية: 3 أشهر مكتملة × 10,000 دج ─── */
const recs = [
  { t: "exp", wallet: "home", amt: 5000, cur: "DZD", ts: dom(3, 10) },
  { t: "exp", wallet: "personal", amt: 5000, cur: "DZD", ts: dom(3, 12) },
  { t: "exp", wallet: "home", amt: 6000, cur: "DZD", ts: dom(2, 10) },
  { t: "exp", wallet: "personal", amt: 4000, cur: "DZD", ts: dom(2, 12) },
  { t: "exp", wallet: "home", amt: 8000, cur: "DZD", ts: dom(1, 10) },
  { t: "exp", wallet: "personal", amt: 2000, cur: "DZD", ts: dom(1, 12) },
];

/* ─── 1) قسمة المبلغ: المجموع يساوي المبلغ حرفياً ─── */
const d1 = Ledger.distribute(100000, Ledger.DEFAULT_PCTS);
OK("التوزيع 40/25/20/15 = 32000/25000/20000/15000", close(d1.dev, 40000) && close(d1.invest, 25000) && close(d1.home, 20000) && close(d1.personal, 15000), JSON.stringify(d1));
OK("مجموع القسمة يساوي المبلغ", close(d1.dev + d1.invest + d1.home + d1.personal, 100000));
const d2 = Ledger.distribute(33333.33, Ledger.DEFAULT_PCTS);
OK("التقريب المالي لا يفقد فلساً", close(d2.dev + d2.invest + d2.home + d2.personal, 33333.33), (d2.dev + d2.invest + d2.home + d2.personal).toString());

/* ─── 2) الشهر الحالي: دخل مشروع 100,000 ثم توزيع ─── */
recs.push({ t: "inc", area: "projects", amt: 100000, cur: "DZD", ts: today() });
recs.push({ t: "dist", total: 100000, w: d1, pcts: Ledger.DEFAULT_PCTS, ts: today() + 1000 });
let st = Ledger.reduce(recs, { fx: FX, nowTs: now.getTime() });
OK("دخل المشاريع = 100,000", close(st.projIncome, 100000));
OK("بعد التوزيع: projCash=0 والتطوير 40,000 — والتاريخ يخفض المنزل/الشخصي (1000/4000)", close(st.projCash, 0) && close(st.wallets.dev, 40000) && close(st.wallets.home, 1000) && close(st.wallets.personal, 4000), JSON.stringify(st.wallets));
OK("الكاش أولاً: بلا سقف معروف كل حصة الادخار للطوارئ (25,000)", close(st.emBooked, 25000) && close(st.pot, 0), "em=" + st.emBooked + " pot=" + st.pot);

/* ─── 3) تكلفة تشغيلية 20,000 — من المشاريع حصراً ─── */
recs.push({ t: "exp", wallet: "projects", cat: "ads", amt: 20000, cur: "DZD", ts: today() + 2000 });
st = Ledger.reduce(recs, { fx: FX, nowTs: now.getTime() });
OK("التكلفة التشغيلية تُنقص صافي المشاريع (−20,000) ولا تمس المحافظ", close(st.projCash, -20000) && close(st.projCosts, 20000) && close(st.wallets.dev, 40000));
OK("المتاح للتوزيع سالب — لا توزيع ممكن", close(st.available, -20000));

/* ─── 4) صرف من المحافظ — كل محفظة من رصيدها حصراً ─── */
recs.push({ t: "exp", wallet: "home", amt: 5000, cur: "DZD", ts: today() + 3000 });
recs.push({ t: "exp", wallet: "personal", amt: 3000, cur: "DZD", ts: today() + 3000 });
recs.push({ t: "exp", wallet: "dev", amt: 10000, cur: "DZD", ts: today() + 3000 });
st = Ledger.reduce(recs, { fx: FX, nowTs: now.getTime() });
OK("المحافظ بعد صرف اليوم: التطوير 30,000 — والمنزل/الشخصي سالبان (التاريخ سبق التمويل)", close(st.wallets.dev, 30000) && close(st.wallets.home, -4000) && close(st.wallets.personal, 1000), JSON.stringify(st.wallets));

/* ─── 5) دخل ثانٍ 60,000 + توزيع 40,000 ─── */
recs.push({ t: "inc", area: "projects", amt: 60000, cur: "DZD", ts: today() + 4000 });
const d3 = Ledger.distribute(40000, Ledger.DEFAULT_PCTS);
recs.push({ t: "dist", total: 40000, w: d3, pcts: Ledger.DEFAULT_PCTS, ts: today() + 5000 });
st = Ledger.reduce(recs, { fx: FX, nowTs: now.getTime() });
OK("الصافي: 160,000 دخل − 20,000 تكاليف − 140,000 موزع = 0", close(st.projIncome, 160000) && close(st.projCosts, 20000) && close(st.distributed, 140000) && close(st.projCash, 0));
OK("المحافظ بعد التوزيع الثاني: 46000/4000/7000", close(st.wallets.dev, 46000) && close(st.wallets.home, 4000) && close(st.wallets.personal, 7000), JSON.stringify(st.wallets));

/* ─── 6) سقف الكاش: متوسط الالتزامات 10,000 × 3 أشهر = 30,000 ─── */
OK("متوسط الالتزامات الشهرية = 10,000", close(st.avgOb, 10000), String(st.avgOb));
OK("السقف = 3 × 10,000 = 30,000", close(st.emTarget, 30000) && st.emMonths === 3);
OK("investIn=35,000 → الطوارئ تتوقف عند 30,000 والوعاء يأخذ 5,000", close(st.emBooked, 30000) && close(st.pot, 5000), "em=" + st.emBooked + " pot=" + st.pot);

/* ─── 7) سقف شهرين بالإعدادات → 20,000 والوعاء 15,000 ─── */
recs.push({ t: "emonths", n: 2, ts: today() + 6000 });
st = Ledger.reduce(recs, { fx: FX, nowTs: now.getTime() });
OK("سقف شهرين = 20,000 → الوعاء 15,000", close(st.emTarget, 20000) && close(st.emBooked, 20000) && close(st.pot, 15000), "em=" + st.emBooked + " pot=" + st.pot);

/* ─── 8) الذهب الفعلي: شراء 10 غرام عيار 21 بـ4,000 دج ─── */
recs.push({ t: "gprice", price: 300, ts: today() + 7000 }); /* سعر غرام 24 = 300 دج */
recs.push({ t: "gold", op: "buy", grams: 10, karat: 21, cost: 4000, ts: today() + 7000 });
st = Ledger.reduce(recs, { fx: FX, nowTs: now.getTime() });
OK("الذهب: 10 غرام ≈ 8.75 غرام مكافئ 24 — القيمة 2,625", close(st.goldG24, 10 * 21 / 24) && close(st.goldValue, 8.75 * 300), "v=" + st.goldValue);
OK("الوعاء يدفع كلفة الذهب: 15,000 − 4,000 = 11,000", close(st.pot, 11000), String(st.pot));

/* ─── 9) الأسهم الحلال: شراء SPUS ثم توزيعات ثم تحديث سعر ─── */
recs.push({ t: "stock", op: "buy", sym: "SPUS", qty: 2, price: 20, cur: "USD", ts: today() + 8000 });
recs.push({ t: "stock", op: "div", sym: "SPUS", amt: 5, cur: "USD", ts: today() + 8000 });
recs.push({ t: "stock", op: "price", sym: "SPUS", price: 22, cur: "USD", ts: today() + 9000 });
st = Ledger.reduce(recs, { fx: FX, nowTs: now.getTime() });
const spus = st.stockList.find((s) => s.sym === "SPUS");
OK("السهم: قيمته 2×22×135 = 5,940 دج (44$)", close(spus.valueDzd, 5940) && close(spus.valueUsd, 44), JSON.stringify(spus));
OK("كلفة السهم 5,400 دج من الوعاء والتوزيعات +675", close(st.pot, 11000 - 5400 + 675), String(st.pot));
OK("متوسط الشراء = 20$", close(spus.avg, 20));

/* ─── 10) التطهير الربع سنوي على أرباح الأسهم ─── */
recs.push({ t: "purity", pct: 10, ts: today() + 9500 });
st = Ledger.reduce(recs, { fx: FX, nowTs: now.getTime() });
OK("ربح الأسهم 540 → التطهير 10% = 54", close(st.stocksProfit, 540) && close(st.purifyDue, 54), "p=" + st.purifyDue);
recs.push({ t: "purify", amt: 54, pct: 10, ts: today() + 9600 });
st = Ledger.reduce(recs, { fx: FX, nowTs: now.getTime() });
OK("التطهير المطبق يخرج من الوعاء", close(st.purifyTotal, 54) && close(st.pot, 11000 - 5400 + 675 - 54), String(st.pot));

/* ─── 11) الزكاة: النصاب والحول و2.5% ─── */
st = Ledger.reduce(recs, { fx: FX, nowTs: now.getTime() });
OK("النصاب = 85 × 300 = 25,500", close(st.nisab, 25500));
OK("الزكوي = كاش 20,000 + وعاء 6,221 + ذهب 2,625 + أسهم 5,940 = 34,786", close(st.zakatable, 20000 + 6221 + 2625 + 5940), String(st.zakatable));
OK("بلا حول → لا زكاة رغم تجاوز النصاب", st.zakatDue === 0);
recs.push({ t: "hawl", ts: now.getTime() - 400 * 86400000 });
st = Ledger.reduce(recs, { fx: FX, nowTs: now.getTime() });
OK("الحول مكتمل (400 يوم ≥ 354)", st.hawlDone === true && st.hawlDays >= 354);
OK("الزكاة الواجبة = 2.5% من الزكوي", close(st.zakatDue, st.zakatable * 0.025), String(st.zakatDue));
const DUE = st.zakatDue;
recs.push({ t: "zakat", amt: DUE, ts: today() + 9700 });
st = Ledger.reduce(recs, { fx: FX, nowTs: now.getTime() });
OK("الزكاة مدفوعة من الكاش: الطوارئ الصافية 20,000 − الزكاة", close(st.emNet, 20000 - DUE), String(st.emNet));

/* ─── 12) توافق السجلات القديمة (50/30/20) ─── */
const oldRecs = [{ t: "inc", bucket: "split", amt: 2500, cur: "DZD", ts: today() }, { t: "exp", bucket: "marketing", amt: 250, cur: "DZD", ts: today() + 1000 }, { t: "exp", bucket: "personal", amt: 100, cur: "DZD", ts: today() + 1000 }];
const oldSt = Ledger.reduce(oldRecs, { fx: null, nowTs: now.getTime() });
OK("القديم: دخل 2500 يدخل المشاريع ويقسم فوراً 1250/750/500", close(oldSt.projIncome, 2500) && close(oldSt.investIn, 750) && oldSt.distCount === 1);
OK("القديم: مصروف marketing يمس المحفظة الجديدة dev", close(oldSt.wallets.dev, 1250 - 250) && close(oldSt.wallets.personal, 500 - 100));

/* ─── 13) نسب معدّلة بمجموع 100% ─── */
recs.push({ t: "pcts", dev: 50, invest: 20, home: 20, personal: 10, ts: today() + 10000 });
const d4 = Ledger.distribute(1000, { dev: 50, invest: 20, home: 20, personal: 10 });
OK("قسمة بالنسب المعدلة 500/200/200/100", close(d4.dev, 500) && close(d4.invest, 200) && close(d4.home, 200) && close(d4.personal, 100));
OK("نسب غير صالحة (مجموع ≠ 100) تُرفض", !Ledger.validPcts({ dev: 50, invest: 25, home: 20, personal: 10 }));

/* ─── 14) ما تملك كلياً ─── */
OK("صافي الممتلكات يجمع المحافظ والكاش والوعاء والأصول", close(st.netWorth, st.wallets.dev + st.wallets.home + st.wallets.personal + Math.max(0, st.emNet) + Math.max(0, st.pot) + st.goldValue + st.stocksValue));

/* ─── 15) بيع ذهب يرجع للوعاء ─── */
recs.push({ t: "gold", op: "sell", grams: 4, proceeds: 1000, cur: "DZD", ts: today() + 11000 });
st = Ledger.reduce(recs, { fx: FX, nowTs: now.getTime() });
OK("بيع 4 غرام → بقي 6 غرام والعائد للوعاء", close(st.goldGrams, 6) && close(st.goldCost, 4000 * 0.6), "g=" + st.goldGrams);

console.log(fail ? "✗ ناقص" : `═══ الدفتر المحاسبي: ${pass}/${pass + fail} ═══`);
process.exit(fail ? 1 : 0);
