const defaultShortcuts = {
  add: 'Alt+N',
  edit: 'Alt+E',
  print: 'Alt+P',
  export: 'Alt+X',
};

let shortcuts = { ...defaultShortcuts };

const parseShortcut = (value) => value.trim();

const matchShortcut = (event, combo) => {
  const normalized = combo.toLowerCase();
  const parts = normalized.split('+').map((p) => p.trim());
  const key = parts.pop();
  const requiredAlt = parts.includes('alt');
  const requiredCtrl = parts.includes('ctrl');
  const requiredShift = parts.includes('shift');
  if (requiredAlt !== event.altKey) return false;
  if (requiredCtrl !== event.ctrlKey) return false;
  if (requiredShift !== event.shiftKey) return false;
  return event.key.toLowerCase() === key;
};

const focusField = (selector) => {
  const el = document.querySelector(selector);
  if (el) {
    el.focus();
    if (el.select) el.select();
  }
};

const focusFirstEdit = () => {
  const editBtn =
    document.querySelector('.tx-row__edit') ||
    document.querySelector('.budget-row__edit') ||
    document.querySelector('.inv-row__edit');
  if (editBtn) editBtn.focus();
};

const triggerPrint = () => {
  window.print();
};

const triggerExport = () => {
  const btn = document.querySelector('#report-export');
  if (btn) btn.click();
};

export const initShortcuts = () => {
  loadShortcuts();
  bindForm();
  document.addEventListener('keydown', (event) => {
    if (shortcuts.add && matchShortcut(event, shortcuts.add)) {
      event.preventDefault();
      focusField('#tx-amount');
    } else if (shortcuts.edit && matchShortcut(event, shortcuts.edit)) {
      event.preventDefault();
      focusFirstEdit();
    } else if (shortcuts.print && matchShortcut(event, shortcuts.print)) {
      event.preventDefault();
      triggerPrint();
    } else if (shortcuts.export && matchShortcut(event, shortcuts.export)) {
      event.preventDefault();
      triggerExport();
    }
  });
};

const bindForm = () => {
  const form = document.querySelector('#shortcut-form');
  if (!form) return;
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const add = parseShortcut(form.querySelector('#shortcut-add')?.value || '');
    const edit = parseShortcut(form.querySelector('#shortcut-edit')?.value || '');
    const print = parseShortcut(form.querySelector('#shortcut-print')?.value || '');
    const exp = parseShortcut(form.querySelector('#shortcut-export')?.value || '');
    const next = { add, edit, print, export: exp };
    const conflicts = findConflicts(next);
    if (conflicts.length) {
      alert(`Conflicting shortcuts: ${conflicts.join(', ')}`);
      return;
    }
    shortcuts = next;
    saveShortcuts();
  });
  // preload fields
  form.querySelector('#shortcut-add').value = shortcuts.add;
  form.querySelector('#shortcut-edit').value = shortcuts.edit;
  form.querySelector('#shortcut-print').value = shortcuts.print;
  form.querySelector('#shortcut-export').value = shortcuts.export;
};

const saveShortcuts = () => {
  localStorage.setItem('moeShortcuts', JSON.stringify(shortcuts));
};

const loadShortcuts = () => {
  try {
    const saved = JSON.parse(localStorage.getItem('moeShortcuts') || '{}');
    shortcuts = { ...defaultShortcuts, ...saved };
  } catch (error) {
    shortcuts = { ...defaultShortcuts };
  }
};

const findConflicts = (map) => {
  const combos = Object.entries(map)
    .filter(([, combo]) => combo)
    .map(([action, combo]) => ({ action, combo: combo.toLowerCase() }));
  const seen = new Map();
  const conflicts = [];
  combos.forEach(({ action, combo }) => {
    if (seen.has(combo)) {
      conflicts.push(`${seen.get(combo)} & ${action}`);
    } else {
      seen.set(combo, action);
    }
  });
  return conflicts;
};
