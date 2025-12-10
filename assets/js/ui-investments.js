import { subscribe, getState, updateState } from './state.js';
import { saveInvestment, deleteInvestment } from './storage.js';
import { formatBRL, todayISO } from './utils.js';

const selectors = {
  form: '#inv-form',
  name: '#inv-name',
  type: '#inv-type',
  contribution: '#inv-contribution',
  contributionDate: '#inv-contribution-date',
  currentValue: '#inv-current-value',
  list: '#inv-list',
  empty: '#inv-empty',
  totalContribution: '#inv-total-contribution',
  totalCurrent: '#inv-total-current',
  totalDelta: '#inv-total-delta',
  breakdown: '#inv-breakdown',
  error: '#inv-error',
  submit: '#inv-submit',
  loadMore: '#inv-load-more',
  sort: '#inv-sort',
};

const local = {
  editingId: null,
  editingContributions: [],
  windowSize: 50,
  sortBy: 'date-desc',
};

export const initInvestmentsUI = () => {
  setDefaultDate();
  wireForm();
  subscribe(render);
  render(getState());
};

const setDefaultDate = () => {
  const dateInput = document.querySelector(selectors.contributionDate);
  if (dateInput && !dateInput.value) {
    dateInput.value = todayISO();
  }
};

const wireForm = () => {
  const form = document.querySelector(selectors.form);
  if (!form) return;

  applyTypeOptions(getState());
  document.querySelector(selectors.loadMore)?.addEventListener('click', () => {
    local.windowSize += 50;
    render(getState());
  });

  document.querySelector(selectors.sort)?.addEventListener('change', () => {
    local.sortBy = document.querySelector(selectors.sort)?.value || 'date-desc';
    render(getState());
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const payload = extractForm(form);
    if (!payload) {
      showError('Name is required; amounts must be zero or positive.');
      return;
    }

    try {
      if (local.editingId) {
        const toSave = { ...payload, id: local.editingId, contributions: local.editingContributions };
        const saved = await saveInvestment(toSave);
        const next = saved?.id ? saved : { ...toSave };
        const current = getState().investments || [];
        updateState({
          investments: current.map((inv) => (inv.id === local.editingId ? next : inv)),
        });
        local.editingId = null;
        local.editingContributions = [];
        setSubmitLabel('Add Position');
      } else {
        const saved = await saveInvestment(payload);
        const next = saved?.id ? saved : { ...payload, id: saved };
        const current = getState().investments || [];
        updateState({ investments: [next, ...current] });
      }
      form.reset();
      setDefaultDate();
      clearError();
    } catch (error) {
      console.error('Failed to save investment', error);
      showError('Could not save investment. Please try again.');
    }
  });
};

const render = (appState) => {
  const { investments = [] } = appState;
  applyTypeOptions(appState);
  const sorted = applySort(investments);
  const windowed = sorted.slice(0, local.windowSize);
  renderTotals(investments);
  renderBreakdown(investments);
  renderList(windowed, sorted.length > windowed.length);
  toggleEmpty(investments.length === 0);
};

const renderTotals = (investments) => {
  const totals = investments.reduce(
    (acc, inv) => {
      const contrib = sumContributions(inv.contributions);
      acc.contribution += contrib;
      acc.current += Number.isFinite(inv.currentValue) ? inv.currentValue : 0;
      return acc;
    },
    { contribution: 0, current: 0 }
  );
  const delta = totals.current - totals.contribution;

  setText(selectors.totalContribution, formatBRL(totals.contribution));
  setText(selectors.totalCurrent, formatBRL(totals.current));
  setText(selectors.totalDelta, formatBRL(delta));
};

const renderBreakdown = (investments) => {
  const container = document.querySelector(selectors.breakdown);
  if (!container) return;

  const map = new Map();
  investments.forEach((inv) => {
    const contrib = sumContributions(inv.contributions);
    const current = Number.isFinite(inv.currentValue) ? inv.currentValue : 0;
    const type = inv.type || 'other';
    const record = map.get(type) || { contrib: 0, current: 0 };
    record.contrib += contrib;
    record.current += current;
    map.set(type, record);
  });

  if (!map.size) {
    container.innerHTML = '<p class="placeholder">No breakdown yet.</p>';
    return;
  }

  container.innerHTML = Array.from(map.entries())
    .map(([type, values]) => {
      const delta = values.current - values.contrib;
      return `
        <div class="pill">
          <strong>${type}</strong>
          • Invested: ${formatBRL(values.contrib)}
          • Current: ${formatBRL(values.current)}
          • Δ ${formatBRL(delta)}
        </div>
      `;
    })
    .join('');
};

const renderList = (investments, hasMore = false) => {
  const container = document.querySelector(selectors.list);
  if (!container) return;

  if (!investments.length) {
    container.innerHTML = '';
    return;
  }

  container.innerHTML = investments
    .map((inv) => {
      const contrib = sumContributions(inv.contributions);
      const delta = (Number.isFinite(inv.currentValue) ? inv.currentValue : 0) - contrib;
      const status = delta >= 0 ? 'gain' : 'loss';
      const zeroValue = !inv.currentValue || inv.currentValue <= 0;

      return `
        <article class="inv-row">
          <div class="inv-row__head">
            <div class="inv-row__title">
              <span class="pill pill--${inv.type || 'other'}">${inv.type || 'other'}</span>
              <strong>${inv.name}</strong>
            </div>
            <div class="inv-row__actions">
              <button class="inv-row__edit" data-id="${inv.id}" title="Edit" aria-label="Edit investment"></button>
              <button class="inv-row__delete" data-id="${inv.id}" title="Delete" aria-label="Delete investment">x</button>
            </div>
          </div>
          <div class="inv-row__figures">
            <div>
              <p class="stat__label">Contributions</p>
              <p class="stat__value">${formatBRL(contrib)}</p>
            </div>
            <div>
              <p class="stat__label">Current Value</p>
              <p class="stat__value ${zeroValue ? 'text-danger' : ''}">${formatBRL(inv.currentValue || 0)}</p>
              ${zeroValue ? '<p class="stat__label">No valuation set</p>' : ''}
            </div>
            <div>
              <p class="stat__label">${status === 'gain' ? 'Gain' : 'Loss'}</p>
              <p class="stat__value ${status === 'gain' ? 'inv-gain' : 'inv-loss'}">${formatBRL(delta)}</p>
            </div>
          </div>
          ${renderContributionHistory(inv.contributions)}
        </article>
      `;
    })
    .join('');

  container.querySelectorAll('.inv-row__edit').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = Number(btn.dataset.id);
      startEdit(id);
    });
  });

  container.querySelectorAll('.inv-row__delete').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = Number(btn.dataset.id);
      try {
        await deleteInvestment(id);
        const current = getState().investments || [];
        updateState({ investments: current.filter((inv) => inv.id !== id) });
        if (local.editingId === id) {
          local.editingId = null;
          local.editingContributions = [];
          const form = document.querySelector(selectors.form);
          form?.reset();
          setDefaultDate();
          setSubmitLabel('Add Position');
          clearError();
        }
      } catch (error) {
        console.error('Failed to delete investment', error);
        showError('Could not delete investment. Try again.');
      }
    });
  });

  const loadMoreBtn = document.querySelector(selectors.loadMore);
  if (loadMoreBtn) {
    loadMoreBtn.style.display = hasMore ? 'inline-flex' : 'none';
  }
};

const toggleEmpty = (isEmpty) => {
  const el = document.querySelector(selectors.empty);
  if (!el) return;
  el.style.display = isEmpty ? 'grid' : 'none';
};

const extractForm = (form) => {
  const name = form.querySelector(selectors.name)?.value.trim();
  const type = form.querySelector(selectors.type)?.value || 'other';
  const contributionAmount = parseFloat(form.querySelector(selectors.contribution)?.value);
  const contributionDate = form.querySelector(selectors.contributionDate)?.value || todayISO();
  const currentValue = parseFloat(form.querySelector(selectors.currentValue)?.value);

  if (!name) return null;
  if ((contributionAmount ?? 0) < 0 || (currentValue ?? 0) < 0) return null;

  return {
    name,
    type,
    contributionAmount: Number.isNaN(contributionAmount) ? 0 : contributionAmount,
    contributionDate,
    currentValue: Number.isNaN(currentValue) ? 0 : currentValue,
  };
};

const sumContributions = (contributions = []) =>
  contributions.reduce((sum, entry) => sum + (entry.amount || 0), 0);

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
  const inv = (getState().investments || []).find((item) => item.id === id);
  if (!inv) return;

  local.editingId = id;
  local.editingContributions = inv.contributions || [];
  form.querySelector(selectors.name).value = inv.name;
  form.querySelector(selectors.type).value = inv.type || 'other';
  form.querySelector(selectors.currentValue).value = inv.currentValue ?? 0;
  const contribField = form.querySelector(selectors.contribution);
  if (contribField) contribField.value = '';
  setSubmitLabel('Update Position');
  clearError();
  form.querySelector(selectors.name).focus();
};

const renderContributionHistory = (contributions = []) => {
  if (!contributions.length) return '<div class="inv-history empty">No contribution history yet.</div>';
  const items = contributions
    .map(
      (c) => `
        <li>
          <span>${c.date}</span>
          <strong>${formatBRL(c.amount)}</strong>
        </li>
      `
    )
    .join('');
  return `<ul class="inv-history">${items}</ul>`;
};

const applyTypeOptions = (appState) => {
  const select = document.querySelector(selectors.type);
  if (!select) return;
  const current = select.value || 'other';
  const types = appState.settings?.investmentTypes || ['stock', 'fund', 'crypto', 'savings', 'other'];
  const options = types.map((t) => `<option value="${t}">${capitalize(t)}</option>`);
  select.innerHTML = options.join('');
  select.value = current;
};

const capitalize = (text) => text.charAt(0).toUpperCase() + text.slice(1);

const applySort = (investments) => {
  const mode = local.sortBy;
  const arr = [...investments];
  if (mode === 'value-desc') {
    arr.sort((a, b) => (b.currentValue || 0) - (a.currentValue || 0));
  } else if (mode === 'value-asc') {
    arr.sort((a, b) => (a.currentValue || 0) - (b.currentValue || 0));
  } else if (mode === 'type') {
    arr.sort((a, b) => (a.type || '').localeCompare(b.type || '') || (b.currentValue || 0) - (a.currentValue || 0));
  } else {
    arr.sort((a, b) => (a.id > b.id ? -1 : 1));
  }
  return arr;
};
