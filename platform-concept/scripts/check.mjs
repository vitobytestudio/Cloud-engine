import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const site = path.join(root, 'site');
const publicHtml = await readFile(path.join(site, 'index.html'), 'utf8');
const robotsTxt = await readFile(path.join(site, 'robots.txt'), 'utf8');
const sitemapXml = await readFile(path.join(site, 'sitemap.xml'), 'utf8');
const publicCss = await readFile(path.join(site, 'landing.css'), 'utf8');
const campaignCss = await readFile(path.join(site, 'campaign.css'), 'utf8');
const publicJs = await readFile(path.join(site, 'landing.js'), 'utf8');
const companyCss = await readFile(path.join(site, 'company-pages.css'), 'utf8');
const companyJs = await readFile(path.join(site, 'company-pages.js'), 'utf8');
const aboutHtml = await readFile(path.join(site, 'about.html'), 'utf8');
const termsHtml = await readFile(path.join(site, 'terms.html'), 'utf8');
const privacyHtml = await readFile(path.join(site, 'privacy.html'), 'utf8');
const aboutCopy = await readFile(path.join(site, 'about-copy.js'), 'utf8');
const termsCopy = await readFile(path.join(site, 'terms-copy.js'), 'utf8');
const privacyCopy = await readFile(path.join(site, 'privacy-copy.js'), 'utf8');
const workerJs = await readFile(path.join(root, '..', 'platform-core', 'worker.js'), 'utf8');
const merchantCoreJs = await readFile(path.join(root, '..', 'platform-core', 'merchant.js'), 'utf8');
const merchantAgentCoreJs = await readFile(path.join(root, '..', 'platform-core', 'merchant-agent.js'), 'utf8');
const adminHtml = await readFile(path.join(site, 'admin.html'), 'utf8');
const adminCss = await readFile(path.join(site, 'styles.css'), 'utf8');
const adminJs = await readFile(path.join(site, 'app.js'), 'utf8');
const signupHtml = await readFile(path.join(site, 'merchant-signup.html'), 'utf8');
const signupJs = await readFile(path.join(site, 'signup.js'), 'utf8');
const merchantLoginHtml = await readFile(path.join(site, 'merchant-login.html'), 'utf8');
const merchantLoginJs = await readFile(path.join(site, 'merchant-login.js'), 'utf8');
const merchantHtml = await readFile(path.join(site, 'merchant.html'), 'utf8');
const merchantJs = await readFile(path.join(site, 'merchant.js'), 'utf8');
const merchantServiceWorker = await readFile(path.join(site, 'merchant-sw.js'), 'utf8');
const merchantOfflineCss = await readFile(path.join(site, 'merchant-offline.css'), 'utf8');
const merchantCss = await readFile(path.join(site, 'merchant.css'), 'utf8');
const merchantTemplateCss = await readFile(path.join(site, 'merchant-template.css'), 'utf8');
const merchantAgentCss = await readFile(path.join(site, 'merchant-agent-ui.css'), 'utf8');
const merchantPosCss = await readFile(path.join(site, 'merchant-pos.css'), 'utf8');
const merchantAnalyticsCss = await readFile(path.join(site, 'merchant-analytics.css'), 'utf8');
const voicePreviewCss = await readFile(path.join(site, 'voice-preview.css'), 'utf8');
const merchantI18nJs = await readFile(path.join(site, 'merchant-i18n.js'), 'utf8');
const merchantI18nCss = await readFile(path.join(site, 'merchant-i18n.css'), 'utf8');
const headers = await readFile(path.join(site, '_headers'), 'utf8');
const wrangler = await readFile(path.join(root, 'wrangler.toml'), 'utf8');

assert.match(publicHtml, /<main[\s\S]*id="plans"[\s\S]*id="faq"/, 'public landing page includes useful sections and pricing');
assert.match(publicHtml, /id="threeWorld"/, 'hero includes a dedicated Three.js scene mount');
assert.equal((publicHtml.match(/class="orbit-card orbit-/g) || []).length, 4, 'hero shows four benefit cards around the planet');
assert.match(publicJs, /orbitSpeed:'سرعة'.*orbitOrder:'تنظيم'.*orbitPro:'احترافية'.*orbitEase:'سهولة'/, 'planet benefit cards communicate speed, organization, professionalism, and ease');
assert.match(publicJs, /المستودعات وتجار الجملة/u, 'Arabic positioning explicitly includes warehouses and wholesalers');
assert.match(publicJs, /warehouse owners, wholesalers/u, 'English positioning explicitly includes warehouses and wholesalers');
assert.match(publicHtml, /offer-bar[\s\S]*10 جانفي 2027[\s\S]*250 رسالة/u, 'the year-end campaign and AI daily limit are prominent above the fold');
assert.match(publicHtml, /id="agent"[\s\S]*id="features"/, 'the landing page gives the AI agent a dedicated showcase before product features');
assert.match(publicHtml, /campaign\.css/, 'the offer and AI showcase load their responsive campaign design');
assert.match(publicJs, /يفهم سياق تجارتك[\s\S]*أنت توافق قبل التنفيذ/u, 'Arabic AI-agent copy explains store context and merchant approval');
assert.match(publicJs, /Algerian Darija[\s\S]*by voice/u, 'English AI-agent copy explains dialect and voice support');
assert.match(publicJs, /البيانات افتراضية|sample data|données fictives/u, 'the sample agent conversation is clearly identified as illustrative');
assert.match(publicHtml, /assets\/js\/landing\.js/, 'the browser loads the small local landing entry bundle');
assert.match(publicHtml, /rel="canonical" href="https:\/\/sayyer\.vitobytestudio\.workers\.dev\/"/, 'the home page declares its canonical public URL');
assert.match(publicHtml, /عمارة محمد زين الدين[\s\S]*قائد فريق AS2/, 'the public page credits the requested AS2 team lead');
assert.match(publicHtml, /application\/ld\+json[\s\S]*schema\.org[\s\S]*Organization[\s\S]*Person[\s\S]*SoftwareApplication/, 'the public home page exposes structured site, studio, person, and software metadata');
assert.match(robotsTxt, /Sitemap: https:\/\/sayyer\.vitobytestudio\.workers\.dev\/sitemap\.xml/, 'robots.txt advertises the XML sitemap');
for (const publicPath of ['/', '/about', '/terms', '/privacy']) assert.ok(sitemapXml.includes(`https://sayyer.vitobytestudio.workers.dev${publicPath}`), `sitemap includes ${publicPath}`);
assert.match(publicJs, /import\('three'\)/, 'Three.js is loaded lazily for the optional hero scene');
assert.match(publicJs, /import\('motion'\)/, 'Motion is loaded lazily for optional section animations');
assert.match(publicJs, /hasConstrainedConnection\(\)/, 'optional effects are skipped on data-saver and 2G connections');
assert.match(publicJs, /IntersectionObserver/, 'the hero scene waits until it approaches the viewport');
assert.match(publicCss, /world-fallback/, 'the hero has a CSS fallback without WebGL');
assert.match(publicCss, /prefers-reduced-motion/, 'motion respects reduced-motion preferences');
assert.match(publicCss, /\.text-link:hover,\.inline-link:hover\{color:#ff681d\}/, 'the Sayyer text link no longer turns green on hover');
assert.match(publicCss, /-webkit-tap-highlight-color:transparent;touch-action:manipulation/, 'tap feedback avoids the default blue flash and responds promptly');
assert.match(publicCss, /\.button:active,\.language-button:active,\.faq-list summary:active\{transform:translateY\(0\) scale\(\.985\)\}/, 'buttons provide a short, tactile pressed state');
assert.match(publicCss, /--accent:#ff681d/, 'public identity uses Sayyer orange');
assert.match(publicCss, /:root\[dir=ltr\] \.hero h1[\s\S]*?letter-spacing:-\.015em;line-height:1\.24/, 'English and French headlines use safer tracking and line height');
assert.match(publicCss, /background:#101010/, 'the hero establishes the carbon-black identity');
assert.match(adminCss, /--orange:#ff681d/, 'the manager UI shares the orange and black brand palette');
assert.match(publicHtml, /10 جانفي 2027|January 10, 2027|10 janvier 2027/u, 'public site clearly states the year-end promotion deadline');
assert.match(publicHtml, /href="#plans"/, 'public navigation can reach the year-end offer details');
assert.match(publicHtml, /href="\/join"/, 'public calls to action lead to merchant registration');
assert.match(publicHtml, /studio-brand[\s\S]*producer-company-mark\.jpg[\s\S]*VITO BYTE STUDIO/, 'public home page features the optimized company mark and name');
assert.equal((publicHtml.match(/<strong>VITO BYTE STUDIO<\/strong>/g) || []).length, 1, 'the public header displays the studio name only once');
assert.match(publicHtml, /href="\/about"[\s\S]*href="\/terms"[\s\S]*href="\/privacy"/, 'public footer links to company, terms, and privacy pages');
assert.match(companyCss, /\.site-footer:not\(\.company-footer\) \.footer-links\{flex-wrap:wrap/, 'expanded public footer links wrap on mobile instead of causing horizontal overflow');
for (const [name, html] of [['about', aboutHtml], ['terms', termsHtml], ['privacy', privacyHtml]]) {
  assert.match(html, /company-pages\.css[\s\S]*company-pages\.js/, `${name} page loads the responsive company-page design and language switcher`);
  assert.match(html, /data-language="ar"[\s\S]*data-language="en"[\s\S]*data-language="fr"/, `${name} page offers Arabic, English, and French`);
  assert.match(html, /VITO BYTE STUDIO/, `${name} page identifies VITO BYTE STUDIO`);
  const header = html.match(/<header[\s\S]*?<\/header>/)?.[0] || '';
  assert.equal((header.match(/<strong>VITO BYTE STUDIO<\/strong>/g) || []).length, 1, `${name} header displays the studio name only once`);
}
assert.match(aboutHtml, /عمارة محمد زين الدين[\s\S]*قائد فريق AS2/, 'about page publicly names the requested AS2 team lead');
assert.match(aboutCopy, /Amara Mohamed Zine Eddine leads the AS2 team[\s\S]*dirige l’équipe AS2/, 'team-lead credit is translated for English and French readers');
assert.match(aboutHtml, /سير من مشاريع VITO BYTE STUDIO/, 'about page credits Sayyer as a VITO BYTE STUDIO project');
assert.match(aboutCopy, /one of VITO BYTE STUDIO’s projects[\s\S]*l’un des projets de VITO BYTE STUDIO/, 'about page credits Sayyer as a project in English and French too');
assert.match(aboutHtml, /من VITO BYTE STUDIO/, 'company branding uses the requested “from VITO BYTE STUDIO” wording');
assert.match(termsHtml, /VITO BYTE STUDIO لم يُسجل رسمياً بعد/, 'terms disclose that VITO BYTE STUDIO is not formally registered');
assert.match(termsCopy, /not formally registered yet[\s\S]*n’est pas encore enregistré officiellement/, 'registration status is localized to English and French');
assert.match(privacyHtml, /لا تسرد هذه المسودة أسماء مزوّدين/, 'privacy page does not invent data providers or processing details');
assert.match(privacyCopy, /does not list unverified provider names[\s\S]*ne cite aucun prestataire/, 'privacy disclosure is available in English and French');
assert.match(companyJs, /localStorage\.setItem\('sayyer-public-language'/, 'company pages persist language selection');
assert.match(workerJs, /const companyPages = \{[\s\S]*'\/about': '\/about\.html'[\s\S]*'\/terms': '\/terms\.html'[\s\S]*'\/privacy': '\/privacy\.html'/, 'Worker routes clean company page URLs to static assets');
assert.match(signupHtml, /id="signupForm"[\s\S]*name="password"/, 'signup page captures credentials without embedding them in the public landing');
assert.match(signupHtml, /بعد أول تسجيل دخول ناجح، تُحفظ نسخة محلية ويُستخدم نفس رمز الدخول إلى حسابك/u, 'signup explains that the cloud account password also opens the local copy');
assert.match(signupHtml, /id="loginLink" href="\/login"/, 'existing merchants go to the dedicated workspace login selector, not the public homepage');
assert.match(signupJs, /\/api\/merchant\/register/, 'signup posts only to the merchant registration API');
assert.match(signupJs, /location\.assign[\s\S]*result\.store\.slug/, 'successful signup opens the trader-specific workspace');
assert.match(merchantLoginHtml, /id="workspaceLoginForm"[\s\S]*id="workspaceSlug"[\s\S]*id="workspacePassword"[^>]*required/, 'existing merchants must provide both their workspace identifier and password');
assert.match(merchantLoginJs, /fetch\('\/api\/merchant\/login'/, 'workspace login verifies credentials with the authenticated merchant API');
assert.match(merchantLoginJs, /location\.assign\(`\/s\/\$\{encodeURIComponent\(slug\)\}`\)/, 'successful workspace login routes to the same-origin private workspace');
assert.match(merchantHtml, /id="authScreen"[\s\S]*id="merchantApp"/, 'merchant dashboard separates authentication from private business data');
assert.match(merchantJs, /\/api\/merchant\/session[\s\S]*\/api\/merchant\/overview/, 'merchant dashboard restores an authenticated tenant session');
assert.match(merchantJs, /X-CSRF-Token/, 'merchant mutations carry CSRF protection');
assert.match(merchantJs, /document\.documentElement\.dataset\.theme = 'orange'/, 'merchant dashboard always uses the fixed orange identity regardless of legacy stored preferences');
assert.doesNotMatch(`${merchantTemplateCss}${merchantAgentCss}${merchantCss}${merchantPosCss}${merchantAnalyticsCss}`, /data-theme=["']green["']|theme-option|theme-swatch/, 'merchant interfaces contain no green theme selectors or palette controls');
assert.match(merchantJs, /if \(action\.source !== 'agent'\) appendPasswordSettings\(fields\)/, 'password controls are included in owner-opened settings, never agent proposals');
assert.match(merchantJs, /request\('\/api\/merchant\/password'[\s\S]*currentPassword[\s\S]*newPassword/, 'settings submit password changes only to the protected merchant password endpoint');
assert.match(merchantJs, /current-password[\s\S]*new-password[\s\S]*settingsPasswordSubmit/, 'password settings require current, new, and confirmation fields');
assert.match(merchantCoreJs, /async function changeMerchantPassword[\s\S]*csrfAllowed[\s\S]*derivePassword\(currentPassword[\s\S]*crypto\.getRandomValues[\s\S]*session_version = session_version \+ 1[\s\S]*issueSession/, 'password rotation verifies the current secret, re-salts a slow derived hash, and revokes older cloud sessions');
assert.match(merchantCoreJs, /pathname === '\/api\/merchant\/password'[\s\S]*changeMerchantPassword/, 'the secure password endpoint is routed directly to the authenticated merchant settings handler');
assert.match(merchantAgentCoreJs, /cannot alter dashboard identity or account security settings[\s\S]*Never emit actions for advanced security or account settings/, 'the merchant assistant is explicitly prohibited from changing dashboard identity and credentials');
assert.match(merchantJs, /getUserMedia\(\{ audio: true \}\)[\s\S]*decodeRecordedAudioDuration\(blob, recordedSeconds\)[\s\S]*prepareAudioDraft\(blob, decodedAudio\?\.seconds \?\? recordedSeconds[\s\S]*decodedAudio\?\.previewBlob/, 'recorded voice notes use decoded samples for both their displayed duration and normalized player preview');
assert.match(merchantJs, /function addAudioMessage\(blob, draft = false, recordedSeconds = null, durationSource = 'metadata', previewBlob = null\)[\s\S]*fallbackDuration !== null \|\|[\s\S]*durationchange[\s\S]*URL\.createObjectURL\(previewBlob \|\| blob\)[\s\S]*\.voice-draft-send[\s\S]*\.voice-draft-discard/, 'voice preview plays normalized audio with the same reliable duration shown below it');
assert.match(merchantJs, /\/api\/merchant\/agent\/audio/, 'merchant agent sends voice only after explicit confirmation');
assert.match(voicePreviewCss, /\.voice-draft-actions[\s\S]*\.voice-draft-send[\s\S]*\.voice-draft-discard/, 'voice preview controls are styled for send and discard actions');
assert.match(merchantI18nJs, /'إرسال الرسالة الصوتية': \['Send voice message', 'Envoyer le message vocal'\]/, 'voice preview actions are translated in English and French');
assert.match(merchantJs, /showActionDialog|openActionDialog/, 'agent mutations require explicit merchant review');
assert.match(merchantCss, /--merchant-orange|#ff681d/, 'merchant dashboard shares the Sayyer orange palette');
assert.match(merchantHtml, /merchant-template\.css/, 'merchant dashboard loads the shared multi-page template styles');
assert.match(merchantHtml, /agent-page-heading[\s\S]*src="\/assets\/producer-company-mark\.jpg"[\s\S]*alt="شعار الشركة"/, 'the agent heading displays the optimized company mark without a visible label');
assert.match(merchantI18nJs, /'شعار الشركة': \['Company logo', 'Logo de l’entreprise'\]/, 'the company logo has accessible alt text in English and French');
await access(path.join(site, 'assets/producer-company-logo.jpg')).catch(() => assert.fail('producer company logo asset is missing'));
const compactCompanyMark = await readFile(path.join(site, 'assets/producer-company-mark.jpg'));
assert.ok(compactCompanyMark.byteLength < 10_000, 'the compact company mark stays small for constrained connections');
assert.equal((merchantHtml.match(/class="record-pager"/g) || []).length, 4, 'merchant table views provide pagers for bounded on-screen row rendering');
assert.match(merchantJs, /const tablePageSize = 50[\s\S]*function renderTablePage\([\s\S]*records\.slice\(start, start \+ tablePageSize\)/, 'merchant tables render at most 50 rows at once to keep long workspace scrolling responsive');
assert.match(merchantTemplateCss, /\.record-pager\[hidden\]\{display:none!important\}/, 'inactive merchant table pagers stay out of layout');
assert.match(merchantTemplateCss, /-webkit-tap-highlight-color:transparent/, 'merchant button taps have no default blue highlight');
assert.match(merchantJs, /function scrollAgentConversationToLatest\(\)[\s\S]*conversation\.scrollTop = conversation\.scrollHeight/, 'agent responses scroll only their own conversation pane');
assert.match(merchantAgentCss, /\.agent-view \.agent-panel\{height:min\(72dvh,720px\);min-height:min\(470px,calc\(100dvh - 240px\)\);overflow:hidden\}/, 'the agent conversation stays in a bounded panel instead of extending the page');
assert.match(merchantAgentCss, /\.agent-view \.agent-conversation\{min-height:0;overflow-y:auto;overscroll-behavior-y:contain;scroll-behavior:auto/, 'the agent chat avoids smooth-scroll fights and scroll chaining');
assert.match(merchantHtml, /merchant-pos\.css/, 'merchant dashboard loads the button-first point-of-sale styles');
assert.match(merchantHtml, /voice-preview\.css/, 'merchant dashboard loads inline voice message preview styles');
assert.match(merchantHtml, /merchant-i18n\.js[\s\S]*merchant\.js/, 'merchant localization runs before dashboard rendering');
assert.match(merchantHtml, /data-merchant-language[\s\S]*value="en"[\s\S]*value="fr"/, 'Arabic, English, and French are available in the dashboard language switcher');
assert.match(merchantI18nJs, /localStorage\.setItem\('sayyer-merchant-locale'/, 'merchant language choice persists between visits');
assert.match(merchantI18nJs, /document\.documentElement\.dir = locale === 'ar' \? 'rtl' : 'ltr'/, 'merchant language choice switches page direction');
assert.match(merchantI18nJs, /'نظرة عامة': \['Overview', 'Vue d’ensemble'\]/, 'merchant language dictionary contains English and French translations');
assert.match(merchantI18nCss, /html\[dir="ltr"\]/, 'merchant dashboard styles adjust text alignment for left-to-right languages');
assert.match(merchantTemplateCss, /--accent:#F26207[\s\S]*\.sidebar\{position:fixed/, 'merchant dashboard uses the fixed orange, black, and white palette');
assert.match(merchantTemplateCss, /\.panel\.agent-teaser\{background:#151311/, 'the merchant dashboard keeps the agent entry card dark');
assert.match(merchantTemplateCss, /\.panel\.agent-teaser\{min-height:100%;padding:22px;display:flex;flex-direction:column/, 'the assistant card follows the dashboard panel spacing and layout');
assert.match(merchantTemplateCss, /\.agent-teaser \.primary-button\.primary-btn\{width:100%;min-height:44px;margin-top:auto/, 'the assistant call-to-action fills the card and remains reachable');
assert.match(merchantTemplateCss, /\.agent-teaser \.agent-state\{padding:6px 10px;border:1px solid #ffffff20/, 'the assistant availability status is grouped as a quiet pill');
assert.match(merchantTemplateCss, /\.merchant-topbar\.topbar\{position:sticky;top:0/, 'the merchant workspace keeps page context visible while scrolling');
assert.match(merchantTemplateCss, /\.merchant-sidebar \.merchant-brand\{color:#f8f4f0\}/, 'the merchant brand stays legible on the dark reference sidebar');
assert.match(merchantTemplateCss, /\.merchant-main\.main-area\{margin-right:0;margin-inline-start:256px/, 'the merchant workspace aligns its fixed navigation for RTL and LTR layouts');
assert.match(merchantTemplateCss, /\.view-section\.content\{min-width:0;width:100%;max-width:1440px/, 'merchant views share a centered, constrained content area');
assert.match(merchantTemplateCss, /html\[dir="ltr"\] \.merchant-sidebar\.sidebar\{transform:translateX\(-105%\)\}/, 'the mobile navigation drawer opens from the correct edge in English and French');
assert.match(merchantTemplateCss, /\.operation-line-head[\s\S]*\.operation-line-fields/, 'operation items use grouped and responsive form cards');
assert.doesNotMatch(merchantTemplateCss, /https?:\/\//, 'template dashboard styles use only local assets');
for (const [stylesheet, css] of [['merchant.css', merchantCss], ['merchant-template.css', merchantTemplateCss]]) {
  for (const [, asset] of css.matchAll(/url\(['"]?(\/assets\/[^'")]+)['"]?\)/g)) {
    await access(path.join(site, asset.slice(1))).catch(() => assert.fail(`${stylesheet} references missing asset ${asset}`));
  }
}
for (const view of ['overview', 'sale', 'history', 'analytics', 'products', 'purchases', 'agent']) {
  assert.match(merchantHtml, new RegExp(`data-view="${view}"`), `merchant navigation includes the ${view} page`);
}
assert.match(merchantHtml, /id="operationForm"[\s\S]*id="operationLines"[\s\S]*id="operationTotal"/, 'merchant dashboard supports multi-item purchase entry');
assert.match(merchantHtml, /id="posRetailMode"[\s\S]*id="posWholesaleMode"[\s\S]*id="posProductGrid"[\s\S]*id="posCartItems"[\s\S]*id="posCompleteSale"/, 'point of sale supports retail and wholesale modes, tap-to-add catalog, invoice, and checkout');
assert.match(merchantHtml, /id="posReceiptSaved"[\s\S]*id="posReceiptLines"[\s\S]*id="posNewSale"/, 'successful checkout displays a saved invoice and starts the next sale');
assert.match(merchantJs, /function addPosProduct[\s\S]*function changePosQuantity[\s\S]*posCart\.set\(productId, \{ quantity: next \}\)/, 'point of sale uses add and plus/minus quantity controls');
assert.match(merchantJs, /source: 'pos_sale'/, 'point-of-sale actions are distinguished from other sale flows');
assert.match(merchantJs, /completedAction\.source === 'pos_sale'[\s\S]*renderPosSavedReceipt\(completedAction, result\)/, 'the saved point-of-sale invoice is shown only after a successful sale response');
assert.match(merchantPosCss, /\.pos-modebar[\s\S]*\.pos-product-grid[\s\S]*\.pos-invoice/, 'point-of-sale styles include sale modes, product selection, and invoice layout');
assert.match(merchantHtml, /id="operationEmpty"[\s\S]*id="analyticsChartEmpty"[\s\S]*id="purchaseStockEmpty"/, 'empty operation, analytics, and stock views offer clear guidance');
assert.match(merchantHtml, /id="merchantSalesChart"[\s\S]*id="purchaseRows"/, 'merchant dashboard includes analytics and purchase history pages');
assert.match(merchantHtml, /id="purchaseFormToggle"[\s\S]*id="posPurchaseMode"[\s\S]*id="operationForm"[\s\S]*id="purchaseRows"[\s\S]*id="purchaseStockRows"/, 'purchase entry, separate purchase history, and current stock stay within the purchases page');
assert.doesNotMatch(merchantHtml.match(/id="saleView"[\s\S]*?<section class="view-section content" id="inventoryView"/)?.[0] || '', /purchaseFormToggle|posPurchaseMode|data-operation-type/, 'sales page contains no purchase action');
assert.match(merchantHtml, /data-analytics-range="day"[\s\S]*data-analytics-range="week"[\s\S]*data-analytics-range="month"[\s\S]*data-analytics-range="year"[\s\S]*id="analyticsCurrentTotal"[\s\S]*id="analyticsPreviousTotal"[\s\S]*id="analyticsDelta"[\s\S]*id="analyticsChartLoading"/, 'analytics compares daily, weekly, monthly, and yearly sales');
assert.match(merchantJs, /completedAction\.source === 'purchase_form'[\s\S]*\$\('#posPurchaseMode'\)\.hidden = true/, 'a completed purchase closes and resets its entry form');
assert.match(merchantJs, /async function loadAnalyticsRange[\s\S]*api\/merchant\/analytics\?range=/, 'analytics ranges load their corresponding backend comparison data');
assert.match(merchantAnalyticsCss, /\.analytics-comparison[\s\S]*\.analytics-chart-wrap[\s\S]*@media\(max-width:700px\)/, 'analytics comparison and chart are responsive');
assert.match(merchantTemplateCss, /@media\(max-width:700px\)[\s\S]*\.merchant-topbar \.breadcrumbs>b[\s\S]*\.trial-badge/, 'merchant top navigation remains legible on narrow screens');
for (const translation of ['New purchase invoice', 'Available inventory now', 'Period comparison']) {
  assert.ok(merchantI18nJs.includes(translation), `new purchases and analytics translate ${translation} for dashboard languages`);
}
assert.match(merchantJs, /void_sale[\s\S]*void_purchase/, 'merchant records can be cancelled through the explicit confirmation flow');
assert.match(merchantJs, /indexedDB\.open\(invoiceOutboxDbName[\s\S]*keyPath: 'storeSlug'/, 'local operations are isolated by merchant workspace in IndexedDB');
assert.match(merchantJs, /\['create_product', 'create_product_and_purchase', 'update_product', 'archive_product', 'adjust_stock', 'void_sale', 'void_purchase'\]/, 'offline outbox accepts only explicitly supported product, stock, and return actions');
assert.match(merchantJs, /actionId: entry\.actionId, baseRevision: entry\.expectedRevision \?\? workspaceRevision/, 'queued merchant actions sync with stable idempotency keys and base revisions');
assert.match(merchantJs, /response\.status === 409 && result\.error === 'revision_conflict'[\s\S]*finishOutboxBatch\(batch, \{ requeue: true, rebaseRevision: workspaceRevision \}\)/, 'invoice sync rebases bounded 409 revision conflicts instead of duplicating writes');
assert.match(merchantJs, /if \(offlineMode\) \{ addChatMessage\([\s\S]*المساعد الذكي يحتاج اتصالاً بالإنترنت/, 'the AI assistant remains online-only');
assert.match(merchantJs, /if \(offlineMode\) return toast\('خدمة الصوت تحتاج اتصالاً بالإنترنت\./, 'voice features remain online-only');
assert.match(merchantJs, /if \(offlineMode && action\.type === 'update_store_settings'/, 'sensitive store settings are never queued while offline');
assert.match(merchantServiceWorker, /request\.method !== 'GET' \|\| url\.pathname\.startsWith\('\/api\/'\)/, 'service worker never caches API or mutation requests');
assert.match(merchantServiceWorker, /sayyer-merchant-shell-v12/, 'the merchant shell cache is versioned when app-shell assets change');
assert.match(merchantServiceWorker, /new Request\(request, \{ cache: 'no-store' \}\)[\s\S]*?await cache\.put\(cacheKey, response\.clone\(\)\);[\s\S]*?cache\.match\(cacheKey\)/, 'online shell requests bypass stale HTTP cache and refresh the offline cache');
assert.match(merchantHtml, /merchant\.js\?v=voice-player-duration-normalized-6/, 'voice duration update uses a fresh merchant script URL');
assert.match(merchantHtml, /id="merchantPassword"[\s\S]*id="offlinePassword"[\s\S]*autocomplete="current-password"/, 'the same account password opens the cloud session and the local cached workspace');
assert.match(merchantJs, /deriveOfflinePasswordVerifier\(cloudPassword, salt\)[\s\S]*scheme: 'cloud-password-v1'/, 'the cloud password is stored locally only as a salted verifier');
assert.match(merchantJs, /const overviewLoaded = await loadOverview\(\);[\s\S]*saveOfflineAuth\(payload\.store, cloudPassword\)/, 'successful cloud sign-in caches workspace data and saves the same password verifier');
assert.match(merchantJs, /await setOfflineLocked\(false\);[\s\S]*if \(navigator\.onLine\) \{ await restoreSession\(\); return; \}/, 'the account password unlocks saved data before cloud revalidation to avoid a repeated locked-session loop');
assert.match(merchantJs, /if \(await hydrateOfflineWorkspace\(\)\) \{[\s\S]*if \(offlineMode\) toast\(/, 'a failed cloud verification visibly falls back to an available local workspace');
assert.match(merchantServiceWorker, /\/assets\/producer-company-mark\.jpg/, 'the small merchant identity mark is included in the offline shell');
assert.match(publicHtml, /<img src="\/assets\/producer-company-mark\.jpg"/, 'the home page uses the optimized small identity mark');
assert.match(publicHtml, /og:image" content="https:\/\/sayyer\.vitobytestudio\.workers\.dev\/assets\/producer-company-logo\.jpg/, 'social previews retain the full-size company image');
assert.match(merchantServiceWorker, /merchant-offline\.css/, 'offline merchant shell includes its offline-specific interface styles');
assert.match(merchantCss, /\.stock-estimate-tag[\s\S]*\.stock-pill\.is-estimated/, 'the local merchant UI visibly distinguishes estimated stock');
assert.match(merchantOfflineCss, /\.offline-session-banner[\s\S]*#offlineUnlockForm/, 'offline login and local-session controls receive dedicated styling');

assert.doesNotMatch(publicHtml, /admin\.html|دخول الإدارة/u, 'public navigation does not expose manager-only resources');
const publicHtmlWithoutJsonLd = publicHtml.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/giu, '');
assert.doesNotMatch(publicHtmlWithoutJsonLd, /<script(?![^>]*\bsrc=)[^>]*>/i, 'public HTML has no inline executable scripts');
assert.doesNotMatch(publicHtml, /\sstyle\s*=/i, 'public HTML has no inline styles');
assert.match(publicJs, /localStorage\.setItem\('sayyer-public-language'/, 'public landing supports persistent language selection');
assert.match(adminJs, /request\('\/api\/admin\/session'\)/, 'admin UI restores an authenticated backend session');
assert.match(adminJs, /\/api\/admin\/stores/, 'admin store records come from the protected backend API');
assert.match(adminJs, /ar-DZ-u-nu-latn/, 'Arabic admin locale formatting uses Latin digits');
assert.match(adminHtml, /id="loginForm"[\s\S]*id="createStoreForm"/, 'manager page includes secure sign-in and store onboarding forms');
assert.match(adminHtml, /name="totp"[\s\S]*pattern="\[0-9\]\{6\}"/, 'MFA input accepts six Latin digits only');
assert.match(headers, /Content-Security-Policy:[^\n]*script-src 'self'[^\n]*connect-src 'self'/, 'CSP restricts scripts and API connections to the same origin');
assert.match(headers, /media-src 'self' blob:/, 'CSP permits only same-origin and in-memory blob audio playback');
assert.doesNotMatch(headers, /unsafe-inline|unsafe-eval/i, 'CSP does not permit inline code');
assert.match(headers, /X-Frame-Options: DENY/, 'the interface cannot be framed');
assert.match(wrangler, /name\s*=\s*"platform-admin-review-0c157bc6"/, 'the review site uses its isolated Worker');
assert.match(wrangler, /directory\s*=\s*"\.\/site"/, 'only the site directory is deployed');
assert.match(wrangler, /run_worker_first\s*=\s*true/, 'manager-page access control runs before static asset serving');
const productionBootstrap = await readFile(path.join(root, '..', 'platform-core', 'scripts', 'prepare-cloudflare-production.mjs'), 'utf8');
assert.match(productionBootstrap, /run_worker_first = true/, 'production static assets pass through Worker route controls');

const allSource = `${publicHtml}\n${publicCss}\n${publicJs}\n${adminHtml}\n${adminCss}\n${adminJs}`;
assert.doesNotMatch(allSource, /[٠-٩۰-۹]/u, 'all public and manager UI source uses Latin digits only');

const adminKeys = new Set([...adminHtml.matchAll(/data-t(?:-placeholder)?="([^"]+)"/g)].map(match => match[1]));
for (const locale of ['ar', 'en', 'fr']) {
  const block = adminJs.match(new RegExp(`${locale}: \\{([\\s\\S]*?)\\n    \\}`, 'm'))?.[1];
  assert.ok(block, `manager translation dictionary exists for ${locale}`);
  const defined = new Set([...block.matchAll(/([A-Za-z][A-Za-z0-9]*):/g)].map(match => match[1]));
  assert.deepEqual([...adminKeys].filter(key => !defined.has(key)), [], `all manager labels exist in ${locale}`);
  const landingBlock = publicJs.match(new RegExp(`^  ${locale}: \\{([\\s\\S]*?)^  \\}`, 'm'))?.[1];
  assert.ok(landingBlock, `public translation dictionary exists for ${locale}`);
  const publicKeys = new Set([...publicHtml.matchAll(/data-i18n="([^"]+)"/g)].map(match => match[1]));
  const publicDefined = new Set([...landingBlock.matchAll(/([A-Za-z][A-Za-z0-9]*):/g)].map(match => match[1]));
  assert.deepEqual([...publicKeys].filter(key => !publicDefined.has(key)), [], `all public labels exist in ${locale}`);
}

for (const font of [
  'ibm-plex-arabic-400.woff2', 'ibm-plex-arabic-600.woff2',
  'ibm-plex-latin-400.woff2', 'ibm-plex-latin-600.woff2',
  'reem-kufi-arabic-400-normal.woff2', 'reem-kufi-arabic-600-normal.woff2',
  'reem-kufi-latin-400-normal.woff2', 'reem-kufi-latin-600-normal.woff2',
  'reem-kufi-latin-ext-400-normal.woff2', 'reem-kufi-latin-ext-600-normal.woff2'
]) await access(path.join(site, 'assets/fonts', font));
await access(path.join(site, 'favicon.svg'));

console.log(`Sayyer site checks passed: ${adminKeys.size} manager labels, public pages in 3 locales, secure admin wiring, local fonts, and Latin digits only.`);
