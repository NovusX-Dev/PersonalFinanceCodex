/**
 * Shared helpers for formatting and validation.
 */
let currencyCode = 'BRL';

export const setCurrencyCode = (code = 'BRL') => {
  currencyCode = code || 'BRL';
};

export const getCurrencyCode = () => currencyCode;

export const formatBRL = (value = 0, code = currencyCode) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: code || currencyCode }).format(value);

export const isISODate = (value) => typeof value === 'string' && !Number.isNaN(Date.parse(value));

export const todayISO = () => new Date().toISOString().slice(0, 10);

export const currentMonthKey = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};

export const toMonthKey = (isoDate) => (isoDate ? isoDate.slice(0, 7) : '');

export const lastMonthKeys = (count = 6, includeCurrent = true) => {
  const result = [];
  const now = new Date();
  let startMonth = now.getMonth();
  let startYear = now.getFullYear();
  if (!includeCurrent) {
    startMonth -= 1;
    if (startMonth < 0) {
      startMonth = 11;
      startYear -= 1;
    }
  }

  for (let i = 0; i < count; i += 1) {
    const month = startMonth - i;
    const date = new Date(startYear, month, 1);
    result.push(toMonthKey(date.toISOString().slice(0, 10)));
  }

  return result.reverse();
};

export const formatMonthLabel = (monthKey) => {
  if (!monthKey) return '';
  const [year, month] = monthKey.split('-').map((v) => parseInt(v, 10));
  if (!year || !month) return monthKey;
  const date = new Date(year, month - 1, 1);
  return date.toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' });
};
