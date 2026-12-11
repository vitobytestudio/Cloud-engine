const $ = selector => document.querySelector(selector);
const slugInput = $('#businessSlug');
const businessName = $('#businessName');
slugInput.addEventListener('input', () => {
  slugInput.value = slugInput.value.toLowerCase().trim().replace(/[^a-z0-9-]+/gu, '-').replace(/-+/gu, '-').replace(/^-|-$/gu, '').slice(0, 48);
  $('#loginLink').href = slugInput.value ? `/s/${encodeURIComponent(slugInput.value)}` : '/';
});
businessName.addEventListener('input', () => {
  if (!slugInput.value) slugInput.value = businessName.value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/gu, '').replace(/[^a-z0-9]+/gu, '-').replace(/^-|-$/gu, '').slice(0, 48);
  slugInput.dispatchEvent(new Event('input'));
});
$('#signupForm').addEventListener('submit', async event => {
  event.preventDefault();
  const button = event.submitter; button.disabled = true; $('#signupError').hidden = true;
  const body = Object.fromEntries(new FormData(event.currentTarget));
  try {
    const response = await fetch('/api/merchant/register', { method: 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const result = await response.json();
    if (!response.ok) {
      $('#signupError').hidden = false;
      const messages = { slug_unavailable: 'هذا الرابط مستخدم، اختر اسماً آخر.', invalid_details: 'تحقق من الاسم والرابط وكلمة المرور (12 حرفاً على الأقل).', too_many_attempts: 'طلبات كثيرة. انتظر قليلاً ثم حاول مجدداً.', registration_unavailable: 'التسجيل غير متاح مؤقتاً.' };
      $('#signupError').textContent = messages[result.error] || 'تعذّر إنشاء المساحة الآن.';
      return;
    }
    location.assign(`/s/${encodeURIComponent(result.store.slug)}`);
  } catch { $('#signupError').hidden = false; $('#signupError').textContent = 'تعذّر الاتصال. حاول مجدداً.'; }
  finally { button.disabled = false; }
});
