/* ═══ دفتر الخزينة المحاسبي — وحدة نقية: سجلات مشفرة → حالة مالية كاملة ═══
   لا DOM ولا شبكة — تُختبر في node وتعمل في المتصفح. كل المبالغ بالدينار (دج) بعد التحويل.
   المنطق الشرعي: التوزيع 40/25/20/15 (قابل للتعديل بمجموع 100%)، الكاش قبل الاستثمار،
   النصاب 85 غرام عيار 24، الزكاة 2.5% بعد الحول، التطهير الربع سنوي. */
"use strict";
(function (root) {
  const DEFAULT_PCTS = { dev: 40, invest: 25, home: 20, personal: 15 };
  const NISAB_GRAMS = 85;
  const ZAKAT_PCT = 2.5;
  const HAWL_DAYS = 354; /* حول هجري تقريباً */

  /* توافق السجلات القديمة: bucket → المحفظة الجديدة */
  const EXP_WALLET_MAP = { marketing: "dev", invest: "pot", personal: "personal", dev: "dev", home: "home", pot: "pot", projects: "projects" };
  const W = (r) => r.wallet || r.bucket || "";
  const expWallet = (r) => EXP_WALLET_MAP[W(r)] || null;
  const isProjIncome = (r) => r.t === "inc" && (r.area === "projects" || W(r) === "split" || (!r.area && !W(r)));
  const isOldSplit = (r) => r.t === "inc" && W(r) === "split";

  const monthKey = (ts) => { const d = new Date(ts); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"); };
  const addMonths = (m, d) => { const [y, mm] = m.split("-").map(Number); const dt = new Date(y, mm - 1 + d, 1); return dt.getFullYear() + "-" + String(dt.getMonth() + 1).padStart(2, "0"); };

  function toDZD(r, fx) {
    if (!fx) return r.amt;
    if (r.cur === "USD") return r.amt * fx.usdDzd;
    if (r.cur === "EUR") return r.amt * fx.eurDzd;
    return r.amt;
  }

  /* متوسط الالتزامات الشهرية (المنزل + الشخصي) لآخر 3 أشهر مكتملة — سقف صندوق الكاش */
  function avgObligations(recs, nowTs, fx) {
    const cur = monthKey(nowTs);
    let sum = 0, cnt = 0;
    for (let i = 1; i <= 3; i++) {
      const m = addMonths(cur, -i);
      let out = 0;
      for (const r of recs) {
        if (r.t !== "exp") continue;
        const w = expWallet(r);
        if (w !== "home" && w !== "personal") continue;
        if (monthKey(r.ts) !== m) continue;
        out += toDZD(r, fx);
      }
      if (out > 0) { sum += out; cnt++; }
    }
    return cnt ? sum / cnt : 0;
  }

  const validPcts = (p) => p && ["dev", "invest", "home", "personal"].every((k) => typeof p[k] === "number" && p[k] >= 0) && Math.abs(p.dev + p.invest + p.home + p.personal - 100) < 0.01;

  /* قسمة مبلغ على المحافظ الأربع بالتقريب المالي — المجموع يساوي المبلغ حرفياً */
  function distribute(total, pcts) {
    const w = {};
    let acc = 0;
    for (const k of ["dev", "invest", "home", "personal"]) {
      w[k] = Math.round((total * pcts[k]) / 100 * 100) / 100;
      acc += w[k];
    }
    w.dev = Math.round((w.dev + total - acc) * 100) / 100;
    return w;
  }

  /* ═══ المُخفِّض: يسير على السجلات ترتيباً زمنياً ويستخرج كل الحالة ═══ */
  function reduce(recsIn, cfg) {
    cfg = cfg || {};
    const fx = cfg.fx || null;
    const nowTs = cfg.nowTs || Date.now();
    const recs = (recsIn || []).slice().sort((a, b) => a.ts - b.ts);

    /* الإعدادات الحالية = آخر سجل إعداد في الدفتر */
    let pcts = { ...DEFAULT_PCTS }, emMonths = 3, goldPrice24 = 0, purityPct = 0, hawlStart = 0;
    for (const r of recs) {
      if (r.t === "pcts" && validPcts(r)) pcts = { dev: r.dev, invest: r.invest, home: r.home, personal: r.personal };
      else if (r.t === "emonths" && (r.n === 2 || r.n === 3)) emMonths = r.n;
      else if (r.t === "gprice" && r.price > 0) goldPrice24 = r.price;
      else if (r.t === "purity" && r.pct >= 0 && r.pct <= 100) purityPct = r.pct;
      else if (r.t === "hawl") hawlStart = r.ts;
    }

    const st = {
      pcts, emMonths, goldPrice24, purityPct, hawlStart,
      projIncome: 0, projCosts: 0, projCash: 0, distributed: 0, distCount: 0,
      wallets: { dev: 0, home: 0, personal: 0 },
      investIn: 0, potSpent: 0, divTotal: 0, sellDzd: 0,
      goldCost: 0, gold: [], stockCostDzd: 0, stocks: {},
      purifyTotal: 0, zakatPaid: 0, dists: [], days: {},
    };
    const day = (ts, k, v) => { const dk = monthKey(ts) + "-" + String(new Date(ts).getDate()).padStart(2, "0"); (st.days[dk] ??= { inc: 0, exp: 0 }); st.days[dk][k] += v; };

    for (const r of recs) {
      if (r.t === "inc" && isProjIncome(r)) {
        const a = toDZD(r, fx);
        st.projIncome += a; st.projCash += a;
        day(r.ts, "inc", a);
        if (isOldSplit(r)) { /* توافق النظام القديم: قسمة 50/30/20 فورية */
          const w = { dev: Math.round(a * 0.5 * 100) / 100, invest: Math.round(a * 0.3 * 100) / 100, home: 0, personal: Math.round(a * 0.2 * 100) / 100 };
          st.projCash -= a; st.distributed += a; st.distCount++;
          st.wallets.dev += w.dev; st.wallets.personal += w.personal; st.investIn += w.invest;
          st.dists.push({ ts: r.ts, total: a, w, pcts: { dev: 50, invest: 30, home: 0, personal: 20 }, legacy: true });
        }
      } else if (r.t === "exp") {
        const w = expWallet(r);
        if (!w) continue;
        const a = toDZD(r, fx);
        if (w === "projects") { st.projCosts += a; st.projCash -= a; }
        else if (w === "dev") st.wallets.dev -= a;
        else if (w === "home") st.wallets.home -= a;
        else if (w === "personal") st.wallets.personal -= a;
        else if (w === "pot") st.potSpent += a;
        day(r.ts, "exp", a);
      } else if (r.t === "dist") {
        const d = { dev: r.w?.dev || 0, invest: r.w?.invest || 0, home: r.w?.home || 0, personal: r.w?.personal || 0 };
        st.projCash -= r.total; st.distributed += r.total; st.distCount++;
        st.wallets.dev += d.dev; st.wallets.home += d.home; st.wallets.personal += d.personal;
        st.investIn += d.invest;
        st.dists.push({ ts: r.ts, total: r.total, w: d, pcts: r.pcts || null });
      } else if (r.t === "gold") {
        if (r.op === "buy") { st.goldCost += r.cost; st.gold.push({ grams: r.grams, karat: r.karat || 24, cost: r.cost, ts: r.ts }); }
        else if (r.op === "sell") {
          let g = r.grams;
          st.sellDzd += toDZD({ amt: r.proceeds || 0, cur: r.cur || "DZD" }, fx);
          while (g > 1e-9 && st.gold.length) {
            const h = st.gold[0];
            const take = Math.min(h.grams, g);
            const costPart = h.cost * (take / h.grams);
            h.grams -= take; h.cost -= costPart; st.goldCost -= costPart; g -= take;
            if (h.grams <= 1e-9) st.gold.shift();
          }
        }
      } else if (r.t === "stock") {
        const s = st.stocks[r.sym] || (st.stocks[r.sym] = { sym: r.sym, qty: 0, costDzd: 0, cost: 0, cur: r.cur || "USD", div: 0, divDzd: 0, price: 0, priceCur: "USD", avg: 0 });
        if (r.op === "buy") {
          const cost = r.qty * r.price;
          s.qty = Math.round((s.qty + r.qty) * 1e6) / 1e6;
          s.cost += cost; s.costDzd += toDZD({ amt: cost, cur: r.cur }, fx);
          s.cur = r.cur;
          if (s.qty > 0) s.avg = s.cost / s.qty;
          s.price = r.price; s.priceCur = r.cur;
          st.stockCostDzd += toDZD({ amt: cost, cur: r.cur }, fx);
        } else if (r.op === "sell") {
          const proceeds = r.qty * r.price;
          st.sellDzd += toDZD({ amt: proceeds, cur: r.cur }, fx);
          const frac = s.qty > 0 ? Math.min(1, r.qty / s.qty) : 0;
          s.costDzd -= s.costDzd * frac; s.cost -= s.cost * frac;
          s.qty = Math.max(0, Math.round((s.qty - r.qty) * 1e6) / 1e6);
          if (s.qty > 0) s.avg = s.cost / s.qty;
        } else if (r.op === "div") {
          s.div += r.amt; s.divDzd += toDZD({ amt: r.amt, cur: r.cur }, fx);
          st.divTotal += toDZD({ amt: r.amt, cur: r.cur }, fx);
        } else if (r.op === "price") { s.price = r.price; s.priceCur = r.cur; }
      } else if (r.t === "purify") st.purifyTotal += r.amt;
      else if (r.t === "zakat") st.zakatPaid += r.amt;
    }

    /* ═══ المشتقات ═══ */
    const avgOb = avgObligations(recs, nowTs, fx);
    st.avgOb = avgOb;
    st.emTarget = emMonths * avgOb;              /* السقف = 2 أو 3 أشهر من الالتزامات */
    st.emBooked = st.emTarget > 0 ? Math.min(st.investIn, st.emTarget) : st.investIn; /* الكاش أولاً — يتوقف الضخ عند السقف */
    st.emNet = st.emBooked - st.zakatPaid;       /* ما بعد زكاة مدفوعة من الكاش */
    st.pot = (st.investIn - st.emBooked) + st.divTotal + st.sellDzd - st.potSpent - st.goldCost - st.stockCostDzd - st.purifyTotal;

    st.goldGrams = st.gold.reduce((a, h) => a + h.grams, 0);
    st.goldG24 = st.gold.reduce((a, h) => a + h.grams * (h.karat / 24), 0);
    st.goldValue = st.goldG24 * st.goldPrice24;
    st.goldList = st.gold.map((h) => ({ ...h, value: h.grams * (h.karat / 24) * st.goldPrice24 }));

    let stocksValue = 0, stocksCost = 0, stocksUsd = 0;
    st.stockList = Object.values(st.stocks).map((s) => {
      const vNative = s.qty * (s.price || 0);
      const vDzd = toDZD({ amt: vNative, cur: s.priceCur }, fx);
      const usd = s.priceCur === "USD" ? vNative : fx ? vNative / fx.usdDzd : 0;
      stocksValue += vDzd; stocksCost += s.costDzd; stocksUsd += usd;
      return { ...s, valueDzd: vDzd, valueUsd: usd, profit: vDzd - s.costDzd };
    });
    st.stocksValue = stocksValue; st.stocksCost = stocksCost; st.stocksUsd = stocksUsd;
    st.stocksProfit = stocksValue - stocksCost;

    /* الزكاة: السيولة الكاش + الذهب + الأسهم — مقابل نصاب 85 غرام عيار 24 */
    st.nisab = NISAB_GRAMS * st.goldPrice24;
    const liquid = Math.max(0, st.emNet) + Math.max(0, st.pot);
    st.zakatable = liquid + Math.max(0, st.goldValue) + Math.max(0, stocksValue);
    st.hawlDays = st.hawlStart ? Math.floor((nowTs - st.hawlStart) / 86400000) : 0;
    st.hawlDone = st.hawlDays >= HAWL_DAYS;
    st.zakatDue = st.nisab > 0 && st.zakatable >= st.nisab && st.hawlDone ? Math.round(st.zakatable * ZAKAT_PCT) / 100 : 0;
    st.zakatPct = ZAKAT_PCT;

    /* التطهير الربع سنوي على أرباح الأسهم والصناديق */
    st.purifyDue = st.purityPct > 0 && st.stocksProfit > 0 ? Math.round(st.stocksProfit * st.purityPct) / 100 : 0;

    /* ما تملك كلياً + المتاح للتوزيع + قاعدة الصرف من المحفظة حصراً */
    st.available = st.projCash;
    st.netWorth = st.projCash + st.wallets.dev + st.wallets.home + st.wallets.personal + Math.max(0, st.emNet) + Math.max(0, st.pot) + Math.max(0, st.goldValue) + stocksValue;
    return st;
  }

  const api = { reduce, distribute, validPcts, DEFAULT_PCTS, NISAB_GRAMS, ZAKAT_PCT, HAWL_DAYS, expWallet, isProjIncome, monthKey };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.KZLedger = api;
})(typeof window !== "undefined" ? window : globalThis);
