const KEY = 'dartcam.v1';
const empty = () => ({ matches: [], currentId: null, names: [], config: null, calibration: null, speak: true });

export const data = (() => {
  try { return { ...empty(), ...JSON.parse(localStorage.getItem(KEY)) }; }
  catch { return empty(); }
})();

export function save() {
  try { localStorage.setItem(KEY, JSON.stringify(data)); }
  catch (e) { console.warn('Could not save', e); }
}
