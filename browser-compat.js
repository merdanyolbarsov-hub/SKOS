(() => {
  'use strict';

  // Backups and local snapshots are JSON data.
  window.skosClone = typeof window.structuredClone === 'function'
    ? value => window.structuredClone(value)
    : value => JSON.parse(JSON.stringify(value));

  if (!Array.prototype.at) {
    Object.defineProperty(Array.prototype, 'at', {
      configurable:true, writable:true,
      value(index) {
        if (this == null) throw new TypeError('Array.prototype.at');
        const length = Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, Math.trunc(Number(this.length)) || 0));
        let offset = Math.trunc(Number(index)) || 0;
        if (offset < 0) offset += length;
        return offset >= 0 && offset < length ? this[offset] : undefined;
      }
    });
  }

  if (window.crypto?.getRandomValues && typeof window.crypto.randomUUID !== 'function') {
    Object.defineProperty(window.crypto, 'randomUUID', {
      configurable:true, writable:true,
      value() {
        const bytes = window.crypto.getRandomValues(new Uint8Array(16));
        bytes[6] = (bytes[6] & 0x0f) | 0x40;
        bytes[8] = (bytes[8] & 0x3f) | 0x80;
        const hex = Array.from(bytes, value => value.toString(16).padStart(2,'0')).join('');
        return [hex.slice(0,8), hex.slice(8,12), hex.slice(12,16), hex.slice(16,20), hex.slice(20)].join('-');
      }
    });
  }

  window.skosDownload = (blob, filename) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.hidden = true;
    document.body.append(link);
    try { link.click(); }
    finally {
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    }
  };

  const monthProbe = document.createElement('input');
  monthProbe.type = 'month';
  if (monthProbe.type === 'month') return;
  const selector = 'input[type="month"]';
  const monthFormat = '[0-9]{4}-(0[1-9]|1[0-2])';
  const prepare = element => {
    if (element.nodeType !== 1) return;
    const fields = element.matches(selector) ? [element] : element.querySelectorAll(selector);
    for (const field of fields) {
      field.placeholder = 'ГГГГ-ММ';
      field.pattern = monthFormat;
      field.title = 'Год и месяц, например 2027-01';
    }
  };

  function checkMonth(event) {
    const field = event.target;
    if (!field.matches?.(selector)) return;
    const {value, min, max} = field;
    const rangeError = value && !field.validity.patternMismatch &&
      ((min && value < min) || (max && value > max));
    field.setCustomValidity(rangeError ? 'Выберите месяц в допустимом диапазоне.' : '');
    if (event.type === 'change' && !field.validity.valid) {
      event.stopImmediatePropagation();
      field.reportValidity();
    }
  }
  document.addEventListener('input', checkMonth, true);
  document.addEventListener('change', checkMonth, true);
  document.addEventListener('DOMContentLoaded', () => {
    prepare(document.body);
    new MutationObserver(changes => {
      for (const change of changes) {
        for (const added of change.addedNodes) prepare(added);
      }
    }).observe(document.body, {childList:true, subtree:true});
  });
})();
