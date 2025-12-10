const sections = ['dashboard', 'transactions', 'budget', 'investments', 'reports', 'settings'];
const STORAGE_KEY = 'moeActiveSection';

export const initNavigation = () => {
  const navLinks = Array.from(document.querySelectorAll('.top-nav__link'));
  if (!navLinks.length) return;

  navLinks.forEach((link) => {
    link.addEventListener('click', (event) => {
      event.preventDefault();
      const target = link.dataset.section;
      if (target) setActiveSection(target, true);
    });
  });

  window.addEventListener('hashchange', () => {
    const hash = location.hash.replace('#', '');
    if (hash && sections.includes(hash)) {
      setActiveSection(hash, false);
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.altKey && !event.shiftKey && !event.ctrlKey) {
      const idx = Number(event.key);
      if (idx >= 1 && idx <= sections.length) {
        event.preventDefault();
        setActiveSection(sections[idx - 1], true);
      }
    }
  });

  const initial = getInitialSection();
  setActiveSection(initial, false);
};

const setActiveSection = (section, updateHash) => {
  sections.forEach((id) => {
    const el = document.getElementById(id);
    if (el) {
      el.classList.toggle('is-active', id === section);
    }
    const link = document.querySelector(`.top-nav__link[data-section="${id}"]`);
    if (link) {
      link.setAttribute('aria-current', id === section ? 'page' : 'false');
    }
  });

  if (updateHash) {
    history.replaceState(null, '', `#${section}`);
  }
  try {
    localStorage.setItem(STORAGE_KEY, section);
  } catch (error) {
    // ignore
  }
};

const getInitialSection = () => {
  const hash = location.hash.replace('#', '');
  if (hash && sections.includes(hash)) return hash;
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && sections.includes(saved)) return saved;
  } catch (error) {
    // ignore
  }
  return 'dashboard';
};
