/* Optional enhancement: the canonical link remains usable without JavaScript. */
const copyButton = document.querySelector('[data-copy-link]');
const copyStatus = document.querySelector('[data-copy-status]');
const articleLink = document.querySelector('[data-article-link]');

if (copyButton && copyStatus && articleLink) {
  copyButton.hidden = false;
  copyButton.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(articleLink.href);
      copyStatus.textContent = 'Article link copied.';
    } catch {
      copyStatus.textContent = 'Copy the article link below.';
      let field = document.querySelector('[data-link-fallback]');
      if (!field) {
        field = document.createElement('input');
        field.type = 'text';
        field.readOnly = true;
        field.className = 'fn-link-fallback';
        field.dataset.linkFallback = '';
        field.setAttribute('aria-label', 'Article link to copy');
        copyButton.closest('.fn-share').append(field);
      }
      field.value = articleLink.href;
      field.focus();
      field.select();
    }
  });
}
