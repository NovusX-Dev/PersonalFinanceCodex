import { updateSettings, updateTransaction, saveBudgetRule } from './storage.js';
import { getState, updateState, subscribe } from './state.js';

const selectors = {
  catList: '#settings-cat-list',
  catAddForm: '#settings-cat-form',
  catInput: '#settings-cat-name',
  catTagsInput: '#settings-cat-tags',
  subForm: '#settings-sub-form',
  subName: '#settings-sub-name',
  subCategorySelect: '#settings-sub-category',
  invTypeForm: '#settings-invtype-form',
  invTypeInput: '#settings-invtype-name',
  invTypeList: '#settings-invtype-list',
};

export const initSettingsUI = () => {
  wireCategoryForms();
  wireInvestmentTypes();
  subscribe(renderCategories);
  renderCategories(getState());
};

const wireCategoryForms = () => {
  const catForm = document.querySelector(selectors.catAddForm);
  if (catForm) {
    catForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = document.querySelector(selectors.catInput)?.value.trim();
      const tagsValue = document.querySelector(selectors.catTagsInput)?.value || '';
      if (!name) return;
      await saveCategories((cats) => addCategory(cats, name, tagsValue));
      catForm.reset();
    });
  }

  const subForm = document.querySelector(selectors.subForm);
  if (subForm) {
    subForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const cat = document.querySelector(selectors.subCategorySelect)?.value;
      const sub = document.querySelector(selectors.subName)?.value.trim();
      if (!cat || !sub) return;
      await saveCategories((cats) => addSubcategory(cats, cat, sub));
      subForm.reset();
    });
  }
};

const renderCategories = (state) => {
  const categories = state.settings?.categories || [];
  const list = document.querySelector(selectors.catList);
  renderInvestmentTypes(state);
  if (list) {
    if (!categories.length) {
      list.innerHTML = '<p class="placeholder">No categories yet. Add one to use in transactions and budgets.</p>';
    } else {
      list.innerHTML = categories
        .map(
          (cat) => `
          <div class="cat-row" data-cat="${cat.name}">
            <div class="cat-row__head">
              <strong>${cat.name}</strong>
              <div class="cat-row__actions">
                <button type="button" data-action="rename" data-cat="${cat.name}">Rename</button>
                <button type="button" data-action="tags" data-cat="${cat.name}">Tags</button>
                <button type="button" data-action="delete" data-cat="${cat.name}">Delete</button>
              </div>
            </div>
            <div class="cat-row__subs">${(cat.subCategories || []).map((s) => `<span class="pill">${s}</span>`).join(' ') || '<span class="placeholder">No subcategories</span>'}</div>
            <div class="cat-row__tags">${renderTags(cat.tags)}</div>
          </div>
        `
        )
        .join('');

      list.querySelectorAll('button[data-action]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const action = btn.dataset.action;
          const name = btn.dataset.cat;
          if (!action || !name) return;
          if (action === 'delete') {
            const confirmDelete = window.confirm(`Delete category "${name}"? This will not remove existing transactions.`);
            if (confirmDelete) {
              await saveCategories((cats) => cats.filter((c) => c.name !== name));
            }
          }
          if (action === 'rename') {
            const next = window.prompt('Rename category', name);
            if (next && next.trim() && next.trim() !== name) {
              await renameCategory(name, next.trim());
            }
          }
          if (action === 'tags') {
            const currentTags = categories.find((c) => c.name === name)?.tags || [];
            const next = window.prompt('Edit tags (comma separated)', currentTags.join(', '));
            if (next !== null) {
              await saveCategories((cats) => setTags(cats, name, next));
            }
          }
        });
      });
    }
  }

  const subSelect = document.querySelector(selectors.subCategorySelect);
  if (subSelect) {
    subSelect.innerHTML = `<option value="">Select category</option>${categories
      .map((c) => `<option value="${c.name}">${c.name}</option>`)
      .join('')}`;
  }
};

const saveCategories = async (mutate) => {
  const current = getState().settings?.categories || [];
  const nextCategories = mutate(
    current.map((c) => ({ ...c, subCategories: [...(c.subCategories || [])], tags: [...(c.tags || [])] }))
  );
  const nextSettings = await updateSettings({ categories: nextCategories });
  updateState({ settings: nextSettings });
};

const addCategory = (cats, name, tagsInput = '') => {
  const exists = cats.find((c) => c.name.toLowerCase() === name.toLowerCase());
  if (!exists) cats.push({ name, subCategories: [], tags: parseTags(tagsInput) });
  return cats;
};

const setTags = (cats, name, tagsInput = '') => {
  const target = cats.find((c) => c.name === name);
  if (target) {
    target.tags = parseTags(tagsInput);
  }
  return cats;
};

const addSubcategory = (cats, catName, subName) => {
  const target = cats.find((c) => c.name === catName);
  if (!target) return cats;
  if (!target.subCategories.includes(subName)) {
    target.subCategories.push(subName);
  }
  return cats;
};

const parseTags = (raw) =>
  Array.from(
    new Set(
      String(raw || '')
        .split(',')
        .map((t) => t.trim())
        .filter((t) => t.length)
    )
  );

const renderTags = (tags = []) =>
  tags.length ? `<div class="cat-row__taglist">${tags.map((t) => `<span class="pill pill--muted">${t}</span>`).join(' ')}</div>` : '<span class="placeholder">No tags</span>';

const renameCategory = async (fromName, toName) => {
  // Update categories
  let blocked = false;
  await saveCategories((cats) => {
    if (cats.some((c) => c.name.toLowerCase() === toName.toLowerCase() && c.name !== fromName)) {
      blocked = true;
      return cats;
    }
    const existing = cats.find((c) => c.name === fromName);
    if (existing) {
      existing.name = toName;
    }
    return cats;
  });

  if (blocked) {
    window.alert('A category with that name already exists.');
    return;
  }

  // Update linked data (transactions, budget rules) to keep names aligned
  const { transactions = [], budgetRules = [] } = getState();
  const txUpdates = transactions.map((tx) => (tx.category === fromName ? { ...tx, category: toName } : tx));
  const budgetUpdates = budgetRules.map((rule) => (rule.category === fromName ? { ...rule, category: toName } : rule));

  await Promise.all(
    txUpdates
      .filter((tx, idx) => transactions[idx].category === fromName)
      .map((tx) => updateTransaction(tx))
  );

  await Promise.all(
    budgetUpdates
      .filter((rule, idx) => budgetRules[idx].category === fromName)
      .map((rule) => saveBudgetRule(rule))
  );

  updateState({
    transactions: txUpdates,
    budgetRules: budgetUpdates,
  });
};

const wireInvestmentTypes = () => {
  const form = document.querySelector(selectors.invTypeForm);
  if (form) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = document.querySelector(selectors.invTypeInput)?.value.trim();
      if (!name) return;
      await saveInvestmentTypes((types) => addInvestmentType(types, name));
      form.reset();
    });
  }
};

const renderInvestmentTypes = (state) => {
  const list = document.querySelector(selectors.invTypeList);
  if (!list) return;
  const types = state.settings?.investmentTypes || [];
  if (!types.length) {
    list.innerHTML = '<p class="placeholder">No investment types yet. Add custom buckets for positions.</p>';
    return;
  }
  list.innerHTML = types
    .map(
      (type) => `
      <div class="cat-row cat-row--inline">
        <div class="cat-row__head">
          <strong>${type}</strong>
          <div class="cat-row__actions">
            <button type="button" data-action="delete-type" data-type="${type}">Delete</button>
          </div>
        </div>
      </div>
    `
    )
    .join('');

  list.querySelectorAll('button[data-action="delete-type"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const type = btn.dataset.type;
      if (!type) return;
      const confirmDelete = window.confirm(`Delete investment type "${type}"? Existing positions keep their type value.`);
      if (confirmDelete) {
        await saveInvestmentTypes((typesArr) => typesArr.filter((t) => t !== type));
      }
    });
  });
};

const saveInvestmentTypes = async (mutate) => {
  const current = getState().settings?.investmentTypes || [];
  const nextTypes = mutate([...current]);
  const nextSettings = await updateSettings({ investmentTypes: nextTypes });
  updateState({ settings: nextSettings });
};

const addInvestmentType = (types, name) => {
  const exists = types.find((t) => t.toLowerCase() === name.toLowerCase());
  if (!exists) types.push(name);
  return types;
};
