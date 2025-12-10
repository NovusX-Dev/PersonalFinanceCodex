import Dexie from 'https://cdn.jsdelivr.net/npm/dexie@4.0.4/dist/dexie.mjs';

const DB_NAME = 'MoeBudgetDB';
const DB_VERSION = 1;

const DEFAULT_SETTINGS = {
  key: 'app',
  baseCurrency: 'BRL',
  preferredStartOfWeek: 1,
  xpThresholds: [0, 5_000, 20_000, 50_000],
  chartSmoothing: true,
  categories: [],
  investmentTypes: ['stock', 'fund', 'crypto', 'savings', 'other'],
};

export const db = new Dexie(DB_NAME);

db.version(DB_VERSION).stores({
  transactions: '++id,type,category,date',
  budgetRules: '++id,period,category',
  investments: '++id,type,name',
  settings: '&key',
});

/**
 * Initialize IndexedDB and ensure defaults exist.
 */
export const initDB = async () => {
  try {
    await db.open();
    await seedDefaults();
    console.info(`IndexedDB ready (v${DB_VERSION})`);
  } catch (error) {
    console.error('DB init failed. UI will stay in placeholder mode.', error);
  }
};

/**
 * Put default settings if none exist.
 */
const seedDefaults = async () => {
  const existing = await db.settings.get(DEFAULT_SETTINGS.key);
  if (!existing) {
    await db.settings.put(DEFAULT_SETTINGS);
  }
};

/**
 * Load all persisted entities to hydrate state.
 * @returns {Promise<{settings: object, transactions: object[], budgetRules: object[], investments: object[]}>}
 */
export const loadAll = async () => {
  const [settings, transactions, budgetRules, investments] = await Promise.all([
    getSettings(),
    db.transactions.orderBy('date').reverse().toArray(),
    db.budgetRules.toArray(),
    db.investments.toArray(),
  ]);

  return {
    settings: settings ?? { ...DEFAULT_SETTINGS },
    transactions,
    budgetRules,
    investments,
  };
};

/**
 * Get settings document.
 */
export const getSettings = () => db.settings.get(DEFAULT_SETTINGS.key);

/**
 * Merge and persist settings document.
 * @param {object} partial
 */
export const updateSettings = async (partial) => {
  const current = (await getSettings()) ?? { ...DEFAULT_SETTINGS };
  const next = { ...current, ...partial, key: DEFAULT_SETTINGS.key };
  if (!Array.isArray(next.categories)) next.categories = [];
  next.categories = next.categories.map((cat) => ({
    name: (cat?.name || '').trim(),
    subCategories: Array.isArray(cat?.subCategories) ? cat.subCategories : [],
    tags: Array.isArray(cat?.tags)
      ? cat.tags.filter(Boolean).map((t) => String(t).trim()).filter((t) => t.length)
      : [],
  }));
  if (!Array.isArray(next.investmentTypes)) next.investmentTypes = [...DEFAULT_SETTINGS.investmentTypes];
  next.investmentTypes = Array.from(
    new Set(
      next.investmentTypes
        .map((t) => String(t || '').trim())
        .filter((t) => t.length)
    )
  );
  await db.settings.put(next);
  return next;
};

/**
 * Store a transaction entry.
 * @param {object} tx
 * @returns {Promise<number>} inserted id
 */
export const addTransaction = (tx) => db.transactions.add(sanitizeTransaction(tx));
export const updateTransaction = (tx) => {
  if (!tx.id) throw new Error('Transaction id is required for update');
  return db.transactions.put(sanitizeTransaction(tx));
};

/**
 * Fetch all transactions between two ISO dates (inclusive).
 * @param {string} fromISO
 * @param {string} toISO
 */
export const getTransactionsByRange = (fromISO, toISO) => {
  if (!fromISO || !toISO) return db.transactions.toArray();
  return db.transactions.where('date').between(fromISO, toISO, true, true).toArray();
};

/**
 * Save or update a budget rule.
 * @param {object} rule
 */
export const saveBudgetRule = async (rule) => {
  const payload = { ...rule };
  if (!payload.id) {
    return db.budgetRules.add(payload);
  }
  await db.budgetRules.put(payload);
  return payload.id;
};

/**
 * Save or update an investment position.
 * @param {object} position
 */
export const saveInvestment = async (position) => {
  const payload = sanitizeInvestment(position);
  if (!payload.id) {
    const id = await db.investments.add(payload);
    return { ...payload, id };
  }
  await db.investments.put(payload);
  return payload;
};

export const listBudgetRules = () => db.budgetRules.toArray();
export const listInvestments = () => db.investments.toArray();
export const listTransactions = () => db.transactions.orderBy('date').reverse().toArray();

/**
 * Delete helpers
 */
export const deleteTransaction = (id) => db.transactions.delete(id);
export const deleteBudgetRule = (id) => db.budgetRules.delete(id);
export const deleteInvestment = (id) => db.investments.delete(id);

/**
 * Link a transaction cashflow to an investment's contributions.
 * Adds or replaces a contribution entry marked with txId.
 */
export const upsertTxContribution = async ({ positionId, txId, amount, date }) => {
  const pid = Number(positionId);
  if (!pid || !txId) return null;
  const inv = await db.investments.get(pid);
  if (!inv) return null;
  const contributions = Array.isArray(inv.contributions) ? [...inv.contributions] : [];
  const filtered = contributions.filter((c) => !(c?.source === 'tx' && c?.txId === txId));
  const delta = roundTwo(amount || 0);
  filtered.push({
    amount: delta,
    date: (date || new Date().toISOString()).slice(0, 10),
    source: 'tx',
    txId,
  });
  const currentValue = Number.isFinite(inv.currentValue) ? inv.currentValue : 0;
  const next = { ...inv, contributions: filtered, currentValue: roundTwo(currentValue - delta) };
  await db.investments.put(next);
  return next;
};

/**
 * Remove a transaction-linked contribution from an investment.
 */
export const removeTxContribution = async ({ positionId, txId }) => {
  const pid = Number(positionId);
  if (!pid || !txId) return null;
  const inv = await db.investments.get(pid);
  if (!inv) return null;
  const toRemove = Array.isArray(inv.contributions) ? inv.contributions.find((c) => c?.source === 'tx' && c?.txId === txId) : null;
  const contributions = Array.isArray(inv.contributions)
    ? inv.contributions.filter((c) => !(c?.source === 'tx' && c?.txId === txId))
    : [];
  const delta = toRemove ? toRemove.amount || 0 : 0;
  const currentValue = Number.isFinite(inv.currentValue) ? inv.currentValue : 0;
  const next = { ...inv, contributions, currentValue: roundTwo(currentValue + roundTwo(delta)) };
  await db.investments.put(next);
  return next;
};

/**
 * Replace all data with a provided snapshot (transactions, budgetRules, investments, settings).
 * Intended for local import/restore operations.
 */
export const replaceAllData = async (snapshot) => {
  const {
    transactions = [],
    budgetRules = [],
    investments = [],
    settings = DEFAULT_SETTINGS,
  } = snapshot || {};

  await db.transaction('rw', db.transactions, db.budgetRules, db.investments, db.settings, async () => {
    await Promise.all([
      db.transactions.clear(),
      db.budgetRules.clear(),
      db.investments.clear(),
      db.settings.clear(),
    ]);

    if (transactions.length) {
      await db.transactions.bulkAdd(transactions.map(sanitizeTransaction));
    }
    if (budgetRules.length) {
      await db.budgetRules.bulkAdd(budgetRules);
    }
    if (investments.length) {
      await db.investments.bulkAdd(investments.map(sanitizeInvestment));
    }
    await db.settings.put({ ...DEFAULT_SETTINGS, ...settings, key: DEFAULT_SETTINGS.key });
  });
};

/**
 * Helpers
 */
const sanitizeTransaction = (tx) => {
  const amount = Number.isFinite(tx.amount) ? roundTwo(tx.amount) : 0;
  const date = tx.date ? tx.date.slice(0, 10) : new Date().toISOString().slice(0, 10);
  return {
    ...tx,
    amount,
    date,
  };
};

const sanitizeInvestment = (inv) => {
  const contributionAmount = Number.isFinite(inv.contributionAmount) ? roundTwo(inv.contributionAmount) : 0;
  const contributionDate = inv.contributionDate ? inv.contributionDate.slice(0, 10) : new Date().toISOString().slice(0, 10);
  const contributions = Array.isArray(inv.contributions) ? inv.contributions : [];

  if (contributionAmount > 0) {
    contributions.unshift({
      amount: contributionAmount,
      date: contributionDate,
      source: inv.contributionSource || 'manual',
    });
  }

  const currentValue = Number.isFinite(inv.currentValue) ? roundTwo(inv.currentValue) : 0;
  const nextCurrent = roundTwo(currentValue + contributionAmount);

  return {
    ...inv,
    contributions,
    currentValue: nextCurrent,
  };
};

const roundTwo = (value) => Math.round(value * 100) / 100;

export const getDbVersion = () => DB_VERSION;
