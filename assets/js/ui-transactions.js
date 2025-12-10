import { subscribe, getState, updateState } from './state.js';
import {
  addTransaction,
  deleteTransaction,
  updateTransaction,
  upsertTxContribution,
  removeTxContribution,
  listInvestments,
} from './storage.js';
import { formatBRL, todayISO, formatMonthLabel } from './utils.js';

const selectors = {
  form: '#tx-form',
  type: '#tx-type',
  category: '#tx-category',
  subCategory: '#tx-subcategory',
  position: '#tx-position',
  positionWrap: '#tx-position-wrap',
  amount: '#tx-amount',
  date: '#tx-date',
  notes: '#tx-notes',
  filterForm: '#tx-filter-form',
  filterType: '#tx-filter-type',
  filterCategory: '#tx-filter-category',
  filterFrom: '#tx-filter-from',
  filterTo: '#tx-filter-to',
  list: '#tx-list',
  totalsIncome: '#tx-total-income',
  totalsExpense: '#tx-total-expense',
  totalsNet: '#tx-total-net',
  emptyState: '#tx-empty',
  error: '#tx-error',
  submit: '#tx-submit',
  subcategorySelect: '#tx-subcategory',
};

const state = {
  filters: {
    type: 'all',
    category: 'all',
    from: '',
    to: '',
  },
  sortBy: 'date-desc',
  windowSize: 50,
  editingId: null,
  collapsedMonths: new Set(),
};

const LAST_TX_CAT_KEY = 'mb_last_tx_category';
const LAST_TX_SUB_KEY = 'mb_last_tx_subcategory';

/**
 * Initialize transactions UI: wire listeners and subscribe to state.
 */
export const initTransactionsUI = () => {
  wireForm();
  wireFilters();
  subscribe(render);
  render(getState());
};

const wireForm = () => {
  const form = document.querySelector(selectors.form);
  if (!form) return;

  applyCategoriesOptions(getState());
  applyPositionOptions(getState());
  togglePositionField(form.querySelector(selectors.type)?.value);
  toggleCategoryFields(form.querySelector(selectors.type)?.value);

  const amountInput = form.querySelector(selectors.amount);
  const dateInput = form.querySelector(selectors.date);
  if (dateInput && !dateInput.value) {
    dateInput.value = todayISO();
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const payload = extractForm(form);
    if (!payload) {
      showError('Please enter category and amount > 0.');
      return;
    }

    try {
      let nextTx;
      if (state.editingId) {
        nextTx = { ...payload, id: state.editingId };
        await updateTransaction(nextTx);
        await reconcileInvestmentLink(getState().transactions.find((t) => t.id === state.editingId), nextTx);
        const current = getState().transactions || [];
        updateState({
          transactions: current
            .map((tx) => (tx.id === state.editingId ? nextTx : tx))
            .sort(sortByDateDesc),
        });
        state.editingId = null;
        setSubmitLabel('Add Transaction');
      } else {
        const id = await addTransaction(payload);
        nextTx = { ...payload, id };
        const current = getState().transactions || [];
        updateState({ transactions: [nextTx, ...current].sort(sortByDateDesc) });
        await reconcileInvestmentLink(null, nextTx);
      }
      rememberLastSelections(payload.category, payload.subCategory);
      form.reset();
      if (dateInput) dateInput.value = todayISO();
      if (amountInput) amountInput.focus();
      clearError();
    } catch (error) {
      console.error('Failed to save transaction', error);
      showError('Could not save transaction. Please try again.');
    }
  });
};

const wireFilters = () => {
  const filterForm = document.querySelector(selectors.filterForm);
  if (!filterForm) return;

  filterForm.addEventListener('input', () => {
    state.filters.type = document.querySelector(selectors.filterType)?.value || 'all';
    state.filters.category = document.querySelector(selectors.filterCategory)?.value || 'all';
    state.filters.from = document.querySelector(selectors.filterFrom)?.value || '';
    state.filters.to = document.querySelector(selectors.filterTo)?.value || '';
    const sort = document.querySelector('#tx-sort')?.value || 'date-desc';
    state.sortBy = sort;
    state.windowSize = 50;
    render(getState());
  });

  document.querySelector('#tx-sort')?.addEventListener('change', () => {
    state.sortBy = document.querySelector('#tx-sort')?.value || 'date-desc';
    state.windowSize = 50;
    render(getState());
  });

  document.querySelectorAll('.tx-quick .chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      applyQuickFilter(chip.dataset.quick);
    });
  });

  document.querySelector('#tx-jump-latest')?.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  document.querySelector('#tx-load-more')?.addEventListener('click', () => {
    state.windowSize += 50;
    render(getState());
  });
};

const render = (appState) => {
  const { transactions = [] } = appState;
  applyCategoriesOptions(appState);
  applyPositionOptions(appState);
  toggleCategoryFields(document.querySelector(selectors.type)?.value);
  const filtered = applyFilters(transactions);
  const sorted = applySort(filtered);
  const windowed = sorted.slice(0, state.windowSize);
  renderList(windowed);
  renderTotals(filtered);
  toggleEmptyState(filtered.length === 0);
  renderMonthAnchors(sorted);
};

const applyFilters = (transactions) => {
  return transactions
    .filter((tx) => {
      if (state.filters.type !== 'all' && tx.type !== state.filters.type) return false;
      if (state.filters.category !== 'all' && tx.category !== state.filters.category) return false;
      if (state.filters.from && tx.date < state.filters.from) return false;
      if (state.filters.to && tx.date > state.filters.to) return false;
      return true;
    })
    .sort(sortByDateDesc);
};

const applySort = (transactions) => {
  const mode = state.sortBy;
  const sorted = [...transactions];
  if (mode === 'date-asc') {
    sorted.sort((a, b) => (a.date > b.date ? 1 : -1));
  } else if (mode === 'amount-desc') {
    sorted.sort((a, b) => (b.amount || 0) - (a.amount || 0));
  } else if (mode === 'amount-asc') {
    sorted.sort((a, b) => (a.amount || 0) - (b.amount || 0));
  } else if (mode === 'type') {
    sorted.sort((a, b) => a.type.localeCompare(b.type) || (b.date > a.date ? 1 : -1));
  } else {
    sorted.sort(sortByDateDesc);
  }
  return sorted;
};

const groupByMonth = (transactions) => {
  const map = new Map();
  transactions.forEach((tx) => {
    const key = tx.date?.slice(0, 7) || 'unknown';
    if (!map.has(key)) {
      map.set(key, []);
    }
    map.get(key).push(tx);
  });
  return Array.from(map.entries())
    .map(([key, items]) => ({
      key,
      label: formatMonthLabel(key),
      items,
    }))
    .sort((a, b) => (a.key > b.key ? -1 : 1));
};

const renderList = (transactions) => {
  const container = document.querySelector(selectors.list);
  if (!container) return;

  if (!transactions.length) {
    container.innerHTML = '';
    return;
  }

  const grouped = groupByMonth(transactions);
  container.innerHTML = grouped
    .map(
      (group) => `
        <div class="tx-group" data-month="${group.key}">
          <div class="tx-group__header" data-toggle="${group.key}">
            <span class="tx-group__title">${group.label}</span>
            <span class="tx-group__count">${group.items.length} item(s)</span>
          </div>
          <div class="tx-group__body" ${state.collapsedMonths.has(group.key) ? 'style="display:none;"' : ''}>
            ${group.items
              .map(
                (tx) => `
              <article class="tx-row">
                <div class="tx-row__main">
                  <div class="tx-row__title">
                    <span class="pill pill--${tx.type}">${formatTypeLabel(tx.type)}</span>
                    <strong>${tx.category}</strong>
                    ${tx.subCategory ? `<span class="tx-row__sub">${tx.subCategory}</span>` : ''}
                    ${tx.positionId ? `<span class="pill pill--muted">${findPositionName(tx.positionId)}</span>` : ''}
                  </div>
                  <div class="tx-row__meta">${tx.date}</div>
                  ${tx.notes ? `<div class="tx-row__notes">${tx.notes}</div>` : ''}
                </div>
                <div class="tx-row__amount tx-row__amount--${tx.type}">${formatBRL(tx.amount)}</div>
                <div class="tx-row__actions">
                  <button class="tx-row__edit" data-id="${tx.id}" title="Edit" aria-label="Edit transaction"></button>
                  <button class="tx-row__delete" data-id="${tx.id}" title="Delete" aria-label="Delete transaction">x</button>
                </div>
              </article>
            `
              )
              .join('')}
          </div>
        </div>
      `
    )
    .join('');

  container.querySelectorAll('.tx-row__edit').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = Number(btn.dataset.id);
      startEdit(id);
    });
  });

  container.querySelectorAll('.tx-row__delete').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = Number(btn.dataset.id);
      try {
        const currentTx = (getState().transactions || []).find((t) => t.id === id);
        await deleteTransaction(id);
        await reconcileInvestmentLink(currentTx, null);
        const current = getState().transactions || [];
        updateState({ transactions: current.filter((tx) => tx.id !== id) });
        if (state.editingId === id) {
          state.editingId = null;
          setSubmitLabel('Add Transaction');
          clearError();
          const form = document.querySelector(selectors.form);
          form?.reset();
        }
      } catch (error) {
        console.error('Failed to delete transaction', error);
        showError('Could not delete transaction. Please try again.');
      }
    });
  });

  container.querySelectorAll('[data-toggle]').forEach((header) => {
    header.addEventListener('click', () => {
      const key = header.dataset.toggle;
      const body = header.parentElement.querySelector('.tx-group__body');
      const isCollapsed = body?.style.display === 'none';
      if (body) body.style.display = isCollapsed ? 'grid' : 'none';
      if (isCollapsed) state.collapsedMonths.delete(key);
      else state.collapsedMonths.add(key);
    });
  });
};

const renderTotals = (transactions) => {
  const income = sumByType(transactions, 'income');
  const expense = sumByType(transactions, 'expense');
  const net = income - expense;

  setText(selectors.totalsIncome, formatBRL(income));
  setText(selectors.totalsExpense, formatBRL(expense));
  setText(selectors.totalsNet, formatBRL(net));
};

const toggleEmptyState = (isEmpty) => {
  const empty = document.querySelector(selectors.emptyState);
  if (!empty) return;
  empty.style.display = isEmpty ? 'grid' : 'none';
};

/**
 * Helpers
 */
const extractForm = (form) => {
  const type = form.querySelector(selectors.type)?.value || 'income';
  const categoryRaw = form.querySelector(selectors.category)?.value.trim();
  const category = type === 'investment' ? 'Investment' : categoryRaw;
  const positionIdRaw = form.querySelector(selectors.position)?.value || '';
  const positionId = Number.isFinite(Number(positionIdRaw)) ? Number(positionIdRaw) : '';
  const subCategory = form.querySelector(selectors.subCategory)?.value.trim();
  const amountRaw = parseFloat(form.querySelector(selectors.amount)?.value);
  const date = form.querySelector(selectors.date)?.value || todayISO();
  const notes = form.querySelector(selectors.notes)?.value.trim();

  if ((type !== 'investment' && !category) || Number.isNaN(amountRaw) || amountRaw <= 0) {
    return null;
  }

  return {
    type,
    category,
    positionId: type === 'investment' ? positionId || undefined : undefined,
    subCategory: type === 'investment' ? undefined : subCategory || undefined,
    amount: Math.max(0, Math.round(amountRaw * 100) / 100),
    date,
    notes: notes || undefined,
  };
};

const setText = (selector, text) => {
  const el = document.querySelector(selector);
  if (el) el.textContent = text;
};

const sumByType = (transactions, type) =>
  transactions.filter((tx) => tx.type === type).reduce((acc, tx) => acc + (tx.amount || 0), 0);

const sortByDateDesc = (a, b) => (a.date > b.date ? -1 : a.date < b.date ? 1 : 0);

const applyCategoriesOptions = (appState) => {
  const categories = appState.settings?.categories || [];
  const catSelect = document.querySelector(selectors.category);
  const lastCat = loadLastSelection(LAST_TX_CAT_KEY);
  const subSelect = document.querySelector(selectors.subCategory);

  if (catSelect) {
    const existingValue = catSelect.value;
    const categoryNames = categories.map((c) => c.name);
    const options = [`<option value="">Select category</option>`, ...categoryNames.map((name) => `<option value="${name}">${name}</option>`)];
    if (existingValue && !categoryNames.includes(existingValue)) {
      options.push(`<option value="${existingValue}">${existingValue}</option>`);
    }
    catSelect.innerHTML = options.join('');
    if (existingValue && options.some((opt) => opt.includes(`value="${existingValue}"`))) {
      catSelect.value = existingValue;
    } else if (!state.editingId && lastCat && categories.find((c) => c.name === lastCat)) {
      catSelect.value = lastCat;
    }
  }
  updateSubcategoryOptions(categories, catSelect?.value || '', subSelect);

  if (catSelect && !catSelect.dataset.wired) {
    catSelect.dataset.wired = 'true';
    catSelect.addEventListener('change', () => {
      const currentCat = catSelect.value || '';
      updateSubcategoryOptions(getState().settings?.categories || [], currentCat, subSelect);
      rememberLastSelections(currentCat, '');
      if (!catSelect.value) clearLastSelection(LAST_TX_SUB_KEY);
    });
  }

  const filterSelect = document.querySelector(selectors.filterCategory);
  if (filterSelect) {
    const current = filterSelect.value || 'all';
    const allNames = new Set(categories.map((c) => c.name));
    (appState.transactions || []).forEach((tx) => {
      if (tx.category) allNames.add(tx.category);
    });
    filterSelect.innerHTML = `<option value="all">All</option>${Array.from(allNames)
      .map((name) => `<option value="${name}">${name}</option>`)
      .join('')}`;
    filterSelect.value = current;
  }
};

const updateSubcategoryOptions = (categories, selectedCat, subSelect) => {
  if (!subSelect) return;
  const subs = categories.find((c) => c.name === selectedCat)?.subCategories || [];
  const existingSub = subSelect.value;
  subSelect.innerHTML = `<option value="">Select sub-category (optional)</option>${subs.map((s) => `<option value="${s}">${s}</option>`).join('')}`;
  const lastSub = loadLastSelection(LAST_TX_SUB_KEY);
  if (existingSub && subs.includes(existingSub)) {
    subSelect.value = existingSub;
  } else if (lastSub && subs.includes(lastSub)) {
    subSelect.value = lastSub;
  } else {
    subSelect.value = '';
  }
};

const showError = (msg) => {
  const el = document.querySelector(selectors.error);
  if (el) {
    el.textContent = msg;
    el.style.display = 'block';
  }
};

const clearError = () => {
  const el = document.querySelector(selectors.error);
  if (el) {
    el.textContent = '';
    el.style.display = 'none';
  }
};

const setSubmitLabel = (label) => {
  const btn = document.querySelector(selectors.submit);
  if (btn) btn.textContent = label;
};

const startEdit = (id) => {
  const form = document.querySelector(selectors.form);
  if (!form) return;
  const tx = (getState().transactions || []).find((t) => t.id === id);
  if (!tx) return;

  state.editingId = id;
  form.querySelector(selectors.type).value = tx.type;
  form.querySelector(selectors.category).value = tx.category;
  const pos = form.querySelector(selectors.position);
  if (pos) pos.value = tx.positionId || '';
  const sub = form.querySelector(selectors.subCategory);
  if (sub) sub.value = tx.subCategory || '';
  form.querySelector(selectors.amount).value = tx.amount;
  form.querySelector(selectors.date).value = tx.date;
  const notes = form.querySelector(selectors.notes);
  if (notes) notes.value = tx.notes || '';
  setSubmitLabel('Update Transaction');
  clearError();
  form.querySelector(selectors.category).focus();
};

const rememberLastSelections = (category, subCategory) => {
  if (category) {
    saveLastSelection(LAST_TX_CAT_KEY, category);
  }
  if (subCategory) {
    saveLastSelection(LAST_TX_SUB_KEY, subCategory);
  } else {
    clearLastSelection(LAST_TX_SUB_KEY);
  }
};

const saveLastSelection = (key, value) => {
  try {
    localStorage.setItem(key, value);
  } catch (e) {
    /* ignore */
  }
};

const clearLastSelection = (key) => {
  try {
    localStorage.removeItem(key);
  } catch (e) {
    /* ignore */
  }
};

const loadLastSelection = (key) => {
  try {
    return localStorage.getItem(key) || '';
  } catch (e) {
    return '';
  }
};

const formatTypeLabel = (type) => {
  if (type === 'investment') return 'Investment cashflow';
  return type.charAt(0).toUpperCase() + type.slice(1);
};

const findPositionName = (id) => {
  const investments = getState().investments || [];
  const match = investments.find((inv) => Number(inv.id) === Number(id));
  const typeLabel = match?.type ? ` (${match.type})` : '';
  return match?.name ? `${match.name}${typeLabel}` : `Position #${id}`;
};

const renderMonthAnchors = (transactions) => {
  const anchorContainer = document.querySelector('#tx-month-anchors');
  if (!anchorContainer) return;
  const months = Array.from(
    new Set(transactions.map((tx) => tx.date?.slice(0, 7)).filter(Boolean))
  ).sort((a, b) => (a > b ? -1 : 1));
  if (!months.length) {
    anchorContainer.innerHTML = '';
    return;
  }
  anchorContainer.innerHTML = months
    .map((m) => `<button type="button" class="chip" data-anchor="${m}">${formatMonthLabel(m)}</button>`)
    .join('');
  anchorContainer.querySelectorAll('[data-anchor]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.filters.from = `${btn.dataset.anchor}-01`;
      state.filters.to = '';
      const fromInput = document.querySelector(selectors.filterFrom);
      const toInput = document.querySelector(selectors.filterTo);
      if (fromInput) fromInput.value = state.filters.from;
      if (toInput) toInput.value = '';
      state.windowSize = 50;
      render(getState());
    });
  });
};

const applyPositionOptions = (appState) => {
  const select = document.querySelector(selectors.position);
  const wrap = document.querySelector(selectors.positionWrap);
  if (!select || !wrap) return;

  const positions = appState.investments || [];
  const current = select.value;
  select.innerHTML = `<option value="">Unlinked</option>${positions
    .map((p) => `<option value="${p.id}">${p.name}</option>`)
    .join('')}`;
  if (current) select.value = current;

  const typeSelect = document.querySelector(selectors.type);
  const type = typeSelect?.value;
  togglePositionField(type);
  toggleCategoryFields(type);

  if (typeSelect && !typeSelect.dataset.positionWired) {
    typeSelect.dataset.positionWired = 'true';
    typeSelect.addEventListener('change', () => {
      togglePositionField(typeSelect.value);
      toggleCategoryFields(typeSelect.value);
    });
  }
};

const togglePositionField = (type) => {
  const wrap = document.querySelector(selectors.positionWrap);
  if (!wrap) return;
  const isInv = type === 'investment';
  wrap.classList.toggle('is-visible', isInv);
  const positionSelect = document.querySelector(selectors.position);
  if (positionSelect) {
    positionSelect.disabled = !isInv;
    if (!isInv) positionSelect.value = '';
  }
};

const toggleCategoryFields = (type) => {
  const cat = document.querySelector(selectors.category);
  const sub = document.querySelector(selectors.subCategory);
  const isInv = type === 'investment';
  if (cat) {
    cat.disabled = isInv;
    if (isInv) cat.value = '';
  }
  if (sub) {
    sub.disabled = isInv;
    if (isInv) sub.value = '';
  }
};

const reconcileInvestmentLink = async (prevTx, nextTx) => {
  try {
    if (prevTx?.type === 'investment' && prevTx.positionId) {
      const updatedInv = await removeTxContribution({
        positionId: prevTx.positionId,
        txId: prevTx.id,
      });
      if (updatedInv) {
        const current = getState().investments || [];
        const exists = current.some((inv) => inv.id === updatedInv.id);
        updateState({
          investments: exists ? current.map((inv) => (inv.id === updatedInv.id ? updatedInv : inv)) : [...current, updatedInv],
        });
      }
    }

    if (nextTx?.type === 'investment' && nextTx.positionId) {
      const updatedInv = await upsertTxContribution({
        positionId: nextTx.positionId,
        txId: nextTx.id,
        amount: nextTx.amount,
        date: nextTx.date,
      });
      if (updatedInv) {
        const current = getState().investments || [];
        const exists = current.some((inv) => inv.id === updatedInv.id);
        updateState({
          investments: exists ? current.map((inv) => (inv.id === updatedInv.id ? updatedInv : inv)) : [...current, updatedInv],
        });
      }
    }
    // Always refresh investments from DB to reflect current values after adjustments
    const fresh = await listInvestments();
    updateState({ investments: fresh });
  } catch (error) {
    console.error('Failed to reconcile investment link for transaction', error);
  }
};
const applyQuickFilter = (key) => {
  const now = new Date();
  const formatISO = (date) => date.toISOString().slice(0, 10);
  const startOfMonth = (year, monthIndex) => formatISO(new Date(year, monthIndex, 1));
  const endOfMonth = (year, monthIndex) => formatISO(new Date(year, monthIndex + 1, 0));

  if (key === 'month') {
    state.filters.from = startOfMonth(now.getFullYear(), now.getMonth());
    state.filters.to = endOfMonth(now.getFullYear(), now.getMonth());
  } else if (key === 'last') {
    const year = now.getFullYear();
    const month = now.getMonth() - 1;
    state.filters.from = startOfMonth(year, month);
    state.filters.to = endOfMonth(year, month);
  } else if (key === 'ytd') {
    state.filters.from = `${now.getFullYear()}-01-01`;
    state.filters.to = formatISO(now);
  } else if (key === 'clear') {
    state.filters = { ...state.filters, from: '', to: '', category: 'all', type: 'all' };
    const cat = document.querySelector(selectors.filterCategory);
    const type = document.querySelector(selectors.filterType);
    if (cat) cat.value = 'all';
    if (type) type.value = 'all';
  }

  const fromInput = document.querySelector(selectors.filterFrom);
  const toInput = document.querySelector(selectors.filterTo);
  if (fromInput) fromInput.value = state.filters.from;
  if (toInput) toInput.value = state.filters.to;
  state.windowSize = 50;
  render(getState());
};
