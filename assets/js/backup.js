import { getState, updateState } from './state.js';
import { replaceAllData } from './storage.js';
import { setCurrencyCode } from './utils.js';

const selectors = {
  exportBtn: '#backup-export',
  importBtn: '#backup-import',
  bindBtn: '#backup-bind',
  saveBoundBtn: '#backup-save-bound',
  forceBtn: '#backup-force',
  runAutoBtn: '#backup-run-auto',
  status: '#backup-status',
  last: '#backup-last',
  badge: '#backup-badge',
};

let fileHandle = null;
let autoTimer = null;
const AUTO_BACKUP_KEY = 'moeBackup:lastAuto';
const AUTO_INTERVAL_MS = 30 * 60 * 1000; // check every 30 minutes
const AUTO_THRESHOLD_MS = 24 * 60 * 60 * 1000; // once per 24h

export const initBackupUI = () => {
  bindExport();
  bindImport();
  bindFileSystemButtons();
  scheduleAutoBackup();
  renderLastBackup();
};

const bindExport = () => {
  const btn = document.querySelector(selectors.exportBtn);
  if (!btn) return;
  btn.addEventListener('click', async () => {
    try {
      const snapshot = await buildSnapshot();
      const blob = new Blob([JSON.stringify(snapshot, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `moe-budget-backup-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(url);
      setStatus('Exported backup JSON.');
    } catch (error) {
      console.error('Export failed', error);
      setStatus('Export failed. See console for details.');
    }
  });
};

const bindImport = () => {
  const btn = document.querySelector(selectors.importBtn);
  if (!btn) return;
  btn.addEventListener('click', async () => {
    try {
      const [file] = await openFilePicker();
      if (!file) return;
      const text = await file.text();
      const parsed = JSON.parse(text);
      const computedChecksum = await checksum(JSON.stringify(parsed.data || {}));
      if (parsed.checksum !== computedChecksum) {
        setStatus('Import failed: checksum mismatch.');
        return;
      }
      await replaceAllData(parsed.data);
      setCurrencyCode(parsed.data?.settings?.baseCurrency || 'BRL');
      updateState(parsed.data);
      setStatus('Import successful.');
    } catch (error) {
      console.error('Import failed', error);
      setStatus('Import failed. See console for details.');
    }
  });
};

const bindFileSystemButtons = () => {
  const bindBtn = document.querySelector(selectors.bindBtn);
  const saveBtn = document.querySelector(selectors.saveBoundBtn);
  if (bindBtn && 'showSaveFilePicker' in window) {
    bindBtn.addEventListener('click', async () => {
      try {
        fileHandle = await window.showSaveFilePicker({
          suggestedName: `moe-budget-backup-${new Date().toISOString().slice(0, 10)}.json`,
          types: [
            {
              description: 'JSON',
              accept: { 'application/json': ['.json'] },
            },
          ],
        });
        setStatus('Backup file bound for this session.');
        scheduleAutoBackup(true);
      } catch (error) {
        if (error?.name !== 'AbortError') {
          console.error('Binding backup file failed', error);
          setStatus('Binding backup file failed.');
        }
      }
    });
  } else if (bindBtn) {
    bindBtn.disabled = true;
    bindBtn.title = 'File System Access API not supported in this browser.';
  }

  if (saveBtn) {
    saveBtn.addEventListener('click', async () => {
      await writeBoundFile();
    });
  }

  const forceBtn = document.querySelector(selectors.forceBtn);
  if (forceBtn) {
    forceBtn.addEventListener('click', async () => {
      const ok = await writeBoundFile(true);
      if (ok) {
        localStorage.setItem(AUTO_BACKUP_KEY, String(Date.now()));
        renderLastBackup();
      }
    });
  }

  const runAuto = document.querySelector(selectors.runAutoBtn);
  if (runAuto) {
    runAuto.addEventListener('click', async () => {
      const bound = await writeBoundFile(true);
      if (!bound) {
        // fallback to download if no bound file
        try {
          const snapshot = await buildSnapshot();
          const blob = new Blob([JSON.stringify(snapshot, null, 2)], {
            type: 'application/json',
          });
          const url = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = url;
          link.download = `moe-budget-backup-${new Date().toISOString().slice(0, 10)}.json`;
          link.click();
          URL.revokeObjectURL(url);
          setStatus('Auto-backup (download) completed.');
          localStorage.setItem(AUTO_BACKUP_KEY, String(Date.now()));
          renderLastBackup();
        } catch (error) {
          console.error('Auto-backup download failed', error);
          setStatus('Auto-backup download failed.');
        }
      }
    });
  }
};

const buildSnapshot = async () => {
  const data = getSnapshotData();
  const checksumValue = await checksum(JSON.stringify(data));
  return {
    version: 1,
    timestamp: new Date().toISOString(),
    checksum: checksumValue,
    data,
  };
};

const getSnapshotData = () => {
  const { transactions, budgetRules, investments, settings } = getState();
  return {
    transactions: transactions || [],
    budgetRules: budgetRules || [],
    investments: investments || [],
    settings: settings || {},
  };
};

const checksum = async (text) => {
  const encoder = new TextEncoder();
  const data = encoder.encode(text);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
};

const openFilePicker = () =>
  new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json';
    input.onchange = () => resolve(Array.from(input.files || []));
    input.onerror = (e) => reject(e);
    input.click();
  });

const setStatus = (msg) => {
  const el = document.querySelector(selectors.status);
  if (el) {
    el.textContent = msg;
  }
};

const writeBoundFile = async (force = false) => {
  if (!fileHandle) {
    setStatus('Bind a backup file first.');
    return false;
  }
  try {
    const snapshot = await buildSnapshot();
    const writable = await fileHandle.createWritable();
    await writable.write(JSON.stringify(snapshot, null, 2));
    await writable.close();
    setStatus('Backup written to bound file.');
    if (force) {
      localStorage.setItem(AUTO_BACKUP_KEY, String(Date.now()));
      renderLastBackup();
    }
    return true;
  } catch (error) {
    console.error('Writing to bound file failed', error);
    setStatus('Writing to bound file failed.');
    return false;
  }
};

const scheduleAutoBackup = (resetTimer = false) => {
  if (resetTimer && autoTimer) {
    clearInterval(autoTimer);
  }
  if (autoTimer) return;
  autoTimer = setInterval(checkAutoBackup, AUTO_INTERVAL_MS);
};

const checkAutoBackup = async () => {
  if (!fileHandle) return;
  const last = Number(localStorage.getItem(AUTO_BACKUP_KEY) || 0);
  const now = Date.now();
  if (now - last < AUTO_THRESHOLD_MS) return;
  const ok = await writeBoundFile();
  if (ok) {
    localStorage.setItem(AUTO_BACKUP_KEY, String(now));
    setStatus('Auto-backup completed.');
    renderLastBackup();
  }
};

const renderLastBackup = () => {
  const el = document.querySelector(selectors.last);
  const badge = document.querySelector(selectors.badge);
  if (!el) return;
  const last = Number(localStorage.getItem(AUTO_BACKUP_KEY) || 0);
  if (!last) {
    el.textContent = 'No auto-backup yet.';
    if (badge) badge.textContent = 'Backup: n/a';
    return;
  }
  const d = new Date(last);
  el.textContent = `Last auto-backup: ${d.toLocaleString()}`;
  if (badge) badge.textContent = `Backup: ${d.toLocaleDateString()} ${d.toLocaleTimeString()}`;
};
