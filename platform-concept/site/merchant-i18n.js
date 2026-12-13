(() => {
  const messages = {
    'مساحة التاجر — سير': ['Merchant workspace — Sayyer', 'Espace commerçant — Sayyer'],
    'مساحة خاصة ومشفّرة': ['Private, encrypted workspace', 'Espace privé et chiffré'],
    'مرحباً بعودتك': ['Welcome back', 'Ravi de vous revoir'],
    'سجّل الدخول لإدارة نشاطك التجاري.': ['Sign in to manage your business.', 'Connectez-vous pour gérer votre activité.'],
    'كلمة المرور': ['Password', 'Mot de passe'],
    'دخول آمن': ['Secure sign in', 'Connexion sécurisée'],
    'هذه المساحة خاصة بالتاجر. رابط المتجر وحده لا يمنح الدخول.': ['This workspace is private. The store link alone does not grant access.', 'Cet espace est privé. Le lien de la boutique ne suffit pas pour y accéder.'],
    'إنشاء مساحة تجارية وتجربة مجانية': ['Create a business workspace and start a free trial', 'Créer un espace professionnel et démarrer un essai gratuit'],
    'مساحة التاجر · وصول موقوف': ['Merchant workspace · Access paused', 'Espace commerçant · Accès suspendu'],
    'انتهت فترة الوصول': ['Access period ended', 'La période d’accès a expiré'],
    'لوحتك وبيانات نشاطك محمية وموقوفة حتى تأكيد الدفع وتفعيل الاشتراك من إدارة سير.': ['Your dashboard and business data are protected and paused until Sayyer confirms payment and activates your subscription.', 'Votre tableau de bord et vos données sont protégés et suspendus jusqu’à la confirmation du paiement et l’activation de votre abonnement par Sayyer.'],
    'اشتراك شهري': ['Monthly subscription', 'Abonnement mensuel'],
    '30 يوماً': ['30 days', '30 jours'],
    'الدفع والتواصل عبر واتساب': ['Pay and contact us on WhatsApp', 'Payer et nous contacter sur WhatsApp'],
    'بعد إرسال الدفع عبر واتساب، اضغط الزر أدناه لإشعار الإدارة. لن تُفتح اللوحة حتى نتحقق من الدفع ونفعّل الاشتراك يدوياً.': ['After sending payment via WhatsApp, use the button below to notify the team. Your dashboard stays locked until the payment is verified and access is activated.', 'Après avoir envoyé le paiement par WhatsApp, utilisez le bouton ci-dessous pour prévenir l’équipe. Le tableau de bord restera verrouillé jusqu’à la vérification du paiement et à l’activation de l’accès.'],
    'أرسلت الدفع · أشعر الإدارة': ['I sent the payment · Notify the team', 'Paiement envoyé · Prévenir l’équipe'],
    'تم إشعار الإدارة. ستبقى اللوحة مقفلة إلى أن يتم التفعيل.': ['The team has been notified. Your dashboard remains locked until access is activated.', 'L’équipe a été prévenue. Votre tableau de bord restera verrouillé jusqu’à l’activation.'],
    'تحقق من تفعيل الاشتراك': ['Check subscription status', 'Vérifier l’activation de l’abonnement'],
    'تسجيل الخروج': ['Sign out', 'Se déconnecter'],
    'مساحة النشاط': ['Business workspace', 'Espace professionnel'],
    'نشاطك التجاري': ['Your business', 'Votre activité'],
    'القائمة الرئيسية': ['Main menu', 'Menu principal'],
    'نظرة عامة': ['Overview', 'Vue d’ensemble'],
    'اكتمل التنفيذ بعد موافقتك. تم تحديث بيانات النشاط.': ['Completed with your approval. Business data has been updated.', 'Opération réalisée avec votre accord. Les données de l’activité ont été mises à jour.'],
    'انتهت فترة الوصول. تم قفل لوحة نشاطك وبياناتها بالكامل حتى نتأكد من الدفع ونفعّل الاشتراك يدوياً.': ['Your access period ended. The dashboard and business data are locked until payment is verified and the subscription is activated.', 'Votre période d’accès est terminée. Le tableau de bord et les données sont verrouillés jusqu’à la vérification du paiement et l’activation de l’abonnement.'],
    'بعض المنتجات في الفاتورة لا تملك سعر جملة. أزلها أو حدّد سعر الجملة من صفحة المنتجات.': ['Some invoice items have no wholesale price. Remove them or set a wholesale price on the Products page.', 'Certains articles n’ont pas de prix de gros. Retirez-les ou définissez leur prix dans la page Produits.'],
    'سعر البيع غير محدد لهذا المنتج.': ['No sale price is set for this product.', 'Aucun prix de vente n’est défini pour ce produit.'],
    'منتصف الليل': ['midnight', 'minuit'],
    'وحدة': ['unit', 'unité'],
    'وحدة)': ['units)', 'unités)'],
    'كمية': ['Quantity', 'Quantité'],
    'نوع العملية': ['Transaction type', 'Type d’opération'],
    'رابط مساحة النشاط غير صالح.': ['The business workspace link is invalid.', 'Le lien de l’espace professionnel est invalide.'],
    'مورد غير محدد': ['Unspecified supplier', 'Fournisseur non précisé'],
    '—': ['—', '—'],
    'تسجيل عملية': ['Record a transaction', 'Enregistrer une opération'],
    'تسجيل عملية بيع': ['Record sale', 'Enregistrer la vente'],
    'تسجيل عملية شراء': ['Record purchase', 'Enregistrer l’achat'],
    'تعديل': ['Edit', 'Modifier'],
    'تعديل المخزون': ['Adjust stock', 'Ajuster le stock'],
    'حذف الصنف': ['Remove item', 'Supprimer l’article'],
    'تكلفة الشراء بالدينار': ['Purchase cost (DZD)', 'Coût d’achat (DZD)'],
    'كمية الشراء': ['Purchase quantity', 'Quantité achetée'],
    'تمت مراجعة سؤالك.': ['Your question has been reviewed.', 'Votre question a été examinée.'],
    'تمت مراجعة طلبك.': ['Your request has been reviewed.', 'Votre demande a été examinée.'],
    'وكيل سير يُعِدّ الرد': ['Sayyer assistant is preparing a response', 'L’assistant Sayyer prépare une réponse'],
    'نفد المخزون': ['Out of stock', 'Rupture de stock'],
    'مورد': ['Supplier', 'Fournisseur'],
    'منتج': ['Product', 'Produit'],
    'مساحة التاجر': ['Merchant workspace', 'Espace commerçant'],
    'أرشفة': ['Archive', 'Archiver'],
    'مراجعة النشاط': ['Review business changes', 'Vérifier les changements'],
    'أسود وبرتقالي': ['Black and orange', 'Noir et orange'],
    'أخضر وأبيض': ['Green and white', 'Vert et blanc'],
    'بدون معرّف': ['No SKU', 'Sans référence'],
    'منخفض': ['Low', 'Faible'],
    'شراء': ['Purchase', 'Achat'],
    'بيع': ['Sale', 'Vente'],
    'سجل العمليات': ['Transaction history', 'Historique des opérations'],
    'سجل المبيعات': ['Sales history', 'Historique des ventes'],
    'تُخصم الكمية المباعة تلقائياً من المخزون. راجع مبيعاتك المسجلة هنا.': ['Sold quantities are automatically deducted from inventory. Review your recorded sales here.', 'Les quantités vendues sont automatiquement déduites du stock. Consultez ici les ventes enregistrées.'],
    'تُضاف الكميات المشتراة تلقائياً إلى المخزون عند تسجيل فاتورة الشراء.': ['Purchased quantities are automatically added to inventory when a purchase invoice is recorded.', 'Les quantités achetées sont automatiquement ajoutées au stock lors de l’enregistrement d’une facture d’achat.'],
    'رقم البيع': ['Sale ID', 'N° de vente'],
    'ستظهر عمليات البيع هنا عند تسجيلها.': ['Sales will appear here once recorded.', 'Les ventes apparaîtront ici une fois enregistrées.'],
    'المشتريات': ['Purchases', 'Achats'],
    'والمخزون': ['& inventory', '& stock'],
    'المنتج والكمية': ['Product and quantity', 'Produit et quantité'],
    'التاريخ والوقت (الجزائر)': ['Date and time (Algeria)', 'Date et heure (Algérie)'],
    'توقيت الجزائر': ['Algiers time', 'Heure d’Alger'],
    'نشاطك': ['Your business', 'Votre activité'],
    'أداء': ['Business', 'Performance'],
    'النشاط': ['performance', 'de l’activité'],
    'لكل عملية بيع': ['Per sale', 'Par vente'],
    'رسم بياني للمبيعات': ['Sales chart', 'Graphique des ventes'],
    'تكلفة الوحدة': ['Unit cost', 'Coût unitaire'],
    'اختياري': ['Optional', 'Facultatif'],
    '+ فاتورة شراء': ['+ Purchase invoice', '+ Facture d’achat'],
    'جارٍ تحميل بيانات نشاطك…': ['Loading your business data…', 'Chargement des données de votre activité…'],
    'متاح الآن': ['Available now', 'Disponible maintenant'],
    'متاح اليوم': ['Available today', 'Disponible aujourd’hui'],
    'محادثة وكيل سير': ['Sayyer assistant conversation', 'Conversation avec l’assistant Sayyer'],
    'صوتك يُفرّغ لمعالجته ولا يُحفظ كتسجيل.': ['Your audio is transcribed for processing and is not saved as a recording.', 'Votre audio est transcrit pour traitement et n’est pas conservé comme enregistrement.'],
    'كل تجارتك.': ['Your whole business.', 'Toute votre activité.'],
    'في مكان واحد.': ['In one place.', 'En un seul endroit.'],
    '0 دج': ['DZD 0', '0 DZD'],
    'المنتج': ['Product', 'Produit'],
    'المتجر': ['Store', 'Boutique'],
    'العربية': ['Arabic', 'Arabe'],
    'التقارير والتحليلات': ['Reports & analytics', 'Rapports et analyses'],
    'المنتجات والأسعار': ['Products & pricing', 'Produits et tarifs'],
    'المشتريات والمخزون': ['Purchases & inventory', 'Achats et stock'],
    'وكيل سير': ['Sayyer assistant', 'Assistant Sayyer'],
    'جلسة محمية': ['Protected session', 'Session protégée'],
    'بيانات نشاطك معزولة': ['Your business data is isolated', 'Vos données sont isolées'],
    'تجربة سير': ['Sayyer trial', 'Essai Sayyer'],
    'صباح الخير،': ['Good morning,', 'Bonjour,'],
    'أهلاً بك': ['Welcome', 'Bienvenue'],
    'إليك نظرة سريعة على نشاطك ومخزونك.': ['Here is a quick look at your business and inventory.', 'Voici un aperçu de votre activité et de votre stock.'],
    '+ إضافة منتج': ['+ Add product', '+ Ajouter un produit'],
    'إضافة منتج': ['Add product', 'Ajouter un produit'],
    'المنتجات النشطة': ['Active products', 'Produits actifs'],
    'في مساحة نشاطك': ['In your workspace', 'Dans votre espace'],
    'الوحدات بالمخزون': ['Units in stock', 'Unités en stock'],
    'إجمالي الكميات المتاحة': ['Total available quantity', 'Quantité totale disponible'],
    'تنبيهات المخزون': ['Stock alerts', 'Alertes de stock'],
    'منتجات تحتاج مراجعة': ['Products needing attention', 'Produits à vérifier'],
    'عمليات البيع': ['Sales', 'Ventes'],
    'سجل عملياتك': ['Your transaction history', 'Votre historique des opérations'],
    'المخزون': ['Inventory', 'Stock'],
    'منتجاتك الأخيرة': ['Recent products', 'Produits récents'],
    'عرض الكل': ['View all', 'Tout afficher'],
    'مخزون أوضح. قرارات أهدأ. والوكيل قريب منك.': ['Clearer inventory. Better decisions. Your assistant is close at hand.', 'Un stock plus clair. De meilleures décisions. Votre assistant à portée de main.'],
    'اسأل وكيلك.': ['Ask your assistant.', 'Interrogez votre assistant.'],
    'وتابع تجارتك.': ['And keep your business moving.', 'Et faites avancer votre activité.'],
    'اكتب سؤالك أو أرسل رسالة صوتية بالدارجة أو العربية أو الفرنسية.': ['Ask a question or send a voice note in Algerian Arabic, Arabic, or French.', 'Posez une question ou envoyez un message vocal en darija, en arabe ou en français.'],
    'افتح الوكيل': ['Open assistant', 'Ouvrir l’assistant'],
    'مساحة تجارتك': ['Your business workspace', 'Votre espace professionnel'],
    'عملية جديدة': ['New transaction', 'Nouvelle opération'],
    'اختر نوع العملية والمنتجات والكميات والأسعار كما ذكرها التاجر.': ['Choose the transaction type, products, quantities, and prices.', 'Choisissez le type d’opération, les produits, les quantités et les prix.'],
    'اسم المورّد': ['Supplier name', 'Nom du fournisseur'],
    'تاريخ ووقت العملية': ['Transaction date and time', 'Date et heure de l’opération'],
    'تفاصيل العملية': ['Transaction details', 'Détails de l’opération'],
    'المنتجات والكميات': ['Products and quantities', 'Produits et quantités'],
    '+ إضافة صنف': ['+ Add item', '+ Ajouter un article'],
    'الإجمالي': ['Total', 'Total'],
    'راجع التفاصيل قبل الحفظ. ستُحدّث أرصدة المخزون بعد تسجيل العملية.': ['Review the details before saving. Inventory levels update when the transaction is recorded.', 'Vérifiez les détails avant l’enregistrement. Le stock sera mis à jour après validation.'],
    'مراجعة وتسجيل العملية': ['Review and record transaction', 'Vérifier et enregistrer'],
    'إدارة المخزون': ['Inventory management', 'Gestion du stock'],
    'المنتجات': ['Products', 'Produits'],
    'والأسعار': ['& pricing', 'et tarifs'],
    'أضف المنتجات وعدّل أسعارها أو أرشفها مع الاحتفاظ بسجلها التاريخي.': ['Add products, update prices, or archive them while keeping their history.', 'Ajoutez des produits, modifiez leurs prix ou archivez-les tout en conservant leur historique.'],
    'الوصف': ['Description', 'Description'],
    'المعرّف': ['SKU', 'Référence'],
    'الوحدة': ['Unit', 'Unité'],
    'سعر البيع': ['Retail price', 'Prix de vente'],
    'سعر الجملة': ['Wholesale price', 'Prix de gros'],
    'تكلفة الشراء': ['Purchase cost', 'Coût d’achat'],
    'الحالة': ['Status', 'Statut'],
    'إجراءات': ['Actions', 'Actions'],
    'المبيعات': ['Sales', 'Ventes'],
    'والمشتريات': ['& purchases', 'et achats'],
    'راجع العمليات المسجلة وألغِ السجل المحدد بعد مراجعة تأكيد الإجراء.': ['Review recorded transactions. You can cancel a selected record after confirming.', 'Consultez les opérations enregistrées. Vous pouvez annuler une opération après confirmation.'],
    '+ تسجيل عملية': ['+ Record transaction', '+ Enregistrer une opération'],
    'رقم العملية': ['Transaction ID', 'N° d’opération'],
    'الإجراء': ['Action', 'Action'],
    'ستظهر العمليات هنا عند تسجيلها.': ['Transactions will appear here once recorded.', 'Les opérations enregistrées apparaîtront ici.'],
    'تقارير وتحليلات': ['Reports & analytics', 'Rapports et analyses'],
    'ملخص يعتمد على العمليات المسجلة في مساحة نشاطك.': ['A summary based on transactions recorded in your workspace.', 'Un récapitulatif basé sur les opérations enregistrées dans votre espace.'],
    'إجمالي المبيعات': ['Sales total', 'Total des ventes'],
    'إجمالي المشتريات': ['Purchases total', 'Total des achats'],
    'متوسط البيع': ['Average sale', 'Vente moyenne'],
    'العمليات المكتملة': ['Completed transactions', 'Opérations terminées'],
    'تطور المبيعات': ['Sales over time', 'Évolution des ventes'],
    'ستظهر الرسوم هنا بعد تسجيل أول عملية بيع.': ['Charts will appear after your first sale.', 'Les graphiques apparaîtront après votre première vente.'],
    'أضف منتجات لعرض أرصدة المخزون هنا.': ['Add products to see inventory levels here.', 'Ajoutez des produits pour afficher les niveaux de stock.'],
    'آخر العمليات حسب التاريخ': ['Recent transactions by date', 'Dernières opérations par date'],
    'سجل المشتريات': ['Purchase history', 'Historique des achats'],
    'الفواتير المستلمة': ['Received purchases', 'Achats réceptionnés'],
    'الفواتير': ['Invoices', 'Factures'],
    'لا توجد فواتير شراء مسجلة.': ['No purchase invoices recorded.', 'Aucune facture d’achat enregistrée.'],
    'مخزون المنتجات': ['Product stock', 'Stock des produits'],
    'تابع الكميات المسجلة والفواتير الواردة.': ['Track recorded quantities and incoming invoices.', 'Suivez les quantités enregistrées et les factures reçues.'],
    'الرصيد الحالي': ['Current stock', 'Stock actuel'],
    'رصيد': ['Stock', 'Stock'],
    'لغة لوحة التاجر': ['Dashboard language', 'Langue du tableau de bord'],
    'النوع': ['Type', 'Type'],
    'المورّد': ['Supplier', 'Fournisseur'],
    'مكتملة': ['Completed', 'Terminée'],
    'مستلمة': ['Received', 'Reçue'],
    'ملغاة': ['Cancelled', 'Annulée'],
    'متوفر': ['In stock', 'En stock'],
    'نشط': ['Active', 'Actif'],
    'المتاح': ['Available', 'Disponible'],
    'مركز الذكاء التجاري': ['Business intelligence hub', 'Espace d’intelligence commerciale'],
    'وكيل سير ينجز معك': ['Sayyer assistant works with you', 'L’assistant Sayyer agit avec vous'],
    'ينجز معك': ['Works with you', 'Agit avec vous'],
    'اطلب ما تريد بلغتك. راجع كل تغيير قبل اعتماده، ثم شاهد أثره مباشرة في سجلات نشاطك.': ['Ask in your language. Review every change before approving it, then see the result in your business records.', 'Faites votre demande dans votre langue. Vérifiez chaque changement avant de l’approuver, puis consultez son effet dans vos registres.'],
    'متصل وجاهز': ['Online and ready', 'En ligne et prêt'],
    'محادثة جديدة': ['New conversation', 'Nouvelle conversation'],
    'مساعد النشاط': ['Business assistant', 'Assistant professionnel'],
    'جاهز لمساعدتك': ['Ready to help', 'Prêt à vous aider'],
    'لا تغيير دون موافقتك': ['No changes without your approval', 'Aucun changement sans votre accord'],
    'الحد اليومي 250 رسالة': ['Daily limit: 250 messages', 'Limite quotidienne : 250 messages'],
    'ابدأ من هنا': ['Start here', 'Commencez ici'],
    'ماذا تريد أن تنجز اليوم؟': ['What would you like to get done today?', 'Que souhaitez-vous accomplir aujourd’hui ?'],
    'أفهم طلبك، أجهز التفاصيل للمراجعة، ثم أنفّذ التغيير بعد موافقتك فقط.': ['I understand your request, prepare it for review, and make the change only after you approve.', 'Je comprends votre demande, prépare les détails à vérifier, puis n’effectue le changement qu’après votre accord.'],
    'اقتراحات للبدء': ['Try one of these', 'Suggestions pour commencer'],
    'سجّل شراء منتج جديد': ['Record a purchase for a new product', 'Enregistrer l’achat d’un nouveau produit'],
    'ما المنتجات منخفضة المخزون؟': ['Which products are low in stock?', 'Quels produits sont en rupture bientôt ?'],
    'لخّص نشاط اليوم': ['Summarize today’s activity', 'Résumer l’activité du jour'],
    'عدّل سعر منتج': ['Update a product price', 'Modifier le prix d’un produit'],
    'اكتب طلبك هنا… مثال: سجّل شراء 500 جينز بسعر الوحدة 2000 دج': ['Type a request… e.g. record a purchase of 500 jeans at 2,000 DZD each', 'Écrivez votre demande… ex. enregistrer l’achat de 500 jeans à 2 000 DZD l’unité'],
    'Enter للإرسال · Shift + Enter لسطر جديد': ['Enter to send · Shift + Enter for a new line', 'Entrée pour envoyer · Maj + Entrée pour un saut de ligne'],
    'إرسال': ['Send', 'Envoyer'],
    'طريقة العمل': ['How it works', 'Comment ça marche'],
    'واضح وآمن، من الطلب إلى التنفيذ': ['Clear and safe, from request to completion', 'Clair et sûr, de la demande à la réalisation'],
    'اكتب بلغتك': ['Ask in your language', 'Écrivez dans votre langue'],
    'العربية، الدارجة أو الفرنسية.': ['Arabic, Algerian Arabic, or French.', 'Arabe, darija ou français.'],
    'راجع التفاصيل': ['Review the details', 'Vérifiez les détails'],
    'الكمية والأسعار والأثر على المخزون.': ['Quantities, prices, and inventory impact.', 'Quantités, prix et effet sur le stock.'],
    'وافق لتسجيلها': ['Approve to record it', 'Approuvez pour enregistrer'],
    'يظهر التأكيد والسجل بعد نجاح الحفظ.': ['Confirmation and a record appear after saving succeeds.', 'La confirmation et le registre apparaissent après l’enregistrement.'],
    'ماذا يمكنه إنجاز؟': ['What can it do?', 'Que peut-il faire ?'],
    'المخزون والمنتجات': ['Inventory & products', 'Stock et produits'],
    'إضافة، تعديل، شراء ومراجعة الأرصدة.': ['Add, edit, purchase, and review stock levels.', 'Ajouter, modifier, acheter et vérifier les stocks.'],
    'المبيعات والتقارير': ['Sales & reports', 'Ventes et rapports'],
    'تسجيل العمليات وتحليل نشاط المتجر.': ['Record transactions and analyze store activity.', 'Enregistrer les opérations et analyser l’activité.'],
    'لا يغيّر كلمة المرور أو إعدادات الأمان، ولا يسجّل عملية من دون موافقتك.': ['It cannot change passwords or security settings, and never records a transaction without your approval.', 'Il ne peut pas modifier les mots de passe ni les paramètres de sécurité, et n’enregistre jamais d’opération sans votre accord.'],
    'إعدادات الأمان المتقدمة خارج صلاحية الوكيل.': ['Advanced security settings are outside the assistant’s permissions.', 'Les paramètres de sécurité avancés ne relèvent pas des autorisations de l’assistant.'],
    '©': ['©', '©'],
    'نقطة بيع سريعة': ['Quick point of sale', 'Caisse rapide'],
    'سجّل البيع': ['Record a sale', 'Enregistrer une vente'],
    'بلمسة': ['in a tap', 'en un geste'],
    'اختر نوع السعر، اضغط المنتج، ثم زِد أو أنقص الكمية. لا حاجة لكتابة تفاصيل البيع.': ['Choose retail or wholesale, tap a product, then adjust the quantity. No need to type sale details.', 'Choisissez le prix de détail ou de gros, touchez un produit puis ajustez la quantité. Aucune saisie des détails de vente.'],
    'تسجيل شراء مخزون': ['Record a stock purchase', 'Enregistrer un achat de stock'],
    'أضف منتجك الأول': ['Add your first product', 'Ajoutez votre premier produit'],
    'أضف المنتجات وأسعارها مرة واحدة، ثم سجّل مبيعاتك بالضغط فقط.': ['Add your products and prices once, then record sales with taps.', 'Ajoutez vos produits et leurs prix une seule fois, puis enregistrez les ventes en quelques gestes.'],
    'بيع بالتجزئة': ['Retail sale', 'Vente au détail'],
    'السعر العادي للقطعة': ['Standard per-item price', 'Prix standard à l’unité'],
    'بيع بالجملة': ['Wholesale sale', 'Vente en gros'],
    'سعر الجملة المحدد للمنتج': ['Product wholesale price', 'Prix de gros du produit'],
    'اختيار المنتجات': ['Choose products', 'Choisir des produits'],
    'كتالوج المنتجات': ['Product catalog', 'Catalogue produits'],
    'اضغط لإضافة المنتج': ['Tap to add a product', 'Touchez pour ajouter un produit'],
    'الفاتورة الحالية': ['Current invoice', 'Facture en cours'],
    'فاتورة البيع': ['Sales invoice', 'Facture de vente'],
    'السلة الحالية': ['Current basket', 'Panier en cours'],
    'التاريخ': ['Date', 'Date'],
    'الصنف': ['Item', 'Article'],
    'الكمية': ['Quantity', 'Quantité'],
    'الفاتورة فارغة': ['The invoice is empty', 'La facture est vide'],
    'اضغط على منتج لإضافته': ['Tap a product to add it', 'Touchez un produit pour l’ajouter'],
    'عدد الأصناف': ['Items', 'Articles'],
    'مراجعة الفاتورة وتسجيلها': ['Review and record invoice', 'Vérifier et enregistrer la facture'],
    'سيُحدّث المخزون بعد التسجيل.': ['Inventory updates after recording.', 'Le stock sera mis à jour après l’enregistrement.'],
    'تم الحفظ بنجاح': ['Saved successfully', 'Enregistrée avec succès'],
    'الفاتورة سُجّلت': ['Invoice recorded', 'Facture enregistrée'],
    'رقم الفاتورة': ['Invoice number', 'N° de facture'],
    'نوع البيع': ['Sale type', 'Type de vente'],
    'الإجمالي المحفوظ': ['Saved total', 'Total enregistré'],
    'تم تحديث أرصدة المخزون بعد تأكيد التسجيل.': ['Inventory levels were updated after the transaction was confirmed.', 'Les niveaux de stock ont été mis à jour après confirmation.'],
    'بدء بيع جديد': ['Start a new sale', 'Commencer une nouvelle vente'],
    'تحديث المخزون': ['Update inventory', 'Mettre à jour le stock'],
    'تسجيل شراء': ['Record purchase', 'Enregistrer un achat'],
    'أدخل تفاصيل التوريد لتحديث رصيد المنتجات.': ['Enter the delivery details to update product stock.', 'Saisissez les détails de livraison pour mettre à jour le stock.'],
    '← العودة للبيع': ['← Back to sales', '← Retour aux ventes'],
    'شراء مخزون': ['Stock purchase', 'Achat de stock'],
    'تفاصيل التوريد': ['Delivery details', 'Détails de livraison'],
    'إجمالي الشراء': ['Purchase total', 'Total des achats'],
    'راجع تفاصيل الشراء؛ سيزداد المخزون بعد التسجيل.': ['Review the purchase details. Stock increases after recording.', 'Vérifiez les détails de l’achat. Le stock augmente après l’enregistrement.'],
    'مراجعة وتسجيل الشراء': ['Review and record purchase', 'Vérifier et enregistrer l’achat'],
    'مراجعة الإجراء': ['Review action', 'Vérifier l’action'],
    'موافقة وتنفيذ': ['Approve and execute', 'Approuver et exécuter'],
    'لن يُنفّذ أي تغيير قبل موافقتك. إعدادات الأمان والحساب المتقدمة غير متاحة للوكيل.': ['No change will be made without your approval. The assistant cannot access advanced account or security settings.', 'Aucun changement ne sera effectué sans votre accord. L’assistant n’accède pas aux paramètres avancés du compte ou de sécurité.'],
    'إلغاء': ['Cancel', 'Annuler'],
    'إغلاق': ['Close', 'Fermer'],
    'تعذّر تحميل لوحة النشاط.': ['Could not load the business dashboard.', 'Impossible de charger le tableau de bord.'],
    'تغيّر المخزون قبل تنفيذ الطلب أو أن الكمية المتاحة غير كافية. حدّث البيانات وراجع الإجراء.': ['Stock changed before this action, or there is not enough available. Refresh the data and review the action.', 'Le stock a changé ou la quantité disponible est insuffisante. Actualisez les données et vérifiez l’action.'],
    'لم يتم تنفيذ التغيير. راجع المدخلات وحاول مجدداً.': ['The change was not made. Review the details and try again.', 'La modification n’a pas été effectuée. Vérifiez les détails et réessayez.'],
    'تعذّر الاتصال. لم يتم تأكيد تنفيذ التغيير.': ['Connection failed. The change was not confirmed.', 'Connexion impossible. La modification n’a pas été confirmée.'],
    'تم حفظ التغيير بنجاح.': ['Changes saved successfully.', 'Modifications enregistrées avec succès.'],
    'مراجعة التفاصيل والموافقة': ['Review details and approve', 'Vérifier les détails et approuver'],
    'راجع التفاصيل ونفّذ': ['Review and execute', 'Vérifier et exécuter'],
    'بانتظار مراجعتك': ['Waiting for your review', 'En attente de votre vérification'],
    'تم التنفيذ بنجاح': ['Completed successfully', 'Exécuté avec succès'],
    'تم التنفيذ': ['Completed', 'Terminé'],
    'الوكيل مشغول مؤقتاً. حاول بعد قليل.': ['The assistant is temporarily busy. Try again shortly.', 'L’assistant est momentanément occupé. Réessayez dans un instant.'],
    'الوكيل غير مهيأ حالياً. لم تُرسل رسالتك إلى أي مزوّد.': ['The assistant is not configured. Your message was not sent to a provider.', 'L’assistant n’est pas configuré. Votre message n’a pas été envoyé à un fournisseur.'],
    'لم يكتمل الرد هذه المرة. لم ينفّذ الوكيل أي تغيير؛ أعد المحاولة بعد لحظات.': ['The response did not complete. The assistant made no changes; please try again shortly.', 'La réponse n’a pas abouti. L’assistant n’a effectué aucun changement ; réessayez dans un instant.'],
    'تعذّر الاتصال بالوكيل. لم يصل تأكيد تنفيذ أي تغيير؛ يمكنك إعادة المحاولة.': ['Could not connect to the assistant. No change was confirmed; you can try again.', 'Connexion à l’assistant impossible. Aucun changement n’a été confirmé ; vous pouvez réessayer.'],
    'تعذّر الاتصال بالوكيل. حاول مجدداً.': ['Could not connect to the assistant. Try again.', 'Connexion à l’assistant impossible. Réessayez.'],
    'تعذّر الاتصال بخدمة الصوت.': ['Could not connect to the voice service.', 'Impossible de joindre le service vocal.'],
    'تعذّر تفريغ الصوت حالياً. جرّب الكتابة أو أعد المحاولة لاحقاً.': ['Voice transcription is unavailable. Type your message or try again later.', 'La transcription vocale est indisponible. Écrivez votre message ou réessayez plus tard.'],
    'تعذّر معالجة الرسالة الصوتية.': ['Could not process the voice message.', 'Impossible de traiter le message vocal.'],
    'التسجيل الصوتي غير مدعوم في هذا المتصفح.': ['Voice recording is not supported in this browser.', 'L’enregistrement vocal n’est pas pris en charge par ce navigateur.'],
    'يلزم اتصال HTTPS لتفعيل طلب إذن الميكروفون من المتصفح.': ['HTTPS is required to request microphone access.', 'Une connexion HTTPS est nécessaire pour demander l’accès au microphone.'],
    'لم يمنح المتصفح إذن الميكروفون. اضغط «سماح» في نافذة الإذن التي تظهر من المتصفح.': ['Microphone access was not granted. Allow it in your browser’s permission prompt.', 'L’accès au microphone a été refusé. Autorisez-le dans la fenêtre de permission du navigateur.'],
    'لم يتم العثور على ميكروفون متاح.': ['No microphone was found.', 'Aucun microphone disponible n’a été détecté.'],
    'الميكروفون مشغول أو يتعذر تشغيله الآن.': ['The microphone is busy or cannot be started right now.', 'Le microphone est occupé ou ne peut pas démarrer pour le moment.'],
    'تعذّر تشغيل الميكروفون.': ['Could not start the microphone.', 'Impossible de démarrer le microphone.'],
    'تعذّر تشغيل التسجيل الصوتي في هذا المتصفح.': ['Could not play this audio recording in your browser.', 'Impossible de lire cet enregistrement audio dans votre navigateur.'],
    'الرسالة الصوتية فارغة أو أكبر من الحد المسموح.': ['The audio message is empty or exceeds the allowed size.', 'Le message audio est vide ou dépasse la taille autorisée.'],
    'جارٍ طلب إذن الميكروفون من نافذة المتصفح…': ['Requesting microphone access…', 'Demande d’accès au microphone…'],
    'وصلت رسالتك الصوتية.': ['Your voice message is ready.', 'Votre message vocal est prêt.'],
    'استمع إلى التسجيل، ثم أرسله أو احذفه.': ['Listen to the recording, then send it or delete it.', 'Écoutez l’enregistrement, puis envoyez-le ou supprimez-le.'],
    'إرسال الرسالة الصوتية': ['Send voice message', 'Envoyer le message vocal'],
    'حذف التسجيل': ['Delete recording', 'Supprimer l’enregistrement'],
    'تم حذف التسجيل الصوتي.': ['Voice recording deleted.', 'Enregistrement vocal supprimé.'],
    'جارٍ تفريغ الرسالة الصوتية وإعداد الرد…': ['Transcribing your voice message and preparing a reply…', 'Transcription du message vocal et préparation de la réponse…'],
    'انتهت معالجة الرسالة.': ['Message processing complete.', 'Traitement du message terminé.'],
    'رسالتك الصوتية': ['Your voice message', 'Votre message vocal'],
    'عرض النص الذي التقطه الوكيل': ['Show the assistant’s transcript', 'Afficher la transcription de l’assistant'],
    'انتهت الجلسة. سجّل الدخول مجدداً.': ['Your session expired. Sign in again.', 'Votre session a expiré. Reconnectez-vous.'],
    'محاولات كثيرة. انتظر قليلاً ثم أعد المحاولة.': ['Too many attempts. Wait a moment and try again.', 'Trop de tentatives. Patientez puis réessayez.'],
    'الرابط أو كلمة المرور غير صحيحة.': ['The link or password is incorrect.', 'Le lien ou le mot de passe est incorrect.'],
    'تعذّر الاتصال الآن.': ['Could not connect right now.', 'Connexion impossible pour le moment.'],
    'تعذّر إرسال الإشعار. حاول مجدداً.': ['Could not send the notification. Try again.', 'Impossible d’envoyer la notification. Réessayez.'],
    'تعذّر الاتصال. حاول مجدداً.': ['Connection failed. Try again.', 'Connexion impossible. Réessayez.'],
    'تسجيل رسالة صوتية': ['Record a voice message', 'Enregistrer un message vocal'],
    'إيقاف وإرسال التسجيل': ['Stop recording', 'Arrêter l’enregistrement'],
    'إيقاف التسجيل': ['Stop recording', 'Arrêter l’enregistrement'],
    'استمع إلى رسالتك الصوتية': ['Listen to your voice message', 'Écouter votre message vocal'],
    'فتح القائمة': ['Open menu', 'Ouvrir le menu'],
    'تعديل بيانات النشاط': ['Edit business details', 'Modifier les informations de l’activité'],
    'أقسام لوحة التاجر': ['Merchant dashboard sections', 'Rubriques du tableau de bord'],
    'استهلاك رسائل الوكيل': ['Assistant message usage', 'Utilisation des messages de l’assistant'],
    'رسالة إلى وكيل سير': ['Message to Sayyer assistant', 'Message à l’assistant Sayyer'],
    'إرسال الطلب': ['Send request', 'Envoyer la demande'],
    'طريقة عمل الوكيل': ['How the assistant works', 'Fonctionnement de l’assistant'],
    'بدء محادثة جديدة': ['Start a new conversation', 'Démarrer une nouvelle conversation'],
    'تسجيل صوتي': ['Voice recording', 'Enregistrement vocal'],
    'منخفض المخزون': ['Low stock', 'Stock faible'],
    'متوفر اليوم': ['Available today', 'Disponible aujourd’hui'],
    'الانتقال إلى المنتجات': ['Go to products', 'Accéder aux produits'],
    'لا توجد منتجات بعد. اطلب من وكيل سير إضافة أول منتج.': ['No products yet. Ask the Sayyer assistant to add your first product.', 'Aucun produit pour le moment. Demandez à l’assistant Sayyer d’ajouter votre premier produit.'],
    'إدارة النشاط': ['Manage business', 'Gérer l’activité'],
    'إعدادات النشاط الأساسية': ['Basic business settings', 'Paramètres de base de l’activité'],
    'اقتراح من وكيل سير': ['Suggested by Sayyer assistant', 'Suggestion de l’assistant Sayyer'],
    'إجراء على لوحة النشاط': ['Business dashboard action', 'Action du tableau de bord'],
    'لون لوحة النشاط': ['Dashboard theme', 'Thème du tableau de bord'],
    'الوحدة (مثال: وحدة، كغ، لتر)': ['Unit (e.g. item, kg, litre)', 'Unité (ex. pièce, kg, litre)'],
    'الوحدة (اتركه فارغاً لإزالته)': ['Unit (leave blank to remove)', 'Unité (laisser vide pour supprimer)'],
    'المعرّف (اتركه فارغاً لإزالته)': ['SKU (leave blank to remove)', 'Référence (laisser vide pour supprimer)'],
    'المعرّف (اختياري)': ['SKU (optional)', 'Référence (facultatif)'],
    'اسم المنتج': ['Product name', 'Nom du produit'],
    'اسم المورّد (اختياري)': ['Supplier name (optional)', 'Nom du fournisseur (facultatif)'],
    'الوصف (اختياري)': ['Description (optional)', 'Description (facultatif)'],
    'الكمية الأولية': ['Initial quantity', 'Quantité initiale'],
    'تكلفة الشراء بالدينار (اختياري)': ['Purchase cost in DZD (optional)', 'Coût d’achat en DZD (facultatif)'],
    'تكلفة الشراء للوحدة بالدينار': ['Purchase cost per unit (DZD)', 'Coût d’achat unitaire (DZD)'],
    'سعر البيع بالدينار': ['Sale price (DZD)', 'Prix de vente (DZD)'],
    'سعر التجزئة بالدينار': ['Retail price (DZD)', 'Prix de détail (DZD)'],
    'سعر الجملة بالدينار (اختياري)': ['Wholesale price (DZD, optional)', 'Prix de gros (DZD, facultatif)'],
    'سعر الجملة بالدينار': ['Wholesale price (DZD)', 'Prix de gros (DZD)'],
    'سعر الوحدة بالدينار': ['Unit price (DZD)', 'Prix unitaire (DZD)'],
    'تكلفة الوحدة بالدينار': ['Unit cost (DZD)', 'Coût unitaire (DZD)'],
    'تاريخ ووقت العملية (توقيت الجزائر)': ['Date and time (Algiers time)', 'Date et heure (heure d’Alger)'],
    'تاريخ ووقت الشراء (توقيت الجزائر)': ['Purchase date and time (Algiers time)', 'Date et heure d’achat (heure d’Alger)'],
    'اسم النشاط': ['Business name', 'Nom de l’activité'],
    'تغيير الكمية (+ زيادة، − نقصان)': ['Quantity adjustment (+ increase, − decrease)', 'Ajustement de quantité (+ augmenter, − diminuer)'],
    'ملاحظة (اختياري)': ['Note (optional)', 'Note (facultatif)'],
    'تحديث الحقول المحددة فقط. لن يتغير شيء حتى توافق.': ['Only the selected fields will change. Nothing changes until you approve.', 'Seuls les champs sélectionnés seront modifiés. Rien ne change avant votre accord.'],
    'سيتم تحديث اسم النشاط أو لون اللوحة فقط. إعدادات كلمة المرور والأمان غير متاحة للوكيل.': ['Only the business name or dashboard theme will change. Password and security settings are unavailable to the assistant.', 'Seuls le nom de l’activité ou le thème du tableau de bord seront modifiés. L’assistant ne peut pas accéder aux paramètres de mot de passe et de sécurité.'],
    'سيختفي المنتج من قائمة المنتجات النشطة، مع الاحتفاظ بسجلاته السابقة.': ['The product will leave the active list; its history will be preserved.', 'Le produit sera retiré de la liste active, mais son historique sera conservé.'],
    'سيُلغى السجل دون حذفه من سجل التدقيق، وسيُعكس أثره على المخزون عند الإمكان.': ['The record will be cancelled, not deleted, and its inventory effect will be reversed when possible.', 'L’opération sera annulée sans être supprimée. Son effet sur le stock sera inversé si possible.'],
    'هذه الجلسة تخص مساحة نشاط أخرى. سجّل الدخول من رابطها الخاص.': ['This session belongs to another workspace. Sign in from its own link.', 'Cette session appartient à un autre espace. Connectez-vous depuis son lien dédié.'],
    'تم تسجيل إشعار الدفع. ستبقى لوحة نشاطك وكل بياناتها مقفلة حتى نتحقق من وصول الدفع ونفعّل الاشتراك يدوياً.': ['Payment notification recorded. Your workspace and data stay locked until payment is verified and the subscription is activated.', 'Notification de paiement enregistrée. Votre espace et vos données restent verrouillés jusqu’à la vérification du paiement et à l’activation de l’abonnement.'],
    'بلغت الحد اليومي للمساعد': ['You reached the assistant’s daily limit', 'Vous avez atteint la limite quotidienne de l’assistant'],
    'سعر الجملة غير محدد': ['Wholesale price not set', 'Prix de gros non défini'],
    'سعر البيع غير محدد': ['Sale price not set', 'Prix de vente non défini'],
    'حدّد السعر أولاً': ['Set a price first', 'Définissez d’abord un prix'],
    'أضف السعر من صفحة المنتجات': ['Add the price on the Products page', 'Ajoutez le prix dans la page Produits'],
    'غير متوفر': ['Unavailable', 'Indisponible'],
    'أضف منتجاً أولاً': ['Add a product first', 'Ajoutez d’abord un produit'],
    'رسالة صوتية': ['Voice message', 'Message vocal'],
  };

  const patterns = [
    [/^تجربة حتى (.+)$/u, (date, lang) => lang === 'en' ? `Trial until ${date}` : `Essai jusqu’au ${date}`],
    [/^انتهى الوصول في (.+)$/u, (date, lang) => lang === 'en' ? `Access ended on ${date}` : `Accès terminé le ${date}`],
    [/^متوفر (\d+)$/u, (quantity, lang) => lang === 'en' ? `${quantity} in stock` : `${quantity} en stock`],
    [/^نفد المخزون$/u, (_value, lang) => lang === 'en' ? 'Out of stock' : 'Rupture de stock'],
    [/^الصنف (\d+)$/u, (index, lang) => lang === 'en' ? `Item ${index}` : `Article ${index}`],
    [/^المنتج (\d+)$/u, (index, lang) => lang === 'en' ? `Product ${index}` : `Produit ${index}`],
    [/^استخدمت (\d+) من (\d+) رسالة اليوم · يتجدد (.+) بتوقيت الجزائر$/u, (used, limit, time, lang) => lang === 'en' ? `${used} of ${limit} messages used today · resets at ${time} Algiers time` : `${used} sur ${limit} messages utilisés aujourd’hui · renouvellement à ${time}, heure d’Alger`],
    [/^(\d+) من (\d+) رسالة اليوم · يتجدد (.+)$/u, (used, limit, time, lang) => lang === 'en' ? `${used} of ${limit} messages today · resets at ${time}` : `${used} sur ${limit} messages aujourd’hui · renouvellement à ${time}`],
    [/^(\d+) متبقية$/u, (remaining, lang) => lang === 'en' ? `${remaining} remaining` : `${remaining} restantes`],
    [/^(\d+) منتج$/u, (count, lang) => lang === 'en' ? `${count} products` : `${count} produits`],
    [/^بلغت الحد اليومي للمساعد \((\d+) رسالة\)\. يمكنك المحاولة بعد التجديد اليومي\.$/u, (limit, lang) => lang === 'en' ? `You reached the assistant’s daily limit (${limit} messages). Try again after the daily reset.` : `Vous avez atteint la limite quotidienne de l’assistant (${limit} messages). Réessayez après la réinitialisation.`],
    [/^متوسط البيع$/u, (_v, lang) => lang === 'en' ? 'Average sale' : 'Vente moyenne'],
    [/^تم تسجيل إشعار الدفع\..*$/u, (_v, lang) => lang === 'en' ? 'Your payment notification was recorded. Your dashboard and data remain locked until the payment is verified and your subscription is activated.' : 'Votre notification de paiement a été enregistrée. Votre tableau de bord et vos données restent verrouillés jusqu’à la vérification du paiement et à l’activation de votre abonnement.'],
    [/^إضافة المنتج «(.+)»$/u, (name, lang) => lang === 'en' ? `Add product “${name}”` : `Ajouter le produit « ${name} »`],
    [/^إضافة «(.+)» وتسجيل شرائه$/u, (name, lang) => lang === 'en' ? `Add “${name}” and record its purchase` : `Ajouter « ${name} » et enregistrer son achat`],
    [/^تعديل مخزون «(.+)»$/u, (name, lang) => lang === 'en' ? `Adjust stock for “${name}”` : `Ajuster le stock de « ${name} »`],
    [/^تعديل بيانات «(.+)»$/u, (name, lang) => lang === 'en' ? `Edit “${name}”` : `Modifier « ${name} »`],
    [/^أرشفة «(.+)»$/u, (name, lang) => lang === 'en' ? `Archive “${name}”` : `Archiver « ${name} »`],
    [/^المتوفر من «(.+)» هو (\d+) فقط\.$/u, (name, quantity, lang) => lang === 'en' ? `Only ${quantity} of “${name}” are in stock.` : `Il ne reste que ${quantity} « ${name} ».`],
    [/^رمز (.+)$/u, (sku, lang) => lang === 'en' ? `SKU ${sku}` : `Réf. ${sku}`],
    [/^الصنف (\d+)$/u, (n, lang) => lang === 'en' ? `Item ${n}` : `Article ${n}`],
    [/^(.+) · المنتج (\d+)$/u, (name, n, lang) => lang === 'en' ? `${name} · product ${n}` : `${name} · produit ${n}`],
    [/^بيع · (\d+) وحدة · الإجمالي (.+) · تغييرات المخزون ستظهر أدناه\.$/u, (n, total, lang) => lang === 'en' ? `Sale · ${n} units · Total ${total} · Inventory changes are shown below.` : `Vente · ${n} unités · Total ${total} · Les changements de stock apparaîtront ci-dessous.`],
    [/^شراء · (\d+) وحدة · الإجمالي (.+) · تغييرات المخزون ستظهر أدناه\.$/u, (n, total, lang) => lang === 'en' ? `Purchase · ${n} units · Total ${total} · Inventory changes are shown below.` : `Achat · ${n} unités · Total ${total} · Les changements de stock apparaîtront ci-dessous.`],
    [/^(\d+) وحدة · سعر البيع (.+) · لن يضاف حتى توافق\.$/u, (n, price, lang) => lang === 'en' ? `${n} units · Sale price ${price} · Added only after your approval.` : `${n} unités · Prix de vente ${price} · Ajout uniquement après votre accord.`],
    [/^شراء (\d+) وحدة بتكلفة (.+) للوحدة · سعر التجزئة (.+) · سعر الجملة (.+) · سيُضاف المنتج والمشتريات والمخزون معاً بعد موافقتك\.$/u, (n, cost, retail, wholesale, lang) => lang === 'en' ? `Purchase ${n} units at ${cost} each · Retail ${retail} · Wholesale ${wholesale} · Product, purchase, and stock update together after your approval.` : `Achat de ${n} unités à ${cost} l’unité · détail ${retail} · gros ${wholesale} · Produit, achat et stock seront mis à jour ensemble après votre accord.`],
    [/^شراء (\d+) وحدة بتكلفة (.+) للوحدة · سعر التجزئة (.+) · سيُضاف المنتج والمشتريات والمخزون معاً بعد موافقتك\.$/u, (n, cost, retail, lang) => lang === 'en' ? `Purchase ${n} units at ${cost} each · Retail ${retail} · Product, purchase, and stock update together after your approval.` : `Achat de ${n} unités à ${cost} l’unité · détail ${retail} · Produit, achat et stock seront mis à jour ensemble après votre accord.`],
    [/^اكتمل التنفيذ: أُضيف المنتج «(.+)» إلى قائمة المنتجات\. تم تحديث لوحة النشاط والمخزون\.$/u, (name, lang) => lang === 'en' ? `Done: “${name}” was added to the product list. The dashboard and inventory have been refreshed.` : `Terminé : « ${name} » a été ajouté aux produits. Le tableau de bord et le stock ont été actualisés.`],
    [/^اكتمل التنفيذ: تم تعديل رصيد «(.+)» بمقدار (.+)\.$/u, (name, delta, lang) => lang === 'en' ? `Done: “${name}” stock adjusted by ${delta}.` : `Terminé : stock de « ${name} » ajusté de ${delta}.`],
    [/^اكتمل التنفيذ: أُلغي السجل (.+) مع الاحتفاظ بأثره في سجل التدقيق\.$/u, (id, lang) => lang === 'en' ? `Done: record ${id} was cancelled and retained in the audit log.` : `Terminé : l’opération ${id} a été annulée et conservée dans le journal d’audit.`],
    [/^اكتمل التنفيذ: سُجلت عملية (بيع|شراء) بعد موافقتك، بإجمالي (.+) وكمية (\d+) وحدة\. رقم العملية (.+)\.$/u, (kind, total, quantity, id, lang) => lang === 'en' ? `Done: the ${kind === 'بيع' ? 'sale' : 'purchase'} was recorded after approval. Total ${total}, quantity ${quantity}. Reference ${id}.` : `Terminé : ${kind === 'بيع' ? 'la vente' : 'l’achat'} a été enregistré après votre accord. Total ${total}, quantité ${quantity}. Référence ${id}.`],
    [/^زيادة كمية (.+)$/u, (name, lang) => lang === 'en' ? `Increase quantity of ${name}` : `Augmenter la quantité de ${name}`],
    [/^إنقاص كمية (.+)$/u, (name, lang) => lang === 'en' ? `Decrease quantity of ${name}` : `Diminuer la quantité de ${name}`],
    [/^حذف (.+) من الفاتورة$/u, (name, lang) => lang === 'en' ? `Remove ${name} from invoice` : `Retirer ${name} de la facture`],
    [/^إلغاء عملية البيع (.+)$/u, (id, lang) => lang === 'en' ? `Cancel sale ${id}` : `Annuler la vente ${id}`],
    [/^إلغاء فاتورة الشراء (.+)$/u, (id, lang) => lang === 'en' ? `Cancel purchase invoice ${id}` : `Annuler la facture d’achat ${id}`],
    [/^يسجل الآن · (.+) — اضغط للإيقاف والاستماع قبل الإرسال\.$/u, (time, lang) => lang === 'en' ? `Recording · ${time} — tap to stop and listen before sending.` : `Enregistrement · ${time} — touchez pour arrêter et écouter avant l’envoi.`],
    [/^يسجل الآن · (.+) — اضغط للإيقاف والإرسال\.$/u, (time, lang) => lang === 'en' ? `Recording · ${time} — tap to stop and send.` : `Enregistrement · ${time} — touchez pour arrêter et envoyer.`]
  ];

  const attributeNames = ['placeholder', 'title', 'aria-label', 'alt'];
  const textOriginals = new WeakMap();
  const textRendered = new WeakMap();
  const attrOriginals = new WeakMap();
  const attrRendered = new WeakMap();
  const allowed = new Set(['ar', 'en', 'fr']);
  const originalTitle = document.title;
  let locale = 'ar';

  function translateText(source) {
    if (locale === 'ar') return source;
    if (Object.hasOwn(messages, source)) return messages[source][locale === 'en' ? 0 : 1];
    for (const [pattern, render] of patterns) {
      const match = source.match(pattern);
      if (match) return render(...match.slice(1), locale);
    }
    return source;
  }
  function skippedText(node) {
    const parent = node.parentElement;
    return !parent || !!parent.closest('[data-no-translate], select[data-merchant-language], .agent-message > p, .voice-transcript p, audio');
  }
  function translateTextNode(node) {
    if (skippedText(node)) return;
    const current = node.nodeValue;
    if (!current.trim()) return;
    let original;
    if (textRendered.has(node) && current === textRendered.get(node)) original = textOriginals.get(node);
    else { original = current; textOriginals.set(node, original); }
    const leading = original.match(/^\s*/u)?.[0] || '';
    const trailing = original.match(/\s*$/u)?.[0] || '';
    const core = original.slice(leading.length, original.length - trailing.length || undefined);
    const next = `${leading}${translateText(core)}${trailing}`;
    if (next !== current) node.nodeValue = next;
    textOriginals.set(node, original);
    textRendered.set(node, next);
  }
  function translateAttributes(element) {
    if (!(element instanceof Element)) return;
    let originals = attrOriginals.get(element);
    let rendered = attrRendered.get(element);
    if (!originals) { originals = Object.create(null); rendered = Object.create(null); attrOriginals.set(element, originals); attrRendered.set(element, rendered); }
    for (const name of attributeNames) {
      if (!element.hasAttribute(name)) continue;
      const current = element.getAttribute(name);
      let original;
      if (Object.hasOwn(rendered, name) && current === rendered[name]) original = originals[name];
      else { original = current; originals[name] = original; }
      const next = translateText(original);
      if (next !== current) element.setAttribute(name, next);
      originals[name] = original; rendered[name] = next;
    }
  }
  function translateTree(root = document.body) {
    if (root.nodeType === Node.TEXT_NODE) return translateTextNode(root);
    if (root instanceof Element) translateAttributes(root);
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) translateTextNode(node);
    if (root instanceof Element) for (const child of root.querySelectorAll('*')) translateAttributes(child);
  }
  function setLocale(nextLocale, persist = true) {
    locale = allowed.has(nextLocale) ? nextLocale : 'ar';
    document.documentElement.lang = locale;
    document.documentElement.dir = locale === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.dataset.locale = locale;
    document.title = translateText(originalTitle);
    for (const control of document.querySelectorAll('[data-merchant-language]')) control.value = locale;
    translateTree();
    if (persist) { try { localStorage.setItem('sayyer-merchant-locale', locale); } catch {} }
    window.dispatchEvent(new CustomEvent('merchant:languagechange', { detail: { locale } }));
  }
  try {
    const saved = localStorage.getItem('sayyer-merchant-locale');
    if (saved && allowed.has(saved)) locale = saved;
  } catch {}
  for (const control of document.querySelectorAll('[data-merchant-language]')) {
    control.value = locale;
    control.addEventListener('change', event => setLocale(event.currentTarget.value));
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setLocale(locale, false), { once: true });
  else setLocale(locale, false);
  const observer = new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'characterData') translateTextNode(record.target);
      else if (record.type === 'attributes') translateAttributes(record.target);
      else for (const node of record.addedNodes) translateTree(node);
    }
  });
  observer.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: attributeNames });
  window.MerchantI18n = {
    get locale() { return locale; },
    tag() { return locale === 'ar' ? 'ar-DZ-u-nu-latn' : locale === 'fr' ? 'fr-DZ-u-nu-latn' : 'en-DZ-u-nu-latn'; },
    t: translateText,
    setLocale,
  };
})();
