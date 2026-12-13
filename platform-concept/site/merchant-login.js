const form = document.querySelector('#workspaceLoginForm');
const slugInput = document.querySelector('#workspaceSlug');
const passwordInput = document.querySelector('#workspacePassword');
const errorMessage = document.querySelector('#workspaceLoginError');
const submitButton = form.querySelector('button[type="submit"]');

form.addEventListener('submit', async event => {
  event.preventDefault();
  const slug = slugInput.value.trim().toLowerCase();
  const password = passwordInput.value;
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/u.test(slug)) {
    slugInput.setCustomValidity('أدخل معرّف المساحة بالأحرف اللاتينية الصغيرة والأرقام والشرطة فقط.');
    slugInput.reportValidity();
    return;
  }
  slugInput.setCustomValidity('');
  errorMessage.hidden = true;
  submitButton.disabled = true;
  try {
    const response = await fetch('/api/merchant/login', {
      method: 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slug, password }),
    });
    const result = await response.json();
    if (!response.ok) {
      errorMessage.textContent = result.error === 'too_many_attempts'
        ? 'محاولات كثيرة. انتظر قليلاً ثم حاول مجدداً.'
        : result.error === 'authentication_unavailable'
          ? 'خدمة تسجيل الدخول غير متاحة مؤقتاً.'
          : 'معرّف المساحة أو كلمة المرور غير صحيح.';
      errorMessage.hidden = false;
      return;
    }
    location.assign(`/s/${encodeURIComponent(slug)}`);
  } catch {
    errorMessage.textContent = 'تعذّر الاتصال الآن. حاول مجدداً.';
    errorMessage.hidden = false;
  } finally {
    submitButton.disabled = false;
  }
});

slugInput.addEventListener('input', () => slugInput.setCustomValidity(''));
