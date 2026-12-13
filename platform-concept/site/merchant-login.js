const form = document.querySelector('#workspaceLoginForm');
const slugInput = document.querySelector('#workspaceSlug');

form.addEventListener('submit', event => {
  event.preventDefault();
  const slug = slugInput.value.trim().toLowerCase();
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/u.test(slug)) {
    slugInput.setCustomValidity('أدخل معرّف المساحة بالأحرف اللاتينية الصغيرة والأرقام والشرطة فقط.');
    slugInput.reportValidity();
    return;
  }
  slugInput.setCustomValidity('');
  location.assign(`/s/${encodeURIComponent(slug)}`);
});

slugInput.addEventListener('input', () => slugInput.setCustomValidity(''));
