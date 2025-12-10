/**
 * Lightweight in-memory state container with pub/sub.
 * Phase 2: Hydrates from storage and notifies UI modules on change.
 */
const state = {
  transactions: [],
  budgetRules: [],
  investments: [],
  settings: null,
};

const subscribers = new Set();

/**
 * Initialize state with persisted data.
 * @param {object} snapshot
 */
export const initState = (snapshot = {}) => {
  Object.assign(state, snapshot);
  notify();
};

/**
 * Shallow merge and notify listeners.
 * @param {object} partial
 */
export const updateState = (partial = {}) => {
  Object.assign(state, partial);
  notify();
};

/**
 * Read current state.
 * @returns {object}
 */
export const getState = () => ({ ...state });

/**
 * Subscribe to state updates.
 * @param {(nextState: object) => void} listener
 * @returns {() => void} unsubscribe function
 */
export const subscribe = (listener) => {
  subscribers.add(listener);
  return () => subscribers.delete(listener);
};

const notify = () => {
  subscribers.forEach((listener) => {
    try {
      listener(getState());
    } catch (error) {
      console.error('State subscriber failed', error);
    }
  });
};

// Convenience for debugging in the console.
export const exposeStateDebug = () => {
  window.__moeState = {
    get: getState,
    subscribe,
  };
};
