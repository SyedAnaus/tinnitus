// Saves results in this browser only (localStorage). Nothing is sent anywhere.

const KEY = "nova-t-v1";
let state = load();

function load() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) ?? {};
  } catch {
    return {};
  }
}

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Private browsing or storage blocked: results simply won't be remembered.
  }
}

export function get(key) {
  return state[key];
}

export function set(key, value) {
  state = { ...state, [key]: value };
  save();
}

export function all() {
  return state;
}

export function clear() {
  state = {};
  save();
}
