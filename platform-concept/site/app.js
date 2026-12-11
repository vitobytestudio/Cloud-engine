(() => {
  const copy = {
    ar: {
      brand:'مَدار',platform:'منصة المتاجر',workspace:'مساحة العمل',workspaceName:'الإدارة المركزية',menuMain:'الرئيسية',overview:'نظرة عامة',stores:'المتاجر',subscriptions:'الاشتراكات والدفع',reports:'التقارير',manage:'إدارة المنصة',team:'فريق الإدارة',audit:'سجل النشاط',securityTitle:'مساحة آمنة',securityCopy:'كل تغيير إداري موثّق.',adminName:'مدير المنصة',ownerRole:'المالك',search:'ابحث عن متجر أو مالك…',demoTitle:'تصور واجهة فقط',demoCopy:'بيانات تجريبية — لا يتم حفظ اشتراك أو تغيير بيانات متجر.',eyebrow:'مركز التشغيل · الأحد، ٢٩ نوفمبر ٢٠٢٦',welcome:'مساء الخير، مدير المنصة',introText:'نظرة واضحة على متاجرك واشتراكاتك، من مكان واحد.',export:'تصدير التقرير',addStore:'إضافة متجر',totalStores:'إجمالي المتاجر',vsLastMonth:'مقارنة بالشهر الماضي',activeSubs:'اشتراكات نشطة',ofStores:'من أصل ٢٤ متجراً',runningNormally:'تعمل بشكل طبيعي',awaitingReview:'بانتظار المراجعة',needAction:'تحتاج إجراءك',paymentCheck:'تحقق من الدفع قبل التفعيل',trialsEnding:'تنتهي تجربتهم قريباً',withinDays:'خلال ٣ أيام',sendReminder:'أرسل تذكيراً قبل الانتهاء',attentionLabel:'تحتاج انتباهك',attentionTitle:'٣ متاجر تنتظر التحقق من الدفع',attentionText:'راجع بيانات الدفع أولاً، ثم فعّل الاشتراك من بطاقة المتجر.',reviewPending:'مراجعة المتاجر المعلّقة',trialPulse:'حالة التجارب',trialActivity:'نشاط هذا الأسبوع',newTrials:'تجربة جديدة',sevenDays:'آخر ٧ أيام',upFromLastWeek:'+٣ عن الأسبوع الماضي',storeManagement:'إدارة المتاجر',allStores:'كل المتاجر',allStoresCopy:'تابع حالة التجربة والاشتراك واتخذ الإجراء المناسب.',viewAll:'عرض كل المتاجر',filterAll:'الكل',filterPending:'بانتظار التفعيل',filterTrial:'تجربة مجانية',filterActive:'نشط',filterExpired:'منتهي',searchStore:'ابحث عن متجر…',filters:'تصفية',thStore:'المتجر والمالك',thStatus:'الحالة',thPlan:'نوع الاشتراك',thDate:'تاريخ الانتهاء',thUpdated:'آخر نشاط',thAction:'الإجراء',statusPending:'بانتظار التحقق',planStandard:'الباقة الأساسية',notActivated:'لم يُفعّل بعد',today:'اليوم، ١٠:٤٢',paymentSent:'أرسل معلومات الدفع',review:'مراجعة',statusTrial:'تجربة مجانية',trialPlan:'الفترة التجريبية',days3:'بعد ٣ أيام',yesterday:'أمس، ١٨:٢٠',addedProduct:'أضافت منتجاً',details:'التفاصيل',statusActive:'نشط',dateJan:'٢٩ يناير ٢٠٢٧',days61:'بعد ٦١ يوماً',today2:'اليوم، ٠٩:١٦',recordedSale:'سجّل عملية بيع',statusExpired:'منتهي',dateNov:'٢٦ نوفمبر ٢٠٢٦',expired3:'منذ ٣ أيام',days4:'قبل ٤ أيام',lastLogin:'آخر تسجيل دخول',emptyTitle:'لا توجد متاجر مطابقة',emptyCopy:'جرّب تغيير البحث أو الفلتر.',showingStores:'عرض ٥ من ٢٤ متجراً',footerNote:'— مساحة تشغيل هادئة وواضحة.',allSystems:'جميع الأنظمة تعمل',secureSession:'جلسة آمنة',dialogKicker:'إجراء إداري · نموذج تفاعلي',activateTitle:'مراجعة تفعيل المتجر',activateCopy:'تأكد من بيانات المتجر ومعلومات الدفع قبل تأكيد التفعيل.',awaitingPayment:'بانتظار الدفع',termLabel:'مدة الاشتراك',termDemo:'قيمة تجريبية',termChoose:'اختر مدة — نموذج فقط',term30:'٣٠ يوماً · مثال',term90:'٩٠ يوماً · مثال',term365:'٣٦٥ يوماً · مثال',paymentConfirmTitle:'تحققت من استلام الدفع',paymentConfirmCopy:'لا تعتمد على صورة أو رسالة غير موثوقة وحدها.',paymentRefLabel:'مرجع داخلي (اختياري)',paymentRefPlaceholder:'مثال: رقم وصل التحويل',prototypeWarning:'هذا نموذج للواجهة فقط. التأكيد لا يفعّل اشتراكاً ولا يحفظ بيانات.',cancel:'إلغاء',confirmActivation:'تأكيد تجريبي',toastDemo:'هذا تصور تفاعلي فقط؛ لم يتم حفظ أو تغيير أي بيانات.',toastNoSearch:'أدخل اسم المتجر أو المالك للبحث.',toastFilter:'تم تطبيق الفلتر التجريبي.',toastComing:'هذا القسم ضمن التصور الأولي ولم يُربط بخدمة بعد.',toastExport:'تصدير التقرير غير مفعّل في النموذج.',toastActivation:'نجح التفاعل في النموذج فقط؛ لم يُنشأ اشتراك حقيقي.',toastNeedCheck:'أكد استلام الدفع واختر مدة تجريبية للمتابعة.',dismissDemo:'إخفاء تنبيه النموذج',openMenu:'فتح القائمة',closeMenu:'إغلاق القائمة',notifications:'الإشعارات',language:'تغيير اللغة',previous:'السابق',next:'التالي',none:'—',noStores:'لا توجد متاجر مطابقة',navMain:'التنقل الرئيسي',metrics:'ملخص المنصة',storeFilters:'تصفية المتاجر',close:'إغلاق'
    },
    en: {
      brand:'Madar',platform:'Commerce platform',workspace:'Workspace',workspaceName:'Central operations',menuMain:'MAIN MENU',overview:'Overview',stores:'Stores',subscriptions:'Subscriptions & billing',reports:'Reports',manage:'PLATFORM ADMIN',team:'Admin team',audit:'Activity log',securityTitle:'Protected workspace',securityCopy:'Every admin change is traceable.',adminName:'Platform admin',ownerRole:'Owner',search:'Search stores or owners…',demoTitle:'Interface concept only',demoCopy:'Sample data — no subscription or store data is saved.',eyebrow:'OPERATIONS CENTER · SUNDAY, NOV 29, 2026',welcome:'Good evening, platform admin',introText:'A clear view of your stores and subscriptions, all in one place.',export:'Export report',addStore:'Add a store',totalStores:'Total stores',vsLastMonth:'Compared with last month',activeSubs:'Active subscriptions',ofStores:'of 24 stores',runningNormally:'Running normally',awaitingReview:'Awaiting review',needAction:'Needs your attention',paymentCheck:'Verify payment before activation',trialsEnding:'Trials ending soon',withinDays:'Within 3 days',sendReminder:'Send a reminder before expiry',attentionLabel:'NEEDS ATTENTION',attentionTitle:'3 stores are waiting for payment verification',attentionText:'Review the payment details first, then activate the subscription from the store profile.',reviewPending:'Review pending stores',trialPulse:'TRIAL OVERVIEW',trialActivity:'Activity this week',newTrials:'new trials',sevenDays:'Last 7 days',upFromLastWeek:'+3 from last week',storeManagement:'STORE MANAGEMENT',allStores:'All stores',allStoresCopy:'Track trials and subscriptions, and take the right action.',viewAll:'View all stores',filterAll:'All',filterPending:'Pending activation',filterTrial:'Free trial',filterActive:'Active',filterExpired:'Expired',searchStore:'Search stores…',filters:'Filter',thStore:'STORE & OWNER',thStatus:'STATUS',thPlan:'SUBSCRIPTION',thDate:'EXPIRES',thUpdated:'LAST ACTIVITY',thAction:'ACTION',statusPending:'Payment review',planStandard:'Standard plan',notActivated:'Not activated',today:'Today, 10:42',paymentSent:'Payment details submitted',review:'Review',statusTrial:'Free trial',trialPlan:'Trial period',days3:'In 3 days',yesterday:'Yesterday, 18:20',addedProduct:'Added a product',details:'Details',statusActive:'Active',dateJan:'Jan 29, 2027',days61:'In 61 days',today2:'Today, 09:16',recordedSale:'Recorded a sale',statusExpired:'Expired',dateNov:'Nov 26, 2026',expired3:'3 days ago',days4:'4 days ago',lastLogin:'Last sign-in',emptyTitle:'No matching stores',emptyCopy:'Try changing your search or filter.',showingStores:'Showing 5 of 24 stores',footerNote:'— calm, clear operations.',allSystems:'All systems operational',secureSession:'Secure session',dialogKicker:'ADMIN ACTION · INTERACTIVE MOCKUP',activateTitle:'Review store activation',activateCopy:'Verify the store and payment details before confirming activation.',awaitingPayment:'Payment pending',termLabel:'Subscription term',termDemo:'Sample value',termChoose:'Choose a term — mock only',term30:'30 days · example',term90:'90 days · example',term365:'365 days · example',paymentConfirmTitle:'I verified that payment was received',paymentConfirmCopy:'Do not rely on an unverified screenshot or message alone.',paymentRefLabel:'Internal reference (optional)',paymentRefPlaceholder:'For example, transfer receipt number',prototypeWarning:'UI concept only. Confirming will not activate a subscription or save data.',cancel:'Cancel',confirmActivation:'Confirm demo',toastDemo:'Interactive concept only; no data was saved or changed.',toastNoSearch:'Enter a store or owner name to search.',toastFilter:'Demo filter applied.',toastComing:'This section is part of the concept and is not connected to a service.',toastExport:'Report export is not enabled in this mockup.',toastActivation:'Demo interaction completed; no real subscription was created.',toastNeedCheck:'Confirm payment receipt and choose a sample term to continue.',dismissDemo:'Dismiss concept notice',openMenu:'Open menu',closeMenu:'Close menu',notifications:'Notifications',language:'Change language',previous:'Previous',next:'Next',none:'—',noStores:'No matching stores',navMain:'Main navigation',metrics:'Platform summary',storeFilters:'Filter stores',close:'Close'
    },
    fr: {
      brand:'Madar',platform:'Plateforme e-commerce',workspace:'Espace de travail',workspaceName:'Opérations centrales',menuMain:'MENU PRINCIPAL',overview:'Vue d’ensemble',stores:'Boutiques',subscriptions:'Abonnements et paiements',reports:'Rapports',manage:'ADMINISTRATION',team:'Équipe admin',audit:'Journal d’activité',securityTitle:'Espace protégé',securityCopy:'Chaque action admin est tracée.',adminName:'Administrateur',ownerRole:'Propriétaire',search:'Rechercher une boutique…',demoTitle:'Maquette d’interface uniquement',demoCopy:'Données fictives — aucun abonnement ni aucune donnée n’est enregistré.',eyebrow:'CENTRE DES OPÉRATIONS · DIMANCHE 29 NOV. 2026',welcome:'Bonsoir, administrateur',introText:'Une vue claire de vos boutiques et abonnements, au même endroit.',export:'Exporter le rapport',addStore:'Ajouter une boutique',totalStores:'Total des boutiques',vsLastMonth:'Par rapport au mois dernier',activeSubs:'Abonnements actifs',ofStores:'sur 24 boutiques',runningNormally:'Fonctionnement normal',awaitingReview:'À vérifier',needAction:'Action requise',paymentCheck:'Vérifiez le paiement avant l’activation',trialsEnding:'Essais bientôt terminés',withinDays:'Sous 3 jours',sendReminder:'Rappelez avant l’expiration',attentionLabel:'À VÉRIFIER',attentionTitle:'3 boutiques attendent la vérification du paiement',attentionText:'Vérifiez les informations de paiement avant d’activer l’abonnement.',reviewPending:'Examiner les boutiques en attente',trialPulse:'APERÇU DES ESSAIS',trialActivity:'Activité cette semaine',newTrials:'nouveaux essais',sevenDays:'7 derniers jours',upFromLastWeek:'+3 par rapport à la semaine passée',storeManagement:'GESTION DES BOUTIQUES',allStores:'Toutes les boutiques',allStoresCopy:'Suivez les essais et abonnements, puis choisissez la bonne action.',viewAll:'Voir toutes les boutiques',filterAll:'Toutes',filterPending:'Activation en attente',filterTrial:'Essai gratuit',filterActive:'Actif',filterExpired:'Expiré',searchStore:'Rechercher une boutique…',filters:'Filtrer',thStore:'BOUTIQUE ET PROPRIÉTAIRE',thStatus:'STATUT',thPlan:'ABONNEMENT',thDate:'EXPIRATION',thUpdated:'DERNIÈRE ACTIVITÉ',thAction:'ACTION',statusPending:'Paiement à vérifier',planStandard:'Offre standard',notActivated:'Pas encore activée',today:'Aujourd’hui, 10:42',paymentSent:'Informations de paiement envoyées',review:'Vérifier',statusTrial:'Essai gratuit',trialPlan:'Période d’essai',days3:'Dans 3 jours',yesterday:'Hier, 18:20',addedProduct:'A ajouté un produit',details:'Détails',statusActive:'Actif',dateJan:'29 janv. 2027',days61:'Dans 61 jours',today2:'Aujourd’hui, 09:16',recordedSale:'Vente enregistrée',statusExpired:'Expiré',dateNov:'26 nov. 2026',expired3:'Il y a 3 jours',days4:'Il y a 4 jours',lastLogin:'Dernière connexion',emptyTitle:'Aucune boutique trouvée',emptyCopy:'Modifiez la recherche ou le filtre.',showingStores:'5 boutiques sur 24',footerNote:'— des opérations calmes et claires.',allSystems:'Tous les systèmes fonctionnent',secureSession:'Session sécurisée',dialogKicker:'ACTION ADMIN · MAQUETTE INTERACTIVE',activateTitle:'Vérifier l’activation',activateCopy:'Vérifiez la boutique et le paiement avant de confirmer.',awaitingPayment:'Paiement en attente',termLabel:'Durée de l’abonnement',termDemo:'Valeur fictive',termChoose:'Choisir une durée — maquette',term30:'30 jours · exemple',term90:'90 jours · exemple',term365:'365 jours · exemple',paymentConfirmTitle:'J’ai vérifié la réception du paiement',paymentConfirmCopy:'Ne vous fiez pas uniquement à une capture ou à un message non vérifié.',paymentRefLabel:'Référence interne (facultatif)',paymentRefPlaceholder:'Ex. numéro du reçu de virement',prototypeWarning:'Maquette uniquement. La confirmation ne crée aucun abonnement et ne sauvegarde rien.',cancel:'Annuler',confirmActivation:'Confirmer la démo',toastDemo:'Maquette interactive : aucune donnée n’a été enregistrée ni modifiée.',toastNoSearch:'Saisissez le nom d’une boutique ou d’un propriétaire.',toastFilter:'Filtre de démonstration appliqué.',toastComing:'Cette section est prévue dans le concept, sans service connecté.',toastExport:'L’export du rapport n’est pas activé dans cette maquette.',toastActivation:'Interaction de démonstration terminée ; aucun abonnement réel créé.',toastNeedCheck:'Confirmez le paiement et choisissez une durée fictive.',dismissDemo:'Masquer l’avis de maquette',openMenu:'Ouvrir le menu',closeMenu:'Fermer le menu',notifications:'Notifications',language:'Changer de langue',previous:'Précédent',next:'Suivant',none:'—',noStores:'Aucune boutique trouvée',navMain:'Navigation principale',metrics:'Résumé de la plateforme',storeFilters:'Filtrer les boutiques',close:'Fermer'
    }
  };
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  let language = 'ar';
  let activeFilter = 'all';
  const dialog = $('#storeDialog');
  const toastRegion = $('#toastRegion');

  function t(key) { return copy[language][key] || copy.ar[key] || key; }
  function applyLanguage(next) {
    language = next;
    document.documentElement.lang = language;
    document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.dataset.language = language;
    $$('[data-i18n]').forEach(node => {
      const value = copy[language][node.dataset.i18n];
      if (value !== undefined) {
        const decoration = node.querySelector('.wave');
        if (decoration) { node.textContent = ''; node.append(document.createTextNode(`${value} `), decoration); }
        else node.textContent = value;
      }
    });
    $$('[data-i18n-placeholder]').forEach(node => {
      const value = copy[language][node.dataset.i18nPlaceholder];
      if (value !== undefined) node.placeholder = value;
    });
    $$('[data-i18n-aria-label]').forEach(node => {
      const value = copy[language][node.dataset.i18nAriaLabel];
      if (value !== undefined) node.setAttribute('aria-label', value);
    });
    const mobileLabels = ['', 'thStatus', 'thPlan', 'thDate', 'thUpdated', ''];
    $$('#storeRows tr').forEach(row => [...row.cells].forEach((cell, index) => {
      const key = mobileLabels[index];
      if (key) cell.dataset.label = copy[language][key];
    }));
    $('#languageButton').innerHTML = `${language.toUpperCase()} <span>⌄</span>`;
    $('#languageButton').setAttribute('aria-label', t('language'));
    $('#notificationButton').setAttribute('aria-label', t('notifications'));
    $('#mobileMenu').setAttribute('aria-label', $('#sidebar').classList.contains('open') ? t('closeMenu') : t('openMenu'));
    $('#dismissDemo').setAttribute('aria-label', t('dismissDemo'));
    $$('[aria-label="السابق"]').forEach(node => node.setAttribute('aria-label', t('previous')));
    $$('[aria-label="التالي"]').forEach(node => node.setAttribute('aria-label', t('next')));
    document.title = language === 'ar' ? 'منصة المتاجر · لوحة الإدارة' : language === 'fr' ? 'Plateforme · Administration' : 'Commerce platform · Admin';
    const arrows = language === 'ar' ? '←' : '→';
    $$('.row-action b,.attention-link b,.text-action b,.dialog-confirm b').forEach(node => node.textContent = arrows);
    applyFilters();
  }
  function showToast(message, warning = false) {
    const toast = document.createElement('div');
    toast.className = `toast${warning ? ' warning' : ''}`;
    toast.textContent = message;
    toastRegion.append(toast);
    window.setTimeout(() => toast.remove(), 3600);
  }
  function applyFilters() {
    const query = ($('#storeSearch').value || '').trim().toLocaleLowerCase(language === 'ar' ? 'ar' : language === 'fr' ? 'fr' : 'en');
    const rows = $$('#storeRows tr');
    let visible = 0;
    rows.forEach(row => {
      const searchable = `${row.dataset.name || ''} ${row.textContent}`.toLocaleLowerCase(language === 'ar' ? 'ar' : language === 'fr' ? 'fr' : 'en');
      const matchFilter = activeFilter === 'all' || row.dataset.status === activeFilter;
      const matchSearch = !query || searchable.includes(query);
      row.hidden = !(matchFilter && matchSearch);
      if (!row.hidden) visible++;
    });
    $('#emptyTable').hidden = visible !== 0;
  }
  function setFilter(filter) {
    activeFilter = filter;
    $$('.filter-tab').forEach(button => {
      const selected = button.dataset.filter === filter;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-selected', String(selected));
    });
    applyFilters();
    $('#stores').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  function openActivation(button) {
    $('#dialogStoreName').textContent = button.dataset.store || '';
    $('#dialogStoreOwner').textContent = button.dataset.owner || '';
    $('#dialogAvatar').textContent = [...(button.dataset.store || 'م')][0];
    $('#termSelect').value = '';
    $('#paymentCheck').checked = false;
    $('#paymentNote').value = '';
    $('#confirmActivation').disabled = true;
    dialog.showModal();
  }
  function closeSidebar() {
    $('#sidebar').classList.remove('open');
    $('#sidebarScrim').hidden = true;
    $('#mobileMenu').setAttribute('aria-expanded', 'false');
    $('#mobileMenu').setAttribute('aria-label', t('openMenu'));
  }

  $('#languageButton').addEventListener('click', () => {
    const languages = ['ar', 'en', 'fr'];
    applyLanguage(languages[(languages.indexOf(language) + 1) % languages.length]);
  });
  $('#mobileMenu').addEventListener('click', () => {
    const open = !$('#sidebar').classList.contains('open');
    $('#sidebar').classList.toggle('open', open);
    $('#sidebarScrim').hidden = !open;
    $('#mobileMenu').setAttribute('aria-expanded', String(open));
    $('#mobileMenu').setAttribute('aria-label', open ? t('closeMenu') : t('openMenu'));
  });
  $('#sidebarScrim').addEventListener('click', closeSidebar);
  $$('.nav-link').forEach(link => link.addEventListener('click', event => {
    event.preventDefault();
    closeSidebar();
    if (link.dataset.nav === 'stores') setFilter('all');
    else if (link.dataset.nav === 'overview') window.scrollTo({ top: 0, behavior: 'smooth' });
    else showToast(t('toastComing'));
  }));
  $$('.filter-tab').forEach(button => button.addEventListener('click', () => setFilter(button.dataset.filter)));
  $$('[data-filter-jump]').forEach(button => button.addEventListener('click', () => setFilter(button.dataset.filterJump)));
  $('#storeSearch').addEventListener('input', applyFilters);
  $('#globalSearch').addEventListener('input', event => {
    $('#storeSearch').value = event.target.value;
    applyFilters();
    if (event.target.value) $('#stores').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  $('#globalSearch').addEventListener('keydown', event => {
    if (event.key === 'Enter') { $('#storeSearch').focus(); $('#stores').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  });
  window.addEventListener('keydown', event => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      $('#globalSearch').focus();
      if (matchMedia('(max-width: 760px)').matches) $('#storeSearch').focus();
    }
  });
  $('#filterButton').addEventListener('click', event => {
    const button = event.currentTarget;
    const enabled = button.classList.toggle('has-value');
    setFilter(enabled ? 'pending' : 'all');
    showToast(t('toastFilter'));
  });
  $('#allStoresButton').addEventListener('click', () => setFilter('all'));
  $('#addStoreButton').addEventListener('click', () => showToast(t('toastComing')));
  $('#exportButton').addEventListener('click', () => showToast(t('toastExport')));
  $('#notificationButton').addEventListener('click', () => showToast(t('toastDemo')));
  $('#profileButton').addEventListener('click', () => showToast(t('toastDemo')));
  $('#topProfileButton').addEventListener('click', () => showToast(t('toastDemo')));
  $('#dismissDemo').addEventListener('click', () => $('.demo-notice').remove());

  $$('#storeRows [data-action]').forEach(button => button.addEventListener('click', () => openActivation(button)));
  $('#paymentCheck').addEventListener('change', () => { $('#confirmActivation').disabled = !($('#paymentCheck').checked && $('#termSelect').value); });
  $('#termSelect').addEventListener('change', () => { $('#confirmActivation').disabled = !($('#paymentCheck').checked && $('#termSelect').value); });
  $('#cancelActivation').addEventListener('click', () => dialog.close());
  $('#confirmActivation').addEventListener('click', () => {
    if (!$('#paymentCheck').checked || !$('#termSelect').value) return showToast(t('toastNeedCheck'), true);
    dialog.close();
    showToast(t('toastActivation'));
  });
  dialog.addEventListener('click', event => {
    if (event.target === dialog) dialog.close();
  });

  applyLanguage('ar');
})();
