(() => {
  const copy = window.COMPANY_PAGE_COPY;
  if (!copy) return;
  const names = {
    ar: { back: 'العودة إلى سير', skip: 'تجاوز إلى المحتوى', descriptor: 'من VITO BYTE STUDIO', brandLine: 'تجارتك، على طريقتك', language: 'اللغة', home: 'الصفحة الرئيسية', about: 'من VITO BYTE STUDIO', terms: 'الشروط', privacy: 'الخصوصية', footer: 'تطوير البرمجيات والمنتجات الرقمية', revision: 'آخر مراجعة: 29 نوفمبر 2026' },
    en: { back: 'Back to Sayyer', skip: 'Skip to content', descriptor: 'From VITO BYTE STUDIO', brandLine: 'Business, your way', language: 'Language', home: 'Home', about: 'From VITO BYTE STUDIO', terms: 'Terms', privacy: 'Privacy', footer: 'Software and digital product development', revision: 'Last reviewed: November 29, 2026' },
    fr: { back: 'Retour à Sayyer', skip: 'Aller au contenu', descriptor: 'Par VITO BYTE STUDIO', brandLine: 'Votre activité, à votre façon', language: 'Langue', home: 'Accueil', about: 'Par VITO BYTE STUDIO', terms: 'Conditions', privacy: 'Confidentialité', footer: 'Développement de logiciels et produits numériques', revision: 'Dernière révision : 29 novembre 2026' },
  };
  const setLanguage = (language) => {
    const index = { ar: 0, en: 1, fr: 2 }[language] ?? 0;
    const strings = names[language] ?? names.ar;
    document.documentElement.lang = language;
    document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
    document.title = `${copy.title[index]} — VITO BYTE STUDIO`;
    document.querySelector('h1').textContent = copy.title[index];
    document.querySelector('.company-intro').textContent = copy.intro[index];
    document.querySelectorAll('.company-section').forEach((section, i) => {
      section.querySelector('h2').textContent = copy.sections[i][0][index];
      section.querySelector('p').textContent = copy.sections[i][1][index];
    });
    document.querySelector('.back-link span').textContent = strings.back;
    document.querySelector('.skip-link').textContent = strings.skip;
    document.querySelectorAll('.studio-brand small').forEach((el) => { el.textContent = strings.descriptor; });
    document.querySelectorAll('.company-header .brand small, .company-footer .brand small').forEach((el) => { el.textContent = strings.brandLine; });
    document.querySelector('.language-options').setAttribute('aria-label', strings.language);
    document.querySelector('.company-footer > p').textContent = `VITO BYTE STUDIO · ${strings.footer}`;
    document.querySelector('.revision-note').textContent = strings.revision;
    const links = document.querySelectorAll('.company-footer .footer-links a');
    [strings.about, strings.terms, strings.privacy, strings.home].forEach((label, i) => { links[i].textContent = label; });
    document.querySelectorAll('[data-language]').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.language === language));
    });
    try { localStorage.setItem('sayyer-public-language', language); } catch { /* storage is optional */ }
  };
  document.querySelectorAll('[data-language]').forEach((button) => button.addEventListener('click', () => setLanguage(button.dataset.language)));
  let preferred = 'ar';
  try { preferred = localStorage.getItem('sayyer-public-language') || preferred; } catch { /* storage is optional */ }
  setLanguage(preferred);
})();
