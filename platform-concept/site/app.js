(() => {
  const words = {
    ar: {
      brandName:'سير',pageTitle:'سير — إدارة المنصة',brandSub:'تشغيل تجارتك بذكاء',privateSpace:'مساحة خاصة',signInTitle:'دخول مدير المنصة',signInCopy:'استخدم بيانات الدخول المحمية لإدارة متاجرك.',secretLabel:'سر الدخول',secretPlaceholder:'أدخل سر الدخول',mfaLabel:'رمز تحقق إضافي (اختياري)',mfaHint:'يُطلب فقط عند تفعيل Google Authenticator أو تطبيق TOTP متوافق.',signIn:'دخول آمن',secureNotice:'جلسة محمية بعوامل تحقق متعددة',asideEyebrow:'منصة تشغيل موحدة',asideTitle:'كل متجر في مكانه.<br>كل قرار في وقته.',asideCopy:'إدارة هادئة، بيانات دقيقة، ونمو قابل للقياس.',authUnavailable:'خدمة الدخول غير جاهزة. تحقّق من إعدادات الخادم.',loginFailed:'تعذر تسجيل الدخول. راجع الرمز وحاول مجدداً.',tooManyAttempts:'تجاوزت عدد المحاولات. انتظر قليلاً ثم حاول مجدداً.',workspaceLabel:'مساحة العمل',workspaceName:'الإدارة المركزية',mainMenu:'مساحة التشغيل',overview:'نظرة عامة',stores:'المتاجر',privateConsole:'وحدة تحكم خاصة',liveConnection:'الاتصال آمن',platformOwner:'مدير المنصة',ownerRole:'المالك',refresh:'تحديث',operationsOverview:'نظرة تشغيلية',welcomeTitle:'مساحة تشغيل المنصة',welcomeCopy:'متابعة المتاجر والتجارب من لوحة واحدة واضحة.',addStore:'إنشاء الداشبورد',totalStores:'إجمالي المتاجر',allRegistered:'كل المتاجر المسجلة',trials:'فترة تجريبية',sevenDayTrial:'تجربة مدتها 7 أيام',activeStores:'متاجر نشطة',paidAndRunning:'اشتراك ساري',attentionNeeded:'تحتاج متابعة',expiredStores:'منتهية أو معلقة',portfolio:'محفظة المتاجر',storeDirectory:'دليل المتاجر',directoryCopy:'بيانات مباشرة من سجل المنصة.',filterAll:'الكل',filterTrial:'تجربة',filterActive:'نشطة',filterExpired:'منتهية',searchPlaceholder:'ابحث بالاسم أو الرابط',storeColumn:'المتجر',statusColumn:'الحالة',slugColumn:'المعرّف',trialEndColumn:'نهاية الوصول',shardColumn:'مجموعة البيانات',emptyTitle:'لا توجد متاجر بعد',emptyCopy:'ابدأ بإضافة أول متجر إلى المنصة.',addFirstStore:'إضافة أول متجر',loading:'جارٍ تحميل سجل المتاجر…',liveData:'مزامن مع قاعدة البيانات',footerTagline:'تشغيل تجارتك بذكاء.',footerPrivacy:'بيانات المتاجر خاصة ومحمية',newWorkspace:'مساحة جديدة',createStoreTitle:'إنشاء داشبورد المتجر',createStoreCopy:'سيبدأ المتجر بفترة تجريبية مدتها 7 أيام.',storeNameLabel:'اسم المتجر',storeSlugLabel:'المعرّف المختصر',slugHint:'أحرف لاتينية صغيرة وأرقام وشرطة فقط.',ownerNameLabel:'اسم المالك (اختياري)',ownerContactLabel:'وسيلة التواصل (اختياري)',encryptedNote:'بيانات المالك الحساسة تُشفّر قبل حفظها.',cancel:'إلغاء',createTrial:'إنشاء الفترة التجريبية',slugTaken:'هذا المعرّف مستخدم. اختر معرّفاً آخر.',createFailed:'تعذر إنشاء المتجر. لم تحفظ الواجهة البيانات.',storeCreated:'تم إنشاء المتجر وبدء تجربته.',sessionExpired:'انتهت الجلسة. سجّل الدخول مجدداً.',loadFailed:'تعذر تحميل المتاجر من الخادم.',invalidDetails:'راجع اسم المتجر والمعرّف المختصر.',logout:'خروج آمن',unknownStatus:'غير معروف',statusTrial:'تجربة مجانية',statusActive:'نشط',statusExpired:'منتهي',statusPending:'بانتظار الدفع',statusSuspended:'موقوف',statusCancelled:'ملغي',noResults:'لا توجد نتائج مطابقة',resultCount:'متجر',languageLabel:'تغيير اللغة',menuLabel:'فتح القائمة',closeLabel:'إغلاق القائمة',genericError:'حدث خطأ. حاول مرة أخرى.',subscriptionActionColumn:'تفعيل الدفع',activate30:'تأكيد الدفع · 30 يوماً',extend30:'تمديد · 30 يوماً',activateConfirm:'هل تحققت من وصول الدفع عبر واتساب؟ سيُفعّل هذا المتجر لمدة 30 يوماً.',activated30:'تم تأكيد الدفع وتفعيل الاشتراك لمدة 30 يوماً.',activationFailed:'تعذر تفعيل الاشتراك. حدّث القائمة وحاول مجدداً.'
    },
    en: {
      brandName:'Sayyer',pageTitle:'Sayyer — Platform Operations',brandSub:'Run your business with clarity',privateSpace:'PRIVATE WORKSPACE',signInTitle:'Platform administrator',signInCopy:'Sign in with your protected credentials to manage stores.',secretLabel:'Admin secret',secretPlaceholder:'Enter your admin secret',mfaLabel:'Additional verification code (optional)',mfaHint:'Only required when Google Authenticator or a compatible TOTP app is enabled.',signIn:'Sign in securely',secureNotice:'Protected session with multi-factor verification',asideEyebrow:'ONE OPERATIONS PLATFORM',asideTitle:'Every store in place.<br>Every decision on time.',asideCopy:'Calm operations, trustworthy data, measurable growth.',authUnavailable:'Sign-in service is not configured. Check the server setup.',loginFailed:'Sign-in failed. Check your code and try again.',tooManyAttempts:'Too many attempts. Wait before trying again.',workspaceLabel:'WORKSPACE',workspaceName:'Central operations',mainMenu:'OPERATIONS',overview:'Overview',stores:'Stores',privateConsole:'Private console',liveConnection:'Secure connection',platformOwner:'Platform administrator',ownerRole:'Owner',refresh:'Refresh',operationsOverview:'OPERATIONS OVERVIEW',welcomeTitle:'Platform operations',welcomeCopy:'A clear view of your stores and trials in one place.',addStore:'Create your dashboard',totalStores:'Total stores',allRegistered:'All registered stores',trials:'On trial',sevenDayTrial:'7-day trial period',activeStores:'Active stores',paidAndRunning:'Subscription in good standing',attentionNeeded:'Needs attention',expiredStores:'Expired or suspended',portfolio:'STORE PORTFOLIO',storeDirectory:'Store directory',directoryCopy:'Live records from the platform registry.',filterAll:'All stores',filterTrial:'Trial',filterActive:'Active',filterExpired:'Expired',searchPlaceholder:'Search name or slug',storeColumn:'Store',statusColumn:'Status',slugColumn:'Slug',trialEndColumn:'Access ends',shardColumn:'Data shard',emptyTitle:'No stores yet',emptyCopy:'Create the first store to get started.',addFirstStore:'Add the first store',loading:'Loading store records…',liveData:'Synced with database',footerTagline:'Run your business with clarity.',footerPrivacy:'Store data is private and protected',newWorkspace:'NEW WORKSPACE',createStoreTitle:'Create a store dashboard',createStoreCopy:'The store starts with a 7-day trial.',storeNameLabel:'Store name',storeSlugLabel:'Store slug',slugHint:'Lowercase Latin letters, numbers and hyphens only.',ownerNameLabel:'Owner name (optional)',ownerContactLabel:'Contact detail (optional)',encryptedNote:'Sensitive owner details are encrypted before storage.',cancel:'Cancel',createTrial:'Create trial store',slugTaken:'That slug is already in use. Choose another.',createFailed:'Store creation failed. No data was saved by the interface.',storeCreated:'Store created and trial started.',sessionExpired:'Your session expired. Sign in again.',loadFailed:'Could not load stores from the server.',invalidDetails:'Check the store name and slug.',logout:'Sign out securely',unknownStatus:'Unknown',statusTrial:'Free trial',statusActive:'Active',statusExpired:'Expired',statusPending:'Payment pending',statusSuspended:'Suspended',statusCancelled:'Cancelled',noResults:'No matching stores',resultCount:'stores',languageLabel:'Change language',menuLabel:'Open menu',closeLabel:'Close menu',genericError:'Something went wrong. Please try again.',subscriptionActionColumn:'Subscription',activate30:'Confirm payment · 30 days',extend30:'Extend · 30 days',activateConfirm:'Have you verified the WhatsApp payment? This activates the store for 30 days.',activated30:'Payment confirmed and subscription activated for 30 days.',activationFailed:'Could not activate the subscription. Refresh and try again.'
    },
    fr: {
      brandName:'Sayyer',pageTitle:'Sayyer — Gestion de plateforme',brandSub:'Pilotez votre activité en toute clarté',privateSpace:'ESPACE PRIVÉ',signInTitle:'Administration de la plateforme',signInCopy:'Connectez-vous avec vos identifiants protégés.',secretLabel:'Secret administrateur',secretPlaceholder:'Saisissez votre secret',mfaLabel:'Code de vérification supplémentaire (facultatif)',mfaHint:'Requis uniquement si Google Authenticator ou une application TOTP compatible est activé.',signIn:'Connexion sécurisée',secureNotice:'Session protégée par une authentification multifacteur',asideEyebrow:'UNE PLATEFORME DE PILOTAGE',asideTitle:'Chaque boutique à sa place.<br>Chaque décision au bon moment.',asideCopy:'Une gestion sereine, des données fiables, une croissance mesurable.',authUnavailable:'Le service de connexion n’est pas configuré.',loginFailed:'Connexion impossible. Vérifiez le code et réessayez.',tooManyAttempts:'Trop de tentatives. Attendez avant de réessayer.',workspaceLabel:'ESPACE DE TRAVAIL',workspaceName:'Opérations centrales',mainMenu:'OPÉRATIONS',overview:'Vue d’ensemble',stores:'Boutiques',privateConsole:'Console privée',liveConnection:'Connexion sécurisée',platformOwner:'Administration',ownerRole:'Propriétaire',refresh:'Actualiser',operationsOverview:'VUE OPÉRATIONNELLE',welcomeTitle:'Pilotage de la plateforme',welcomeCopy:'Suivez vos boutiques et leurs essais depuis un seul espace.',addStore:'Créer votre tableau de bord',totalStores:'Total des boutiques',allRegistered:'Toutes les boutiques inscrites',trials:'En période d’essai',sevenDayTrial:'Essai de 7 jours',activeStores:'Boutiques actives',paidAndRunning:'Abonnement en cours',attentionNeeded:'À surveiller',expiredStores:'Expirées ou suspendues',portfolio:'PORTEFEUILLE DES BOUTIQUES',storeDirectory:'Répertoire des boutiques',directoryCopy:'Données en direct du registre.',filterAll:'Toutes',filterTrial:'Essai',filterActive:'Actives',filterExpired:'Expirées',searchPlaceholder:'Rechercher par nom ou identifiant',storeColumn:'Boutique',statusColumn:'Statut',slugColumn:'Identifiant',trialEndColumn:'Fin de l’accès',shardColumn:'Partition',emptyTitle:'Aucune boutique pour le moment',emptyCopy:'Ajoutez la première boutique pour commencer.',addFirstStore:'Ajouter la première boutique',loading:'Chargement des boutiques…',liveData:'Synchronisé avec la base',footerTagline:'Pilotez votre activité en toute clarté.',footerPrivacy:'Les données des boutiques sont protégées',newWorkspace:'NOUVEL ESPACE',createStoreTitle:'Créer le tableau de bord',createStoreCopy:'La boutique démarre avec un essai de 7 jours.',storeNameLabel:'Nom de la boutique',storeSlugLabel:'Identifiant court',slugHint:'Lettres latines minuscules, chiffres et tirets.',ownerNameLabel:'Nom du propriétaire (facultatif)',ownerContactLabel:'Contact (facultatif)',encryptedNote:'Les coordonnées sensibles sont chiffrées avant stockage.',cancel:'Annuler',createTrial:'Créer la période d’essai',slugTaken:'Cet identifiant est déjà utilisé.',createFailed:'La création a échoué. Aucune donnée n’a été enregistrée par l’interface.',storeCreated:'Boutique créée, période d’essai démarrée.',sessionExpired:'Session expirée. Veuillez vous reconnecter.',loadFailed:'Impossible de charger les boutiques.',invalidDetails:'Vérifiez le nom et l’identifiant de la boutique.',logout:'Se déconnecter',unknownStatus:'Inconnu',statusTrial:'Essai gratuit',statusActive:'Active',statusExpired:'Expirée',statusPending:'Paiement en attente',statusSuspended:'Suspendue',statusCancelled:'Annulée',noResults:'Aucun résultat',resultCount:'boutiques',languageLabel:'Changer de langue',menuLabel:'Ouvrir le menu',closeLabel:'Fermer le menu',genericError:'Une erreur est survenue. Réessayez.',subscriptionActionColumn:'Abonnement',activate30:'Confirmer · 30 jours',extend30:'Prolonger · 30 jours',activateConfirm:'Avez-vous vérifié le paiement WhatsApp ? L’accès sera activé pendant 30 jours.',activated30:'Paiement confirmé et abonnement activé pour 30 jours.',activationFailed:'Impossible d’activer l’abonnement. Actualisez et réessayez.'
    }
  };

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const localeMap = { ar: 'ar-DZ-u-nu-latn', en: 'en-GB-u-nu-latn', fr: 'fr-FR-u-nu-latn' };
  let language = 'ar';
  try {
    const savedLanguage = localStorage.getItem('sayyer-language');
    if (['ar', 'en', 'fr'].includes(savedLanguage)) language = savedLanguage;
  } catch { /* use Arabic when browser storage is unavailable */ }
  let csrfToken = '';
  let stores = [];
  let activeFilter = 'all';
  let toastTimer;
  const authScreen = $('#authScreen');
  const appShell = $('#appShell');
  const createDialog = $('#createDialog');
  const toastRegion = $('#toastRegion');

  const t = key => words[language][key] ?? words.ar[key] ?? key;
  const dateFormat = () => new Intl.DateTimeFormat(localeMap[language], { dateStyle: 'medium', numberingSystem: 'latn' });
  const count = value => new Intl.NumberFormat(localeMap[language], { maximumFractionDigits: 0, numberingSystem: 'latn' }).format(value);

  function applyLanguage(next) {
    language = next;
    try { localStorage.setItem('sayyer-language', language); } catch { /* language remains active for this page */ }
    document.documentElement.lang = language;
    document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.dataset.language = language;
    document.title = t('pageTitle');
    $$('[data-t]').forEach(node => {
      const value = t(node.dataset.t);
      if (node.dataset.tHtml === 'true') node.innerHTML = value;
      else node.textContent = value;
    });
    $$('[data-t-placeholder]').forEach(node => { node.placeholder = t(node.dataset.tPlaceholder); });
    $('#languageToggle').textContent = `${language.toUpperCase()} ⌄`;
    $('#languageToggle').setAttribute('aria-label', t('languageLabel'));
    $('#menuToggle').setAttribute('aria-label', $('#sidebar').classList.contains('open') ? t('closeLabel') : t('menuLabel'));
    $('#todayLabel').textContent = new Intl.DateTimeFormat(localeMap[language], { weekday: 'short', day: 'numeric', month: 'short', numberingSystem: 'latn' }).format(new Date());
    $('#yearLabel').textContent = String(new Date().getFullYear());
    for (const button of $$('[data-language-choice]')) button.classList.toggle('language-active', button.dataset.languageChoice === language);
    renderStores();
  }

  function showToast(message, error = false) {
    clearTimeout(toastTimer);
    toastRegion.replaceChildren();
    const node = document.createElement('div');
    node.className = `toast${error ? ' error' : ''}`;
    node.textContent = message;
    toastRegion.append(node);
    toastTimer = window.setTimeout(() => node.remove(), 4200);
  }

  async function request(path, options = {}) {
    const response = await fetch(path, { credentials: 'same-origin', cache: 'no-store', ...options });
    let payload = {};
    try { payload = await response.json(); } catch { /* return a generic service error below */ }
    return { response, payload };
  }

  function showAuthentication(message = '') {
    csrfToken = '';
    appShell.hidden = true;
    authScreen.hidden = false;
    $('#loginSecret').value = '';
    $('#totpCode').value = '';
    $('#loginError').hidden = !message;
    $('#loginError').textContent = message;
    window.setTimeout(() => $('#loginSecret').focus(), 40);
  }

  function showDashboard() {
    authScreen.hidden = true;
    appShell.hidden = false;
    renderStores();
  }

  function statusLabel(status) {
    const map = { trial: 'statusTrial', active: 'statusActive', expired: 'statusExpired', payment_pending: 'statusPending', suspended: 'statusSuspended', cancelled: 'statusCancelled' };
    return t(map[status] || 'unknownStatus');
  }

  function renderStores() {
    if (!$('#storeRows')) return;
    const body = $('#storeRows');
    body.replaceChildren();
    const query = ($('#storeSearch')?.value || '').trim().toLocaleLowerCase(localeMap[language]);
    const visible = stores.filter(store => {
      const filterMatch = activeFilter === 'all' || store.status === activeFilter || (activeFilter === 'expired' && ['expired', 'cancelled', 'suspended'].includes(store.status));
      const searchMatch = !query || `${store.display_name} ${store.slug}`.toLocaleLowerCase(localeMap[language]).includes(query);
      return filterMatch && searchMatch;
    });
    for (const [index, store] of visible.entries()) {
      const row = document.createElement('tr');
      const storeCell = document.createElement('td');
      storeCell.dataset.label = t('storeColumn');
      const identity = document.createElement('div');
      identity.className = 'store-name';
      const avatar = document.createElement('span');
      avatar.className = `store-avatar tone-${index % 4}`;
      avatar.textContent = [...(store.display_name || store.slug || 'M')][0].toLocaleUpperCase(localeMap[language]);
      const names = document.createElement('span');
      const title = document.createElement('strong');
      title.textContent = store.display_name;
      const subtitle = document.createElement('small');
      subtitle.textContent = store.store_id;
      names.append(title, subtitle);
      identity.append(avatar, names);
      storeCell.append(identity);

      const statusCell = document.createElement('td');
      statusCell.dataset.label = t('statusColumn');
      const badge = document.createElement('span');
      badge.className = `status-badge status-${store.status}`;
      const dot = document.createElement('i');
      const label = document.createElement('span');
      label.textContent = statusLabel(store.status);
      badge.append(dot, label);
      statusCell.append(badge);

      const slugCell = document.createElement('td');
      slugCell.dataset.label = t('slugColumn');
      slugCell.className = 'slug-cell';
      slugCell.textContent = store.slug;
      const trialCell = document.createElement('td');
      trialCell.dataset.label = t('trialEndColumn');
      trialCell.className = 'date-cell';
      const accessEnd = store.subscription_ends_at || store.trial_ends_at;
      trialCell.textContent = accessEnd ? dateFormat().format(new Date(accessEnd)) : '—';
      const shardCell = document.createElement('td');
      shardCell.dataset.label = t('shardColumn');
      shardCell.textContent = store.shard_key || '—';
      const actionCell = document.createElement('td');
      actionCell.dataset.label = t('subscriptionActionColumn');
      const activate = document.createElement('button');
      activate.type = 'button';
      activate.className = 'subscription-action';
      activate.dataset.subscriptionStore = store.store_id;
      activate.disabled = ['suspended', 'cancelled'].includes(store.status);
      activate.textContent = t(store.status === 'active' ? 'extend30' : 'activate30');
      actionCell.append(activate);
      row.append(storeCell, statusCell, slugCell, trialCell, shardCell, actionCell);
      body.append(row);
    }
    const active = stores.filter(store => store.status === 'active').length;
    const trials = stores.filter(store => store.status === 'trial').length;
    const attention = stores.filter(store => ['expired', 'suspended', 'payment_pending'].includes(store.status)).length;
    $('#metricTotal').textContent = count(stores.length);
    $('#metricTrials').textContent = count(trials);
    $('#metricActive').textContent = count(active);
    $('#metricAttention').textContent = count(attention);
    $('#navStoreCount').textContent = count(stores.length);
    $('#resultCount').textContent = `${count(visible.length)} ${t('resultCount')}`;
    $('#emptyState').hidden = visible.length !== 0;
    $('#loadingState').hidden = true;
    if (!stores.length) {
      $('#emptyState strong').textContent = t('emptyTitle');
      $('#emptyState p').textContent = t('emptyCopy');
      $('#emptyAddButton').hidden = false;
    } else if (!visible.length) {
      $('#emptyState strong').textContent = t('noResults');
      $('#emptyState p').textContent = '';
      $('#emptyAddButton').hidden = true;
    }
  }

  async function loadStores() {
    $('#loadingState').hidden = false;
    $('#emptyState').hidden = true;
    try {
      const { response, payload } = await request('/api/admin/stores');
      if (response.status === 401) return showAuthentication(t('sessionExpired'));
      if (!response.ok) throw new Error('store query failed');
      stores = Array.isArray(payload.stores) ? payload.stores : [];
      renderStores();
    } catch {
      $('#loadingState').hidden = true;
      showToast(t('loadFailed'), true);
    }
  }

  async function restoreSession() {
    showAuthentication();
    try {
      const { response, payload } = await request('/api/admin/session');
      if (!response.ok || payload.authenticated !== true) return;
      csrfToken = payload.csrfToken;
      showDashboard();
      await loadStores();
    } catch {
      $('#loginError').hidden = false;
      $('#loginError').textContent = t('authUnavailable');
    }
  }

  $('#loginForm').addEventListener('submit', async event => {
    event.preventDefault();
    const button = event.submitter;
    button.disabled = true;
    $('#loginError').hidden = true;
    try {
      const { response, payload } = await request('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: $('#loginSecret').value, totp: $('#totpCode').value }),
      });
      if (!response.ok) {
        const message = response.status === 429 ? t('tooManyAttempts') : [403, 404, 503].includes(response.status) ? t('authUnavailable') : t('loginFailed');
        $('#loginError').textContent = message;
        $('#loginError').hidden = false;
        $('#loginSecret').value = '';
        $('#totpCode').value = '';
        $('#totpCode').focus();
        return;
      }
      csrfToken = payload.csrfToken;
      $('#loginSecret').value = '';
      $('#totpCode').value = '';
      showDashboard();
      await loadStores();
    } catch {
      $('#loginError').textContent = t('authUnavailable');
      $('#loginError').hidden = false;
    } finally {
      button.disabled = false;
    }
  });

  async function activateSubscription(button) {
    const storeId = button.dataset.subscriptionStore;
    const store = stores.find(item => item.store_id === storeId);
    if (!store || !window.confirm(t('activateConfirm'))) return;
    button.disabled = true;
    try {
      const { response } = await request('/api/admin/subscriptions/activate', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
        body: JSON.stringify({ storeId, idempotencyKey: crypto.randomUUID() }),
      });
      if (response.status === 401) return showAuthentication(t('sessionExpired'));
      if (!response.ok) throw new Error('activation_failed');
      await loadStores();
      showToast(t('activated30'));
    } catch { showToast(t('activationFailed'), true); }
    finally { button.disabled = false; }
  }

  async function logout() {
    try {
      const { response } = await request('/api/admin/logout', { method: 'POST', headers: { 'X-CSRF-Token': csrfToken } });
      if (!response.ok && response.status !== 401) throw new Error('logout failed');
      stores = [];
      showAuthentication();
    } catch {
      showToast(t('genericError'), true);
    }
  }

  function openCreateDialog() {
    $('#createStoreForm').reset();
    $('#createError').hidden = true;
    createDialog.showModal();
    $('#storeName').focus();
  }

  $('#createStoreForm').addEventListener('submit', async event => {
    event.preventDefault();
    const submit = event.submitter;
    submit.disabled = true;
    $('#createError').hidden = true;
    const form = new FormData(event.currentTarget);
    const body = Object.fromEntries(form.entries());
    try {
      const { response, payload } = await request('/api/admin/stores', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
        body: JSON.stringify(body),
      });
      if (response.status === 401) {
        createDialog.close();
        return showAuthentication(t('sessionExpired'));
      }
      if (response.status === 409) throw new Error('slug_taken');
      if (!response.ok) throw new Error('create_failed');
      createDialog.close();
      await loadStores();
      showToast(t('storeCreated'));
    } catch (error) {
      $('#createError').textContent = error.message === 'slug_taken' ? t('slugTaken') : error.message === 'invalid_store_details' ? t('invalidDetails') : t('createFailed');
      $('#createError').hidden = false;
    } finally {
      submit.disabled = false;
    }
  });

  $('#languageToggle').addEventListener('click', () => {
    const languages = ['ar', 'en', 'fr'];
    applyLanguage(languages[(languages.indexOf(language) + 1) % languages.length]);
  });
  $$('[data-language-choice]').forEach(button => button.addEventListener('click', () => applyLanguage(button.dataset.languageChoice)));
  $('#addStoreButton').addEventListener('click', openCreateDialog);
  $('#emptyAddButton').addEventListener('click', openCreateDialog);
  $('#closeCreate').addEventListener('click', () => createDialog.close());
  $('#cancelCreate').addEventListener('click', () => createDialog.close());
  $('#refreshButton').addEventListener('click', loadStores);
  $('#refreshListButton').addEventListener('click', loadStores);
  $('#logoutButton').addEventListener('click', logout);
  $('#storeSearch').addEventListener('input', renderStores);
  $('#storeRows').addEventListener('click', event => {
    const button = event.target.closest('[data-subscription-store]');
    if (button) activateSubscription(button);
  });
  $$('.filter-tab').forEach(button => button.addEventListener('click', () => {
    activeFilter = button.dataset.filter;
    $$('.filter-tab').forEach(tab => tab.classList.toggle('active', tab === button));
    renderStores();
  }));
  $('#menuToggle').addEventListener('click', () => {
    const open = !$('#sidebar').classList.contains('open');
    $('#sidebar').classList.toggle('open', open);
    $('#mobileScrim').hidden = !open;
    $('#menuToggle').setAttribute('aria-expanded', String(open));
    $('#menuToggle').setAttribute('aria-label', open ? t('closeLabel') : t('menuLabel'));
  });
  $('#mobileScrim').addEventListener('click', () => {
    $('#sidebar').classList.remove('open');
    $('#mobileScrim').hidden = true;
    $('#menuToggle').setAttribute('aria-expanded', 'false');
    $('#menuToggle').setAttribute('aria-label', t('menuLabel'));
  });
  createDialog.addEventListener('click', event => { if (event.target === createDialog) createDialog.close(); });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && $('#sidebar').classList.contains('open')) {
      $('#sidebar').classList.remove('open');
      $('#mobileScrim').hidden = true;
    }
  });

  applyLanguage(language);
  restoreSession();
})();
