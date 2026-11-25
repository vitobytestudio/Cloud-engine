"use strict";const $=(t,a=document)=>a.querySelector(t),$$=(t,a=document)=>[...a.querySelectorAll(t)],esc=t=>String(t).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;"),S={user:JSON.parse(sessionStorage.getItem("vs_user")||"null"),csrf:sessionStorage.getItem("vs_csrf")||""};let PRICES={essential:0,pro:0,super:0};const PL={essential:"Essential",pro:"PRO",super:"THE SUPER"},WA="213777845635";async function api(t,a={}){const n={"content-type":"application/json",...a.headers||{}};S.csrf&&(a.method||"GET")!=="GET"&&(n["x-csrf"]=S.csrf);const l=a.timeout??(a.body?6e4:2e4),e=typeof AbortSignal<"u"&&AbortSignal.timeout?AbortSignal.timeout(l):void 0,o=await fetch(t,{method:a.method||"GET",headers:n,body:a.body?JSON.stringify(a.body):void 0,signal:e}),c=await o.json().catch(()=>({}));if(!o.ok)throw{status:o.status,...c};return c}const toast=t=>{const a=$("#toast");a.textContent=t,a.classList.add("on"),setTimeout(()=>a.classList.remove("on"),2600)},vibrate=(t=8)=>{try{navigator.vibrate&&navigator.vibrate(t)}catch{}},money=t=>new Intl.NumberFormat("fr-DZ").format(t)+" دج";async function compressImage(t,a=1280,n=.82){const l=await new Promise((c,s)=>{const i=new Image;i.onload=()=>c(i),i.onerror=s,i.src=URL.createObjectURL(t)}),e=Math.min(1,a/Math.max(l.width,l.height)),o=document.createElement("canvas");return o.width=Math.round(l.width*e),o.height=Math.round(l.height*e),o.getContext("2d").drawImage(l,0,0,o.width,o.height),URL.revokeObjectURL(l.src),o.toDataURL("image/jpeg",n)}const view=$("#view"),routes=[],rr=(t,a)=>routes.push({pat:t.split("/").filter(Boolean),fn:a});function go(t){location.hash===t?render():location.hash=t}async function me(){try{const t=await api("/api/me");return S.user=t.user,S.csrf=t.csrf||S.csrf,sessionStorage.setItem("vs_user",JSON.stringify(t.user||"null")&&JSON.stringify(t.user)),t.csrf&&sessionStorage.setItem("vs_csrf",t.csrf),t}catch{return S.user=null,sessionStorage.removeItem("vs_user"),null}}async function render(){const t=location.hash.replace(/^#/,"").split("/").filter(Boolean);for(const a of routes){if(a.pat.length!==t.length)continue;let n=!0;const l={};for(let e=0;e<a.pat.length;e++)if(a.pat[e].startsWith(":"))l[a.pat[e].slice(1)]=decodeURIComponent(t[e]);else if(a.pat[e]!==t[e]){n=!1;break}if(n)return a.fn(l)}go("#/")}rr("",async()=>{try{PRICES=(await api("/api/prices")).prices}catch{}view.innerHTML=`
  <header class="hero">
    <div class="orbs"><i></i><i></i><i></i></div>
    <span class="mark">VITO BYTE STUDIO</span>
    <h1>موقعك بمستوى <b>الشركات العالمية</b></h1>
    <p>الوكيل الذكي يسألك بضعة أسئلة، يبني موقعك كاملاً، وتجرّبه حياً 10 دقائق — بلا تسجيل ولا بطاقة.</p>
    <button class="btn primary big" id="w-go">ابدأ مع الوكيل ←</button>
  </header>
  <section class="sec"><h2>الباقات — دفع شهري أو عدة أشهر دفعة واحدة</h2>
    <div class="plans">
      ${["essential","pro","super"].map(t=>`
      <div class="plan ${t==="super"?"super":""}">
        <b class="pn">${PL[t]}</b>
        <span class="pp">${money(PRICES[t]||0)}<i>/شهر</i></span>
        <ul>
          ${t==="essential"?"<li>قالب Essential الفخم</li><li>6 صور معرض</li><li>ريل إنستغرام</li><li>رفع مباشر من الهاتف</li>":""}
          ${t==="pro"?"<li>القوالب الثلاثة كاملة</li><li>12 صورة + ريلز متعددة</li><li>أولوية في البناء</li><li>شعارك وألوانك</li>":""}
          ${t==="super"?"<li>كل شيء في PRO</li><li>توهج THE SUPER الذهبي</li><li>تعديلات غير محدودة</li><li>دعم مباشر مع الاستوديو</li>":""}
        </ul>
        <button class="btn ${t==="super"?"gold":"ghost"}" data-plan="${t}">جرّب ثم فعّل ${PL[t]}</button>
      </div>`).join("")}
    </div>
    <p class="hint">التجربة 10 دقائق مرة واحدة لكل موقع — بعدها شاشة تفعيل عبر واتساب الاستوديو مباشرة.</p>
  </section>`,$("#w-go").onclick=()=>go("#/wizard"),$$("[data-plan]").forEach(t=>t.onclick=()=>go("#/wizard"))}),rr("wizard",async()=>{view.innerHTML=`
  <header class="top"><span class="brand" data-home>VITOSITES</span><span class="sp"></span><span class="title">الوكيل يبني موقعك</span></header>
  <div class="page wiz">
    <div id="chat" class="chat"><div class="bub bot">أهلاً! أنا الوكيل 👋 بضعة أسئلة وبنيلك موقعاً بمستوى الشركات العالمية. جاهز؟</div></div>
    <div id="wz-step"></div>
    <div class="inputrow" id="wz-row"><input id="wz-in" class="input" placeholder="اكتب جوابك هنا…" autocomplete="off"/><button class="btn primary" id="wz-send">إرسال</button></div>
      <div id="wz-panel" hidden>
      <h3>اختر قالبك</h3>
      <div class="row chips">
        <button class="chip on" data-t="essential">Essential</button>
        <button class="chip" data-t="pro">PRO</button>
        <button class="chip" data-t="super">THE SUPER</button>
      </div>
      <h3>صور أعمالك — مباشرة من هاتفك</h3>
      <input type="file" id="wz-up" accept="image/*" multiple capture="environment" hidden/>
      <button class="btn ghost" id="wz-up-btn">📷 اختر صورك (حتى 6)</button>
      <div id="wz-prev" class="prevrow"></div>
      <button class="btn primary big" id="wz-do">🚀 ابنِ موقعي الآن</button>
      <p class="hint" id="wz-note">عند البناء يبدأ عدّاد التجربة 10 دقائق — هيّا!</p>
    </div>
  </div>`;let t="",a=0,n=[];const l=$("#chat"),e=(s,i)=>{const r=document.createElement("div");r.className="bub "+(i?"me":"bot"),r.textContent=s,l.appendChild(r),l.scrollTop=1e6};view.addEventListener("click",s=>{s.target.closest("[data-home]")&&go("#/")});try{const s=await api("/api/wizard/start",{method:"POST",body:{}});t=s.wid,e(s.question)}catch{e("محاولات كثيرة اليوم — عد غداً أو راسل واتساب الاستوديو."),$("#wz-row").hidden=!0}const o=async()=>{const s=$("#wz-in"),i=s.value.trim();if(i){s.value="",e(i,!0);try{const r=await api("/api/wizard/answer",{method:"POST",body:{wid:t,text:i}});a++,r.done?(e("ممتاز! عندي كل ما أحتاج 🎯 جهّز صورتك واختر قالبك وبنيلك فوراً."),$("#wz-row").hidden=!0,$("#wz-panel").hidden=!1):e(r.question)}catch{e("خطأ في الاتصال — أعد الإرسال.")}}};$("#wz-send").onclick=o,$("#wz-in").onkeydown=s=>{s.key==="Enter"&&o()},$$(".chip[data-t]").forEach(s=>s.onclick=()=>{$$(".chip[data-t]").forEach(i=>i.classList.remove("on")),s.classList.add("on")});let c=()=>($$(".chip[data-t]").find(s=>s.classList.contains("on"))||{}).dataset?.t||"essential";$("#wz-up-btn").onclick=()=>$("#wz-up").click(),$("#wz-up").onchange=async s=>{const i=[...s.target.files].slice(0,6-n.length);for(const r of i){if(!/^image\//.test(r.type))continue;const p=await compressImage(r);n.push(p);const d=document.createElement("img");d.src=p,d.className="prev",$("#wz-prev").appendChild(d)}},$("#wz-do").onclick=async()=>{const s=$("#wz-do");s.disabled=!0,s.textContent="⏳ الوكيل يبني موقعك…";try{const i=await api("/api/wizard/build",{method:"POST",body:{wid:t,template:c(),images:n},timeout:9e4});vibrate([10,40,10]),view.innerHTML=`
      <div class="page done">
        <div class="ok">🎉</div>
        <h2>موقعك جاهز بمستوى الشركات العالمية!</h2>
        ${i.brain==="ai"?'<p class="hint">✍️ نصوص موقعك كتبها الوكيل بعقله الذكي — لا قوالب جاهزة.</p>':""}
        <p class="hint">رابطك الحي — شاركه ويتتباهى أثناء التجربة:</p>
        <div class="linkbox"><a href="${esc(i.url)}" target="_blank" rel="noopener">${esc(i.url)}</a>
        <button class="btn ghost" id="cp">نسخ</button></div>
        <div class="count"><b id="cd">10:00</b><span>متبقي على القفل — أقفل خادمياً لا شاشة فقط</span></div>
        <a class="btn primary big" href="https://wa.me/${WA}?text=${encodeURIComponent("السلام عليكم استوديو VITO، جربت موقعي بالرمز "+i.code+" وأريد تفعيله")}" target="_blank" rel="noopener">فعّل موقعي عبر واتساب ←</a>
        <p class="hint">بعد التفعيل من لوحة الاستوديو يُفتح موقعك طوال مدة باقتك. رمز موقعك للادّعاء بعد التسجيل: <b dir="ltr">${esc(i.code)}</b></p>
        <button class="btn ghost" id="toauth">لدي حساب — ادّعِ موقعي</button>
      </div>`,$("#cp").onclick=()=>{navigator.clipboard?.writeText(i.url).then(()=>toast("نُسخ الرابط"))},$("#toauth").onclick=()=>go("#/auth");const r=i.trial_end,p=setInterval(()=>{const d=r-Date.now();if(d<=0){clearInterval(p),$("#cd").textContent="انتهت",location.hash="#/s/"+i.code;return}const u=Math.floor(d/6e4),h=Math.floor(d%6e4/1e3);$("#cd").textContent=String(u).padStart(2,"0")+":"+String(h).padStart(2,"0")},500)}catch(i){s.disabled=!1,s.textContent="🚀 ابنِ موقعي الآن",toast(i.error==="too_many"?"محاولات البناء انتهت اليوم — عد غداً":"البناء تعثر — أعد المحاولة")}}}),rr("auth",async()=>{let t="login";view.innerHTML='<header class="top"><span class="brand" data-home>VITOSITES</span></header><div class="page" id="ab" style="padding-top:30px"></div>';const a=$("#ab");view.addEventListener("click",e=>{e.target.closest("[data-home]")&&go("#/")});const n=async(e,o)=>{const c=new TextEncoder,s=await crypto.subtle.importKey("raw",c.encode(o),"PBKDF2",!1,["deriveBits"]),i=await crypto.subtle.deriveBits({name:"PBKDF2",hash:"SHA-256",salt:c.encode("vitosites:v1:"+e.toLowerCase()),iterations:2e5},s,256);return[...new Uint8Array(i)].map(r=>r.toString(16).padStart(2,"0")).join("")},l=()=>{a.innerHTML=`
    <h2 style="text-align:center">${t==="login"?"أهلاً بعودتك":"حساب جديد"}</h2>
    ${t==="reg"?'<div class="field"><label>اسمك</label><input class="input" id="r-name"/></div>':""}
    <div class="field"><label>البريد</label><input class="input" id="a-email" type="email" dir="ltr"/></div>
    <div class="field"><label>كلمة السر</label><input class="input" id="a-pass" type="password"/></div>
    <div id="a-err" style="min-height:20px"></div>
    <button class="btn primary wide" id="a-go">${t==="login"?"دخول":"إنشاء الحساب"}</button>
    <p class="hint" style="text-align:center"><a href="#/auth" id="sw">${t==="login"?"ليس لدي حساب — إنشاء واحد":"لدي حساب — دخول"}</a></p>`,$("#a-go",a).onclick=async()=>{const e=$("#a-email",a).value.trim(),o=$("#a-pass",a).value,c=i=>{$("#a-err",a).innerHTML=`<span class="err-text">${esc(i)}</span>`,vibrate([8,30,8])};if($("#a-err",a).innerHTML="",!e||o.length<6)return c("أكمل الحقول — كلمة السر 6 أحرف فأكثر");const s=$("#a-go",a);s.disabled=!0,s.style.opacity=".6",clearTimeout(s._bt),s._bt=setTimeout(()=>{s.disabled=!1,s.style.opacity=""},22e3);try{const i=await n(e,o),r=await api("/api/auth/"+(t==="login"?"login":"register"),{method:"POST",body:t==="login"?{email:e,k0:i}:{email:e,k0:i,name:$("#r-name",a)?.value.trim()||e.split("@")[0]}});S.csrf=r.csrf,S.user=r.user,sessionStorage.setItem("vs_csrf",r.csrf),sessionStorage.setItem("vs_user",JSON.stringify(r.user)),toast("أهلاً بك "+(r.user?.name||"")),go("#/dash")}catch(i){c(i.error==="exists"?"البريد مستعمل مسبقاً":i.error==="invalid"?"بيانات غير صحيحة":i.error==="too_many"?"محاولات كثيرة — انتظر قليلاً":"خطأ — حاول مجدداً")}finally{s.disabled=!1,s.style.opacity="",clearTimeout(s._bt)}}};a.addEventListener("input",()=>{const e=$("#a-err",a);e&&e.innerHTML&&(e.innerHTML="")}),a.addEventListener("click",e=>{e.target.closest("#sw")&&(e.preventDefault(),t=t==="login"?"reg":"login",l())}),l()}),rr("dash",async()=>{if(!S.user&&!(await me())?.user){go("#/auth");return}const a=(await api("/api/me")).sites||[];view.innerHTML=`
  <header class="top"><span class="brand" data-home>VITOSITES</span><span class="sp"></span><span class="title">مواقعي</span><button class="btn ghost sm" id="lo">خروج</button></header>
  <div class="page">
    ${a.length?a.map(n=>{const l=n.plan_expires_at&&Date.now()<n.plan_expires_at,e=n.trial_started_at&&Date.now()<=n.trial_started_at+10*6e4;return`<div class="sitecard">
        <div class="sc-h"><b>${esc(n.title||n.code)}</b><span class="badge ${l?"on":"off"}">${l?PL[n.plan_id]+" — حي":e?"تجربة حية":"مقفل 🔒"}</span></div>
        <p class="hint">${l?"ينتهي: "+new Date(n.plan_expires_at).toLocaleDateString("ar-DZ"):e?"القفل بعد انتهاء العدّاد — فعّل عبر واتساب":"بانتظار التفعيل من الاستوديو"}</p>
        <div class="row"><a class="btn ghost" href="/s/${n.code}" target="_blank">فتح الموقع</a><a class="btn ghost" href="#/edit/${n.code}">تحرير</a></div>
      </div>`}).join(""):'<p class="hint">لا مواقع بعد — ابنِ أول موقعك مع الوكيل أو ادّعِ موقعك برمزه.</p>'}
    <h2 style="margin-top:26px">ادّعاء موقع جُهّز لك</h2>
    <div class="row"><input class="input" id="cl-code" placeholder="رمز الموقع (8 أحرف)" dir="ltr" size="12"/><button class="btn primary" id="cl-go">ادّعِ</button></div>
    <div id="cl-msg" class="msg"></div>
    <button class="btn primary big" style="margin-top:22px" onclick="location.hash='#/wizard'">🚀 موقع جديد مع الوكيل</button>
  </div>`,view.addEventListener("click",n=>{n.target.closest("[data-home]")&&go("#/"),n.target.closest("#lo")&&api("/api/auth/logout",{method:"POST"}).finally(()=>{S.user=null,S.csrf="",sessionStorage.clear(),go("#/")})}),$("#cl-go").onclick=async()=>{const n=$("#cl-code").value.trim().toLowerCase();try{await api("/api/site/claim",{method:"POST",body:{code:n}}),toast("أُلحق الموقع بحسابك ✓"),render()}catch(l){$("#cl-msg").textContent=l.error==="already_owned"?"الموقع مملوك لحساب آخر":l.error==="not_found"?"رمز غير موجود":"خطأ — تحقق من الرمز"}}}),rr("edit/:code",async t=>{if(!S.user&&!(await me())?.user){go("#/auth");return}let a;try{a=(await api("/api/site/"+t.code)).site}catch{toast("الموقع غير موجود أو ليس لك"),go("#/dash");return}const n=a.data||{};view.innerHTML=`
  <header class="top"><span class="brand" data-home>VITOSITES</span><span class="sp"></span><span class="title">تحرير: ${esc(a.title)}</span></header>
  <div class="page">
    <div class="field"><label>اسم الموقع</label><input class="input" id="e-title" value="${esc(a.title)}"/></div>
    <div class="field"><label>السطر التعريفي</label><input class="input" id="e-tag" value="${esc(n.tagline||"")}"/></div>
    <div class="field"><label>من نحن</label><textarea class="input" id="e-about" rows="3">${esc(n.about||"")}</textarea></div>
    <div class="field"><label>الخدمات (سطر لكل خدمة)</label><textarea class="input" id="e-svc" rows="4">${esc((n.services||[]).join(`
`))}</textarea></div>
    <div class="field"><label>واتساب الزبائن (دولي)</label><input class="input" id="e-phone" dir="ltr" value="${esc(n.phone||"")}"/></div>
    <div class="field"><label>رابط إنستغرام</label><input class="input" id="e-ig" dir="ltr" value="${esc(n.instagram||"")}"/></div>
    <div class="field"><label>روابط الريلز (رابط بسطر)</label><textarea class="input" id="e-reels" rows="2" dir="ltr">${esc((n.reels||[]).join(`
`))}</textarea></div>
    <div class="field"><label>القالب</label><select class="input" id="e-tpl">
      ${["essential","pro","super"].map(e=>`<option value="${e}" ${a.template===e?"selected":""}>${PL[e]}</option>`).join("")}</select></div>
    <div class="field"><label>الصور (رفع مباشر من الهاتف)</label>
      <input type="file" id="e-up" accept="image/*" multiple capture="environment" hidden/>
      <button class="btn ghost" id="e-upbtn">📷 أضف صوراً</button>
      <div class="prevrow" id="e-gal">${(n.gallery||[]).map(e=>`<span class="gwrap"><img src="${esc(e)}" class="prev" data-url="${esc(e)}"/><button class="gx" data-url="${esc(e)}">×</button></span>`).join("")}</div>
    </div>
    <button class="btn primary big" id="e-save">حفظ ونشر</button>
    <div id="e-msg" class="msg"></div>
  </div>`;const l=[...n.gallery||[]];view.addEventListener("click",async e=>{e.target.closest("[data-home]")&&go("#/"),e.target.closest("#e-upbtn")&&$("#e-up").click();const o=e.target.closest(".gx");if(o){const c=l.indexOf(o.dataset.url);c>-1&&l.splice(c,1),o.parentElement.remove()}}),$("#e-up").onchange=async e=>{for(const o of[...e.target.files].slice(0,12-l.length))if(/^image\//.test(o.type))try{const c=await compressImage(o),s=await api("/api/media",{method:"POST",body:{data:c}});l.push(s.url);const i=document.createElement("span");i.className="gwrap",i.innerHTML=`<img src="${esc(s.url)}" class="prev"/><button class="gx" data-url="${esc(s.url)}">×</button>`,$("#e-gal").appendChild(i)}catch{toast("رفع صورة فشل — حاول أصغر حجماً")}},$("#e-save").onclick=async()=>{try{await api("/api/site/save",{method:"POST",timeout:9e4,body:{code:t.code,title:$("#e-title").value.trim(),template:$("#e-tpl").value,data:{tagline:$("#e-tag").value.trim(),about:$("#e-about").value.trim(),services:$("#e-svc").value.split(`
`).map(e=>e.trim()).filter(Boolean),phone:$("#e-phone").value.trim(),instagram:$("#e-ig").value.trim(),reels:$("#e-reels").value.split(`
`).map(e=>e.trim()).filter(Boolean),gallery:l}}}),toast("حُفظ ونُشر ✓"),vibrate([10,30,10]),window.open("/s/"+t.code,"_blank")}catch(e){$("#e-msg").textContent="الحفظ فشل — "+(e.error==="too_large"?"صورة أكبر من الحد":"حاول مجدداً")}}}),rr("s/:code",async t=>{location.replace("/s/"+t.code)}),window.addEventListener("hashchange",render),render();
