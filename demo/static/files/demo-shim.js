(() => {
  if (window.__phpWasmFormShim) return;
  window.__phpWasmFormShim = true;

  // php-wasm intercepts fetch() requests, but not top-level form POST navigations.
  // Submit POST forms via fetch and reload the response without reusing globals.
  const RESULT_KEY = '__phpWasmDemoResultTarget';
  const prefix = new URL('./', location.href).pathname;
  const foundResult = location.pathname.includes('/result-');

  if (foundResult) {
    const target = sessionStorage.getItem(RESULT_KEY);
    if (target) {
      sessionStorage.removeItem(RESULT_KEY);
      try {
        history.replaceState({}, '', target);
      } catch {
        // The snapshot URL still works when History API is restricted.
      }
    }
  }

  const nativeSubmit = HTMLFormElement.prototype.submit;
  const sameOrigin = (form) => {
    try {
      const url = new URL(form.action || location.href, location.href);
      return url.origin === location.origin && url.pathname.startsWith(prefix);
    } catch {
      return false;
    }
  };
  const shouldIntercept = (form) => {
    const method = (form.getAttribute('method') || form.method || 'get').toLowerCase();
    return (
      method === 'post' &&
      (form.getAttribute('target') || '_self') === '_self' &&
      sameOrigin(form)
    );
  };

  let busy = false;
  const submitForm = async (form, submitter) => {
    if (busy) return;
    busy = true;
    try {
      const action = form.action || location.href;
      const body = submitter ? new FormData(form, submitter) : new FormData(form);
      const response = await fetch(action, {
        method: 'POST',
        body,
        credentials: 'same-origin',
      });
      const type = response.headers.get('content-type') || '';
      if (type.includes('text/html')) {
        if (response.redirected) {
          location.href = response.url;
          return;
        }
        const html = await response.text();
        const id = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
        const resultPath = new URL(`result-${id}`, new URL('./', location.href)).pathname;
        const cache = await caches.open('php-wasm-demo-results');
        await cache.put(
          resultPath,
          new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }),
        );
        sessionStorage.setItem(RESULT_KEY, response.url || action);
        location.href = resultPath;
        return;
      }
      const blob = await response.blob();
      const disposition = response.headers.get('content-disposition') || '';
      const match = disposition.match(/filename="?([^";]+)"?/i);
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = match ? match[1] : 'download';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    } catch (error) {
      console.error('php-wasm form submission failed', error);
    } finally {
      busy = false;
    }
  };

  document.addEventListener('submit', (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement) || !shouldIntercept(form)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    void submitForm(form, event.submitter || null);
  }, true);

  HTMLFormElement.prototype.submit = function () {
    if (shouldIntercept(this)) {
      void submitForm(this, null);
      return;
    }
    nativeSubmit.call(this);
  };
})();
