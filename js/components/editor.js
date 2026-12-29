import { h, dialog } from './dom.js';
/** The built-in text editor behind nano, code and the Files panel. Resolves with the new text, or null. */
export function openEditor(path, text, { title } = {}) {
  return dialog((close) => {
    const nums = h('pre', { 'aria-hidden': 'true' }), area = h('textarea', { id: 'editor-text', spellcheck: false, 'aria-label': `Content of ${path}`, value: text, autocapitalize: 'off', autocomplete: 'off', wrap: 'off' });
    const size = () => { const n = area.value.split('\n').length; nums.textContent = Array.from({ length: n }, (_, i) => i + 1).join('\n'); area.rows = Math.max(n + 1, 12); };
    area.addEventListener('input', size);
    area.addEventListener('keydown', (e) => {
      if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); area.setRangeText('  ', area.selectionStart, area.selectionEnd, 'end'); size(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); }
      if (e.ctrlKey && e.key.toLowerCase() === 'x' && area.selectionStart === area.selectionEnd) { e.preventDefault(); close(null); }
    });
    const save = () => { const v = area.value; close(v === '' || v.endsWith('\n') ? v : v + '\n'); };
    size();
    queueMicrotask(() => { area.focus(); area.setSelectionRange(0, 0); });
    return h('div.dialog', h('div', h('h2', title ?? path.split(/[\\/]/).pop()), h('p.small.muted', path)), h('div.code', { onclick: () => area.focus() }, nums, area), h('div.row', h('button.btn.main', { onclick: save }, 'Save and close'), h('button.btn', { onclick: () => close(null) }, 'Close without saving'), h('span.small.muted', 'Ctrl+S saves')));
  }, { cls: 'editor', label: `Edit ${path}` });
}
