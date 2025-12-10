import { subscribe, getState, updateState } from './state.js';
import { updateSettings } from './storage.js';
import { formatBRL, toMonthKey, formatMonthLabel, setCurrencyCode } from './utils.js';

const selectors = {
  income: '#dash-income',
  expense: '#dash-expense',
  net: '#dash-net',
  incomeTag: '#dash-income-tag',
  expenseTag: '#dash-expense-tag',
  netFill: '#dash-net-fill',
  level: '#dash-level',
  levelLabel: '#dash-level-label',
  xpFill: '#dash-xp-fill',
  chartIncomeExpense: '#chart-income-expense',
  chartExpenseBreakdown: '#chart-expense-breakdown',
  settingsForm: '#settings-form',
  settingsXp: '#settings-xp',
  settingsError: '#settings-error',
  settingsCurrency: '#settings-currency',
  settingsWeek: '#settings-week',
  settingsSmooth: '#settings-smooth',
};

let incomeExpenseChart = null;
let expenseBreakdownChart = null;

export const initDashboardUI = () => {
  wireSettings();
  subscribe(render);
  render(getState());
};

const render = (state) => {
  renderKpis(state);
  populateSettings(state.settings);
  renderIncomeExpenseChart(state.transactions || [], state.settings);
  renderExpenseBreakdownChart(state.transactions || []);
  announceCharts(state);
};

const renderKpis = (state) => {
  const { transactions = [], settings } = state;
  const now = new Date();
  const currentMonthKey = toMonthKey(now.toISOString().slice(0, 10));
  const currentYear = now.getFullYear();

  const kpis = transactions.reduce(
    (acc, tx) => {
      const year = new Date(tx.date).getFullYear();
      if (year === currentYear) {
        if (tx.type === 'income') acc.incomeYtd += tx.amount || 0;
        if (tx.type === 'expense') acc.expenseYtd += tx.amount || 0;
      }
      if (toMonthKey(tx.date) === currentMonthKey) {
        if (tx.type === 'income') acc.incomeMonth += tx.amount || 0;
        if (tx.type === 'expense') acc.expenseMonth += tx.amount || 0;
      }
      return acc;
    },
    { incomeYtd: 0, expenseYtd: 0, incomeMonth: 0, expenseMonth: 0 }
  );

  const netMonth = kpis.incomeMonth - kpis.expenseMonth;
  const netYtd = kpis.incomeYtd - kpis.expenseYtd;

  setText(selectors.income, formatBRL(kpis.incomeMonth));
  setText(selectors.expense, formatBRL(kpis.expenseMonth));
  setText(selectors.net, formatBRL(netMonth));
  setText(selectors.incomeTag, `YTD ${formatBRL(kpis.incomeYtd)}`);
  setText(selectors.expenseTag, `YTD ${formatBRL(kpis.expenseYtd)}`);
  setTooltip(selectors.income, 'Sum of income for current month');
  setTooltip(selectors.expense, 'Sum of expenses for current month');
  setTooltip(selectors.net, 'Current month net (income - expenses)');

  const netRatio = kpis.incomeMonth > 0 ? Math.max(0, Math.min(1, netMonth / kpis.incomeMonth)) : 0;
  setWidth(selectors.netFill, `${Math.round(netRatio * 100)}%`);

  const { levelLabel, levelText, xpProgress } = computeLevel(netYtd, settings);
  setText(selectors.levelLabel, levelLabel);
  setText(selectors.level, levelText);
  setWidth(selectors.xpFill, `${Math.round(xpProgress * 100)}%`);
  setTooltip(selectors.level, 'XP based on net YTD vs thresholds');
};

const computeLevel = (netYtd, settings) => {
  const thresholds = Array.isArray(settings?.xpThresholds) && settings.xpThresholds.length
    ? settings.xpThresholds.slice().sort((a, b) => a - b)
    : [0, 5000, 20000, 50000, 100000];

  let levelIndex = 0;
  for (let i = 0; i < thresholds.length; i += 1) {
    if (netYtd >= thresholds[i]) levelIndex = i;
  }

  const current = thresholds[levelIndex] ?? 0;
  const next = thresholds[levelIndex + 1] ?? current + 25000;
  const progress = netYtd <= current ? 0 : Math.min(1, (netYtd - current) / (next - current || 1));

  return {
    levelLabel: `Level ${levelIndex + 1}`,
    levelText: `Net XP: ${formatBRL(netYtd)}`,
    xpProgress: progress,
  };
};

const renderIncomeExpenseChart = (transactions, settings) => {
  const data = groupByMonth(transactions, 6);
  const labels = data.map((d) => d.label);
  const incomeData = data.map((d) => d.income);
  const expenseData = data.map((d) => d.expense);
  const smooth = settings?.chartSmoothing !== false;

  const ctx = document.querySelector(selectors.chartIncomeExpense);
  if (!ctx || !window.Chart) return;

  const hasData = incomeData.some((v) => v > 0) || expenseData.some((v) => v > 0);
  if (!hasData) {
    if (incomeExpenseChart) {
      incomeExpenseChart.destroy();
      incomeExpenseChart = null;
    }
    setChartEmpty(selectors.chartIncomeExpense, 'No data for the last 6 months yet.', true);
    return;
  }
  setChartEmpty(selectors.chartIncomeExpense, '', false);

  if (incomeExpenseChart) {
    incomeExpenseChart.data.labels = labels;
    incomeExpenseChart.data.datasets[0].data = incomeData;
    incomeExpenseChart.data.datasets[1].data = expenseData;
    incomeExpenseChart.data.datasets[0].tension = smooth ? 0.25 : 0;
    incomeExpenseChart.data.datasets[1].tension = smooth ? 0.25 : 0;
    incomeExpenseChart.update();
    return;
  }

  incomeExpenseChart = new window.Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [
        {
          label: 'Income',
          data: incomeData,
          borderColor: '#6cf1ff',
          backgroundColor: 'rgba(108, 241, 255, 0.2)',
          tension: smooth ? 0.25 : 0,
          fill: true,
        },
        {
          label: 'Expenses',
          data: expenseData,
          borderColor: '#ff7b7b',
          backgroundColor: 'rgba(255, 123, 123, 0.18)',
          tension: smooth ? 0.25 : 0,
          fill: true,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { labels: { color: '#e8eefc' } },
      },
      scales: {
        x: { ticks: { color: '#8aa2c0' }, grid: { color: 'rgba(255,255,255,0.05)' } },
        y: { ticks: { color: '#8aa2c0' }, grid: { color: 'rgba(255,255,255,0.05)' } },
      },
    },
  });
};

const renderExpenseBreakdownChart = (transactions) => {
  const nowKey = toMonthKey(new Date().toISOString().slice(0, 10));
  const categories = new Map();

  transactions
    .filter((tx) => tx.type === 'expense' && toMonthKey(tx.date) === nowKey)
    .forEach((tx) => {
      const current = categories.get(tx.category) || 0;
      categories.set(tx.category, current + (tx.amount || 0));
    });

  const labels = Array.from(categories.keys());
  const data = Array.from(categories.values());

  const ctx = document.querySelector(selectors.chartExpenseBreakdown);
  if (!ctx || !window.Chart) return;

  if (!data.length) {
    if (expenseBreakdownChart) {
      expenseBreakdownChart.destroy();
      expenseBreakdownChart = null;
    }
    setChartEmpty(selectors.chartExpenseBreakdown, 'No expenses this month yet.', true);
    return;
  }
  setChartEmpty(selectors.chartExpenseBreakdown, '', false);

  if (expenseBreakdownChart) {
    expenseBreakdownChart.data.labels = labels;
    expenseBreakdownChart.data.datasets[0].data = data;
    expenseBreakdownChart.update();
    return;
  }

  expenseBreakdownChart = new window.Chart(ctx, {
    type: 'doughnut',
    data: {
      labels,
      datasets: [
        {
          data,
          backgroundColor: ['#6cf1ff', '#8a7bff', '#ff7b7b', '#54e1a6', '#f7c948', '#ff9f68'],
          borderColor: '#0c1117',
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: 'bottom',
          labels: { color: '#e8eefc' },
        },
      },
    },
  });
};

/**
 * Helpers
 */
const groupByMonth = (transactions, monthsBack = 6) => {
  const now = new Date();
  const buckets = [];
  for (let i = monthsBack - 1; i >= 0; i -= 1) {
    const date = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = toMonthKey(date.toISOString().slice(0, 10));
    buckets.push({ key, label: formatMonthLabel(key), income: 0, expense: 0 });
  }

  transactions.forEach((tx) => {
    const key = toMonthKey(tx.date);
    const bucket = buckets.find((b) => b.key === key);
    if (!bucket) return;
    if (tx.type === 'income') bucket.income += tx.amount || 0;
    if (tx.type === 'expense') bucket.expense += tx.amount || 0;
  });

  return buckets;
};

const wireSettings = () => {
  const form = document.querySelector(selectors.settingsForm);
  if (!form) return;

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const xpRaw = form.querySelector(selectors.settingsXp)?.value || '';
    const currency = form.querySelector(selectors.settingsCurrency)?.value || 'BRL';
    const startOfWeek = parseInt(form.querySelector(selectors.settingsWeek)?.value, 10);
    const smooth = !!form.querySelector(selectors.settingsSmooth)?.checked;
    const thresholds = xpRaw
      .split(',')
      .map((v) => parseFloat(v.trim()))
      .filter((v) => !Number.isNaN(v) && v >= 0)
      .sort((a, b) => a - b);

    if (!thresholds.length) {
      setSettingsError('Enter comma-separated XP thresholds (numbers only).');
      return;
    }

    try {
      const nextSettings = await updateSettings({
        xpThresholds: thresholds,
        baseCurrency: currency,
        preferredStartOfWeek: Number.isNaN(startOfWeek) ? 1 : startOfWeek,
        chartSmoothing: smooth,
      });
      setCurrencyCode(nextSettings.baseCurrency || 'BRL');
      updateState({ settings: nextSettings });
      setSettingsError('');
    } catch (error) {
      console.error('Failed to update settings', error);
      setSettingsError('Could not save settings. Please try again.');
    }
  });
};

const populateSettings = (settings) => {
  const xpField = document.querySelector(selectors.settingsXp);
  const currencyField = document.querySelector(selectors.settingsCurrency);
  const weekField = document.querySelector(selectors.settingsWeek);
  const smoothField = document.querySelector(selectors.settingsSmooth);
  if (!settings) return;

  if (xpField && (!xpField.value || xpField.dataset.synced !== 'true')) {
    xpField.value = Array.isArray(settings.xpThresholds) ? settings.xpThresholds.join(', ') : '';
    xpField.dataset.synced = 'true';
  }
  if (currencyField && !currencyField.dataset.synced) {
    currencyField.value = settings.baseCurrency || 'BRL';
    currencyField.dataset.synced = 'true';
  }
  if (weekField && !weekField.dataset.synced) {
    weekField.value = String(
      Number.isFinite(settings.preferredStartOfWeek) ? settings.preferredStartOfWeek : 1
    );
    weekField.dataset.synced = 'true';
  }
  if (smoothField && !smoothField.dataset.synced) {
    smoothField.checked = settings.chartSmoothing !== false;
    smoothField.dataset.synced = 'true';
  }
};

const setText = (selector, text) => {
  const el = document.querySelector(selector);
  if (el) el.textContent = text;
};

const setWidth = (selector, width) => {
  const el = document.querySelector(selector);
  if (el) el.style.width = width;
};

const setTooltip = (selector, text) => {
  const el = document.querySelector(selector);
  if (el) el.title = text;
};

const setChartEmpty = (canvasSelector, message, isEmpty) => {
  const canvas = document.querySelector(canvasSelector);
  if (!canvas) return;
  const wrapper = canvas.parentElement;
  if (!wrapper) return;

  let empty = wrapper.querySelector('.chart-empty');
  if (!empty) {
    empty = document.createElement('div');
    empty.className = 'chart-empty';
    wrapper.appendChild(empty);
  }

  empty.textContent = message;
  empty.style.display = isEmpty ? 'grid' : 'none';
  canvas.style.display = isEmpty ? 'none' : 'block';
};

const announceCharts = (state) => {
  const el = document.querySelector('#chart-live');
  if (!el) return;
  const monthKey = toMonthKey(new Date().toISOString().slice(0, 10));
  const expenseCategories = new Set(
    (state.transactions || [])
      .filter((tx) => tx.type === 'expense' && toMonthKey(tx.date) === monthKey)
      .map((tx) => tx.category)
  );
  el.textContent = `Charts updated. Income/expense trend last six months. Current month categories: ${[
    ...expenseCategories,
  ].join(', ') || 'none'}.`;
};
