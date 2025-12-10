import { subscribe, getState, updateState } from './state.js';
import { saveBudgetRule, deleteBudgetRule } from './storage.js';
import { formatBRL, currentMonthKey, toMonthKey } from './utils.js';

const selectors = {
  form: '#budget-form',
  periodInput: '#budget-period',
  categoryInput: '#budget-category',
  amountInput: '#budget-amount',
  list: '#budget-list',
  loadMore: '#budget-load-more',
  empty: '#budget-empty',
  totalsPlanned: '#budget-total-planned',
  totalsActual: '#budget-total-actual',
  totalsDelta: '#budget-total-delta',
  error: '#budget-error',
  submit: '#budget-submit',
};

const local = {
  period: currentMonthKey(),
  editingId: null,
  windowSize: 50,
};

const LAST_BUDGET_CAT_KEY = 'mb_last_budget_category';

export const initBudgetUI = () => {
  setDefaultPeriod();
  wireForm();
  subscribe(render);
  render(getState());
};

const setDefaultPeriod = () => {
  const input = document.querySelector(selectors.periodInput);
  if (input && !input.value) {
    input.value = local.period;
  } else if (input) {
    local.period = input.value;
  }
};

const wireForm = () => {
  const form = document.querySelector(selectors.form);
  if (!form) return;

  form.addEventListener('submit', async (event) => {
    event.preventDefault();

    const payload = extractForm(form);
    if (!payload) {
      showError('Please enter category and planned amount > 0.');
      return;
    }

    try {
      if (local.editingId) {
        const updated = { ...payload, id: local.editingId };
        await saveBudgetRule(updated);
        const current = getState().budgetRules || [];
        updateState({
          budgetRules: current.map((r) => (r.id === local.editingId ? updated : r)),
        });
        local.editingId = null;
        setSubmitLabel('Add Budget');
      } else {
        const id = await saveBudgetRule(payload);
        const nextRule = { ...payload, id };
        const current = getState().budgetRules || [];
        updateState({ budgetRules: [nextRule, ...current] });
      }
      rememberLastCategory(payload.category);
      form.reset();
      setDefaultPeriod();
      clearError();
    } catch (error) {
      console.error('Failed to save budget rule', error);
      showError('Could not save budget rule. Try again.');
    }
  });

  const periodInput = document.querySelector(selectors.periodInput);
  if (periodInput) {
    periodInput.addEventListener('input', () => {
      local.period = periodInput.value || currentMonthKey();
      render(getState());
    });
  }
};

const render = (appState) => {
  const { budgetRules = [], transactions = [] } = appState;
  applyCategoriesOptions(appState);
  const rulesForPeriod = budgetRules.filter((rule) => rule.period === local.period);
  const actualByCategory = computeActuals(transactions, local.period);

  const sorted = rulesForPeriod.sort((a, b) => (a.period > b.period ? -1 : 1));
  renderTotals(sorted, actualByCategory);
  renderList(sorted, actualByCategory);
  toggleEmpty(sorted.length === 0);
};

const computeActuals = (transactions, periodKey) => {
  const actuals = new Map();
  transactions
    .filter((tx) => tx.type === 'expense' && toMonthKey(tx.date) === periodKey)
    .forEach((tx) => {
      const current = actuals.get(tx.category) || 0;
      actuals.set(tx.category, current + (tx.amount || 0));
    });
  return actuals;
};

const renderTotals = (rules, actuals) => {
  const planned = rules.reduce((sum, rule) => sum + (rule.plannedAmount || 0), 0);
  const actual = rules.reduce((sum, rule) => sum + (actuals.get(rule.category) || 0), 0);
  const delta = planned - actual;

  setText(selectors.totalsPlanned, formatBRL(planned));
  setText(selectors.totalsActual, formatBRL(actual));
  setText(selectors.totalsDelta, formatBRL(delta));
};

const renderList = (rules, actuals) => {
  const container = document.querySelector(selectors.list);
  if (!container) return;

  if (!rules.length) {
    container.innerHTML = '';
    return;
  }

  const rulesToShow = rules.slice(0, local.windowSize);

  container.innerHTML = rulesToShow
    .map((rule) => {
      const actual = actuals.get(rule.category) || 0;
      const ratio = rule.plannedAmount > 0 ? Math.min(actual / rule.plannedAmount, 1.5) : 0;
      const pct = Math.min(100, Math.round(ratio * 100));
      const status = actual > rule.plannedAmount ? 'over' : 'under';
      const delta = rule.plannedAmount - actual;

      return `
        <article class="budget-row">
          <div class="budget-row__head">
            <div>
              <p class="budget-row__category">${rule.category}</p>
              <p class="budget-row__period">${rule.period}</p>
            </div>
            <div class="budget-row__actions">
              <button class="budget-row__edit" data-id="${rule.id}" title="Edit" aria-label="Edit budget rule"></button>
              <button class="budget-row__delete" data-id="${rule.id}" title="Delete" aria-label="Delete budget rule">x</button>
            </div>
          </div>
          <div class="budget-row__figures">
            <div>
              <p class="stat__label">Planned</p>
              <p class="stat__value">${formatBRL(rule.plannedAmount)}</p>
            </div>
            <div>
              <p class="stat__label">Actual</p>
              <p class="stat__value">${formatBRL(actual)}</p>
            </div>
            <div>
              <p class="stat__label">${status === 'over' ? 'Over by' : 'Remaining'}</p>
              <p class="stat__value ${status === 'over' ? 'budget-over' : 'budget-under'}">${formatBRL(Math.abs(delta))}</p>
            </div>
          </div>
          <div class="budget-row__bar">
            <div class="budget-row__fill ${status === 'over' ? 'is-over' : ''}" style="width:${pct}%;"></div>
          </div>
          <div class="budget-row__legend">
            <span class="pill">Cap: ${formatBRL(rule.plannedAmount)}</span>
            <span class="pill">Spent: ${formatBRL(actual)}</span>
          </div>
        </article>
      `;
    })
    .join('');

  container.querySelectorAll('.budget-row__delete').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = Number(btn.dataset.id);
      try {
        await deleteBudgetRule(id);
        const current = getState().budgetRules || [];
        updateState({ budgetRules: current.filter((r) => r.id !== id) });
        if (local.editingId === id) {
          local.editingId = null;
          const form = document.querySelector(selectors.form);
          form?.reset();
          setDefaultPeriod();
          setSubmitLabel('Add Budget');
          clearError();
        }
      } catch (error) {
        console.error('Failed to delete budget rule', error);
        showError('Could not delete budget rule. Try again.');
      }
    });
  });

  container.querySelectorAll('.budget-row__edit').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = Number(btn.dataset.id);
      startEdit(id);
    });
  });

  const loadMoreBtn = document.querySelector(selectors.loadMore);
  if (loadMoreBtn) {
    loadMoreBtn.style.display = rules.length > rulesToShow.length ? 'inline-flex' : 'none';
    loadMoreBtn.onclick = () => {
      local.windowSize += 50;
      render(getState());
    };
  }
};

const toggleEmpty = (isEmpty) => {
  const el = document.querySelector(selectors.empty);
  if (!el) return;
  el.style.display = isEmpty ? 'grid' : 'none';
};

const extractForm = (form) => {
  const period = form.querySelector(selectors.periodInput)?.value || currentMonthKey();
  const category = form.querySelector(selectors.categoryInput)?.value.trim();
  const amountRaw = parseFloat(form.querySelector(selectors.amountInput)?.value);

  if (!category || Number.isNaN(amountRaw) || amountRaw <= 0) return null;

  return {
    period,
    category,
    plannedAmount: Math.max(0, Math.round(amountRaw * 100) / 100),
  };
};

const setText = (selector, text) => {
  const el = document.querySelector(selector);
  if (el) el.textContent = text;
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

const setSubmitLabel = (text) => {
  const btn = document.querySelector(selectors.submit);
  if (btn) btn.textContent = text;
};

const startEdit = (id) => {
  const form = document.querySelector(selectors.form);
  if (!form) return;
  const rule = (getState().budgetRules || []).find((r) => r.id === id);
  if (!rule) return;

  local.editingId = id;
  form.querySelector(selectors.periodInput).value = rule.period;
  form.querySelector(selectors.categoryInput).value = rule.category;
  form.querySelector(selectors.amountInput).value = rule.plannedAmount;
  setSubmitLabel('Update Budget');
  clearError();
  form.querySelector(selectors.categoryInput).focus();
};

const applyCategoriesOptions = (state) => {
  const categories = state.settings?.categories || [];
  const catSelect = document.querySelector(selectors.categoryInput);
  if (catSelect) {
    const existing = catSelect.value;
    const names = categories.map((c) => c.name);
    const options = [`<option value="">Select category</option>`, ...names.map((name) => `<option value="${name}">${name}</option>`)];
    if (existing && !names.includes(existing)) {
      options.push(`<option value="${existing}">${existing}</option>`);
    }
    catSelect.innerHTML = options.join('');
    const last = loadLastCategory();
    if (!local.editingId && last && categories.find((c) => c.name === last)) {
      catSelect.value = last;
    }
  }
};

const rememberLastCategory = (category) => {
  if (!category) return;
  try {
    localStorage.setItem(LAST_BUDGET_CAT_KEY, category);
  } catch (e) {
    /* ignore */
  }
};

const loadLastCategory = () => {
  try {
    return localStorage.getItem(LAST_BUDGET_CAT_KEY) || '';
  } catch (e) {
    return '';
  }
};
