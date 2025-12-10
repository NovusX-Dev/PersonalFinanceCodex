import { subscribe, getState } from './state.js';
import { formatBRL, toMonthKey, lastMonthKeys, formatMonthLabel } from './utils.js';

const selectors = {
  monthly: '#report-monthly',
  category: '#report-category',
  investments: '#report-investments',
  forecast: '#forecast-list',
  printButton: '#report-print',
  exportButton: '#report-export',
};

export const initReportsUI = () => {
  wirePrint();
  wireExport();
  subscribe(render);
  render(getState());
};

const wirePrint = () => {
  const btn = document.querySelector(selectors.printButton);
  if (btn) {
    btn.addEventListener('click', () => window.print());
  }
};

const wireExport = () => {
  const btn = document.querySelector(selectors.exportButton);
  if (!btn) return;
  btn.addEventListener('click', () => {
    const state = getState();
    const csv = buildCsv(state);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `moe-budget-export-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  });
};

const render = (state) => {
  renderMonthly(state.transactions || []);
  renderCategory(state.transactions || []);
  renderInvestments(state.investments || []);
  renderForecast(state.transactions || []);
  announceTables();
};

const renderMonthly = (transactions) => {
  const container = document.querySelector(selectors.monthly);
  if (!container) return;

  const months = lastMonthKeys(6, true);
  const rows = months.map((key) => {
    const totals = transactions.reduce(
      (acc, tx) => {
        if (toMonthKey(tx.date) !== key) return acc;
        if (tx.type === 'income') acc.income += tx.amount || 0;
        if (tx.type === 'expense') acc.expense += tx.amount || 0;
        return acc;
      },
      { income: 0, expense: 0 }
    );
    return { key, ...totals, net: totals.income - totals.expense };
  });

  container.innerHTML = `
    <table class="report-table" aria-label="Monthly overview">
      <thead>
        <tr>
          <th scope="col">Month</th>
          <th scope="col">Income</th>
          <th scope="col">Expenses</th>
          <th scope="col">Net</th>
        </tr>
      </thead>
      <tbody>
        ${rows
          .map(
            (row) => `
          <tr>
            <td>${formatMonthLabel(row.key)}</td>
            <td>${formatBRL(row.income)}</td>
            <td>${formatBRL(row.expense)}</td>
            <td class="${row.net >= 0 ? 'text-success' : 'text-danger'}">${formatBRL(row.net)}</td>
          </tr>
        `
          )
          .join('')}
      </tbody>
    </table>
  `;
};

const renderCategory = (transactions) => {
  const container = document.querySelector(selectors.category);
  if (!container) return;

  const currentKey = lastMonthKeys(1, true)[0];
  const totals = new Map();
  transactions
    .filter((tx) => tx.type === 'expense' && toMonthKey(tx.date) === currentKey)
    .forEach((tx) => {
      const current = totals.get(tx.category) || 0;
      totals.set(tx.category, current + (tx.amount || 0));
    });

  if (!totals.size) {
    container.innerHTML = `<p class="placeholder">No expenses this month.</p>`;
    return;
  }

  container.innerHTML = `
    <table class="report-table" aria-label="Expense breakdown current month">
      <thead>
        <tr>
          <th scope="col">Category</th>
          <th scope="col">Spent</th>
        </tr>
      </thead>
      <tbody>
        ${Array.from(totals.entries())
          .map(
            ([category, amount]) => `
          <tr>
            <td>${category}</td>
            <td>${formatBRL(amount)}</td>
          </tr>
        `
          )
          .join('')}
      </tbody>
    </table>
  `;
};

const renderInvestments = (investments) => {
  const container = document.querySelector(selectors.investments);
  if (!container) return;

  if (!investments.length) {
    container.innerHTML = `<p class="placeholder">No investments recorded.</p>`;
    return;
  }

  container.innerHTML = `
    <table class="report-table" aria-label="Investment summary">
      <thead>
        <tr>
          <th scope="col">Name</th>
          <th scope="col">Type</th>
          <th scope="col">Contributions</th>
          <th scope="col">Current</th>
          <th scope="col">Δ</th>
        </tr>
      </thead>
      <tbody>
        ${investments
          .map((inv) => {
            const contrib = sumContributions(inv.contributions);
            const current = inv.currentValue || 0;
            const delta = current - contrib;
            return `
              <tr>
                <td>${inv.name}</td>
                <td>${inv.type || 'other'}</td>
                <td>${formatBRL(contrib)}</td>
                <td>${formatBRL(current)}</td>
                <td class="${delta >= 0 ? 'text-success' : 'text-danger'}">${formatBRL(delta)}</td>
              </tr>
            `;
          })
          .join('')}
      </tbody>
    </table>
  `;
};

const renderForecast = (transactions) => {
  const container = document.querySelector(selectors.forecast);
  if (!container) return;

  const months = lastMonthKeys(3, true);
  const sums = months.map((key) =>
    transactions.reduce(
      (acc, tx) => {
        if (toMonthKey(tx.date) !== key) return acc;
        if (tx.type === 'income') acc.income += tx.amount || 0;
        if (tx.type === 'expense') acc.expense += tx.amount || 0;
        return acc;
      },
      { income: 0, expense: 0 }
    )
  );

  const lastIncome = sums[sums.length - 1]?.income ?? 0;
  const lastExpense = sums[sums.length - 1]?.expense ?? 0;
  const slopeIncome = trend(sums.map((s) => s.income));
  const slopeExpense = trend(sums.map((s) => s.expense));

  const forecasts = lastMonthKeys(3, false).map((_, idx) => {
    const date = new Date();
    date.setMonth(date.getMonth() + idx + 1);
    const key = toMonthKey(date.toISOString().slice(0, 10));
    const income = Math.max(0, lastIncome + slopeIncome * (idx + 1));
    const expense = Math.max(0, lastExpense + slopeExpense * (idx + 1));
    const net = income - expense;
    return {
      key,
      income,
      expense,
      net,
    };
  });

  container.innerHTML = forecasts
    .map(
      (f) => `
        <li class="forecast-row">
          <div>
            <p class="forecast-month">${formatMonthLabel(f.key)}</p>
            <p class="stat__label">Based on 3-month trend</p>
          </div>
          <div class="forecast-figures">
            <span>Income: ${formatBRL(f.income)}</span>
            <span>Expenses: ${formatBRL(f.expense)}</span>
            <span class="${f.net >= 0 ? 'text-success' : 'text-danger'}">Net: ${formatBRL(f.net)}</span>
          </div>
        </li>
      `
    )
    .join('');
};

/**
 * Helpers
 */
const sumContributions = (contributions = []) =>
  contributions.reduce((sum, entry) => sum + (entry.amount || 0), 0);

const trend = (series = []) => {
  if (!series.length) return 0;
  if (series.length === 1) return 0;
  return (series[series.length - 1] - series[0]) / (series.length - 1);
};

const buildCsv = (state) => {
  const lines = [];
  lines.push('Section,Field,Value');

  const months = lastMonthKeys(6, true);
  months.forEach((key) => {
    const income = sumTransactions(state.transactions, key, 'income');
    const expense = sumTransactions(state.transactions, key, 'expense');
    lines.push(`Monthly,${formatMonthLabel(key)} Income,${income.toFixed(2)}`);
    lines.push(`Monthly,${formatMonthLabel(key)} Expense,${expense.toFixed(2)}`);
    lines.push(`Monthly,${formatMonthLabel(key)} Net,${(income - expense).toFixed(2)}`);
  });

  const currentKey = lastMonthKeys(1, true)[0];
  const categoryTotals = new Map();
  (state.transactions || [])
    .filter((tx) => tx.type === 'expense' && toMonthKey(tx.date) === currentKey)
    .forEach((tx) => {
      categoryTotals.set(tx.category, (categoryTotals.get(tx.category) || 0) + (tx.amount || 0));
    });
  categoryTotals.forEach((value, key) => {
    lines.push(`Category (${formatMonthLabel(currentKey)}),${key},${value.toFixed(2)}`);
  });

  (state.investments || []).forEach((inv) => {
    const contrib = sumContributions(inv.contributions);
    const current = inv.currentValue || 0;
    const delta = current - contrib;
    lines.push(`Investment,${inv.name} (${inv.type}),${delta.toFixed(2)}`);
  });

  return lines.join('\n');
};

const sumTransactions = (transactions = [], monthKey, type) =>
  transactions
    .filter((tx) => toMonthKey(tx.date) === monthKey && tx.type === type)
    .reduce((acc, tx) => acc + (tx.amount || 0), 0);

const announceTables = () => {
  const region = document.querySelector('#report-live');
  if (!region) return;
  region.textContent = 'Reports updated: monthly, category, investments, and forecast tables refreshed.';
};
