import { initDB, loadAll, getDbVersion } from './storage.js';
import { initState, exposeStateDebug } from './state.js';
import { formatBRL, setCurrencyCode } from './utils.js';
import { initTransactionsUI } from './ui-transactions.js';
import { initBudgetUI } from './ui-budget.js';
import { initInvestmentsUI } from './ui-investments.js';
import { initDashboardUI } from './ui-dashboard.js';
import { initReportsUI } from './ui-reports.js';
import { initBackupUI } from './backup.js';
import { initShortcuts } from './shortcuts.js';
import { initNavigation } from './nav.js';
import { initSettingsUI } from './ui-settings.js';

/**
 * Initializes the HUD shell, storage, and in-memory state.
 */
const initApp = async () => {
  const root = document.querySelector('.app-shell');

  if (!root) {
    console.error('App shell not found. Ensure index.html structure matches expectations.');
    return;
  }

  try {
    await initDB();
    const snapshot = await loadAll();
    setCurrencyCode(snapshot.settings?.baseCurrency ?? 'BRL');
    initState(snapshot);
    exposeStateDebug();
    initNavigation();
    initTransactionsUI();
    initBudgetUI();
    initInvestmentsUI();
    initDashboardUI();
    initReportsUI();
    initBackupUI();
    initSettingsUI();
    initShortcuts();

    console.info('Moe Budget HUD bootstrapped', {
      dbVersion: getDbVersion(),
      totals: {
        transactions: snapshot.transactions.length,
        budgetRules: snapshot.budgetRules.length,
        investments: snapshot.investments.length,
      },
      baseCurrency: snapshot.settings?.baseCurrency ?? 'BRL',
      sampleFormat: formatBRL(0),
    });
  } catch (error) {
    console.error('Initialization failed; UI will remain in placeholder mode.', error);
  }
};

window.addEventListener('DOMContentLoaded', () => {
  initApp();
});
