// Avisos y diálogos propios de AndiApp (reemplazan alert / confirm / prompt del navegador).
// - notify(texto, { tone }): aviso breve arriba de la pantalla, no bloquea. tone: info | ok | warn | error
//   (si no se indica, se deduce del texto: "No se pudo…" = error, "Ingresa…" = warn, "…correctamente" = ok).
// - alert(texto): ventana con un solo botón "Entendido" (devuelve una promesa).
// - confirm(texto, { okLabel, cancelLabel, danger }): devuelve una promesa con true / false.
// - prompt(texto, valorInicial): devuelve una promesa con el texto o null si se cancela.
// Se carga antes que storage.js y sync.js para que todos lo puedan usar.
window.ERMDialog = (() => {
  let toastStack = null;

  const escapeHtml = (value) => String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  function inferTone(text) {
    const value = String(text || '').trim();
    if (/^(no se pudo|no fue posible|no se concedió|error|el navegador bloqueó)/i.test(value)) return 'error';
    if (/(correctamente|completad[ao]|guardad[ao]s?\b|importad[ao]s?|se descarg|se sumaron|actualizad[ao]|eliminad[ao]s?)/i.test(value)) return 'ok';
    if (/^(no se puede|ingresa|completa|escribe|selecciona|ya existe|ese |esa |formato|solo se|la foto supera|la imagen|la hora|la dirección|el archivo|no hay|botón de guardado: pendiente)/i.test(value)) return 'warn';
    return 'info';
  }

  function ensureStack() {
    if (toastStack && document.body.contains(toastStack)) return toastStack;
    toastStack = document.createElement('div');
    toastStack.className = 'erm-toast-stack';
    toastStack.setAttribute('role', 'status');
    toastStack.setAttribute('aria-live', 'polite');
    document.body.appendChild(toastStack);
    return toastStack;
  }

  function notify(message, options = {}) {
    const text = String(message ?? '').trim();
    if (!text) return;
    if (!document.body) { console.info(text); return; }
    const tone = options.tone || inferTone(text);
    const stack = ensureStack();
    const toast = document.createElement('div');
    toast.className = `erm-toast is-${tone}`;
    toast.innerHTML = `<span class="erm-toast-text"></span><button type="button" class="erm-toast-close" aria-label="Cerrar aviso">✕</button>`;
    toast.querySelector('.erm-toast-text').textContent = text;
    const close = () => {
      if (!toast.isConnected) return;
      toast.classList.add('is-leaving');
      window.setTimeout(() => toast.remove(), 180);
    };
    toast.querySelector('.erm-toast-close').addEventListener('click', (event) => { event.stopPropagation(); close(); });
    stack.appendChild(toast);
    // Máximo 4 avisos a la vista: los más antiguos se van.
    while (stack.children.length > 4) stack.firstElementChild.remove();
    const duration = options.duration ?? Math.min(12000, (tone === 'error' ? 6000 : 3500) + text.length * 35);
    if (duration > 0) {
      let timer = window.setTimeout(close, duration);
      toast.addEventListener('mouseenter', () => window.clearTimeout(timer));
      toast.addEventListener('mouseleave', () => { timer = window.setTimeout(close, 2000); });
    }
  }

  // Ventana modal genérica. Teclado: Esc = cancelar, Enter = aceptar.
  function openDialog({ message, title = '', okLabel = 'Aceptar', cancelLabel = 'Cancelar', danger = false, withCancel = true, input = null }) {
    return new Promise((resolve) => {
      const previousFocus = document.activeElement;
      const root = document.createElement('div');
      root.className = 'erm-dialog';
      root.innerHTML = `
        <div class="erm-dialog-backdrop"></div>
        <div class="erm-dialog-card" role="${withCancel ? 'alertdialog' : 'dialog'}" aria-modal="true" aria-labelledby="erm-dialog-title" aria-describedby="erm-dialog-text">
          ${title ? `<h3 id="erm-dialog-title" class="erm-dialog-title">${escapeHtml(title)}</h3>` : '<h3 id="erm-dialog-title" class="sr-only">Confirmar</h3>'}
          <p id="erm-dialog-text" class="erm-dialog-text"></p>
          ${input ? '<input type="text" class="erm-dialog-input" />' : ''}
          <div class="erm-dialog-actions">
            ${withCancel ? `<button type="button" class="btn btn-soft" data-dialog="cancel">${escapeHtml(cancelLabel)}</button>` : ''}
            <button type="button" class="btn ${danger ? 'btn-danger btn-danger-solid' : 'btn-primary'}" data-dialog="ok">${escapeHtml(okLabel)}</button>
          </div>
        </div>`;
      root.querySelector('.erm-dialog-text').textContent = String(message ?? '');
      const field = root.querySelector('.erm-dialog-input');
      if (field) field.value = String(input.value ?? '');

      const finish = (ok) => {
        root.remove();
        document.removeEventListener('keydown', onKey, true);
        if (previousFocus && typeof previousFocus.focus === 'function' && previousFocus.isConnected) {
          try { previousFocus.focus({ preventScroll: true }); } catch (e) { /* sin foco previo */ }
        }
        if (field) resolve(ok ? field.value : null);
        else resolve(ok);
      };
      // Captura en document: el diálogo atiende sus teclas antes que los atajos de la app.
      const onKey = (event) => {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finish(false); return; }
        if (event.key === 'Enter' && !event.isComposing) {
          const onButton = event.target?.closest?.('[data-dialog]');
          event.preventDefault(); event.stopPropagation();
          finish(onButton ? onButton.dataset.dialog === 'ok' : true);
          return;
        }
        if (event.key === 'Tab') {
          const focusables = Array.from(root.querySelectorAll('button, input'));
          const index = focusables.indexOf(document.activeElement);
          const next = event.shiftKey ? (index <= 0 ? focusables.length - 1 : index - 1) : (index + 1) % focusables.length;
          event.preventDefault();
          focusables[next]?.focus();
        }
      };
      root.addEventListener('click', (event) => {
        event.stopPropagation();
        const button = event.target.closest('[data-dialog]');
        if (button) finish(button.dataset.dialog === 'ok');
        else if (event.target.classList.contains('erm-dialog-backdrop') && withCancel) finish(false);
      });
      document.addEventListener('keydown', onKey, true);
      document.body.appendChild(root);
      // En acciones peligrosas el foco parte en "Cancelar" para que un Enter distraído no borre nada.
      const initial = field || root.querySelector(danger && withCancel ? '[data-dialog="cancel"]' : '[data-dialog="ok"]');
      initial?.focus();
      if (field) field.select();
    });
  }

  const DANGER_WORDS = /(eliminar|borrar|quitar|limpiar|descartar|recalcular|volver al cálculo)/i;

  function confirm(message, options = {}) {
    const danger = options.danger ?? DANGER_WORDS.test(String(message || ''));
    const okLabel = options.okLabel || (danger ? (/(eliminar|borrar)/i.test(message) ? 'Sí, eliminar' : 'Sí, continuar') : 'Aceptar');
    return openDialog({ message, title: options.title || '', okLabel, cancelLabel: options.cancelLabel || 'Cancelar', danger });
  }

  function alert(message, options = {}) {
    return openDialog({ message, title: options.title || '', okLabel: options.okLabel || 'Entendido', withCancel: false }).then(() => undefined);
  }

  function prompt(message, value = '', options = {}) {
    return openDialog({ message, title: options.title || '', okLabel: options.okLabel || 'Aceptar', input: { value } });
  }

  return { notify, alert, confirm, prompt };
})();
