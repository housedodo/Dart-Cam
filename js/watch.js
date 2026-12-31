// The second-device scoreboard: shows whatever the scoring phone sends.
import { replay, checkout, GAMES, CRICKET_TARGETS } from './games.js';
import { watch, cleanCode } from './share.js';

const $ = (s) => document.querySelector(s);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter(Boolean));
  return node;
};

function render(match) {
  $('#board').hidden = !match;
  if (!match) { $('#title').textContent = 'Waiting for a game…'; return; }
  const state = replay(match);
  const g = match.config.game;
  const over = state.winner !== null;
  const darts = state.visit?.darts || [];

  $('#title').textContent = over ? `${match.players[state.winner]} wins!`
    : `${g === 'x01' ? match.config.start : GAMES[g]}${match.config.legs > 1 || match.config.sets > 1 ? ` · set ${state.set} leg ${state.leg}` : ''}`;
  document.body.style.setProperty('--players', state.players.length);
  $('#scores').replaceChildren(...state.players.map((p, i) => {
    const score = g === 'x01' ? p.remaining : g === 'cricket' ? p.points
      : g === 'clock' ? (p.target > 21 ? '✓' : p.target > 20 ? 'Bull' : p.target) : p.total;
    const marks = g === 'cricket' && el('div', { className: 'marks' }, ...CRICKET_TARGETS.map((t) =>
      el('span', { textContent: `${t === 25 ? 'B' : t} ${['·', '/', '✕', 'Ⓧ'][p.marks[t]]}` })));
    return el('div', { className: `card${!over && state.current === i ? ' active' : ''}${state.winner === i ? ' winner' : ''}` },
      el('div', { className: 'name', textContent: p.name }),
      marks,
      el('div', { className: 'score', textContent: score }),
      el('div', { className: 'sub', textContent: `${p.legs} ${p.legs === 1 ? 'leg' : 'legs'}` }));
  }));
  $('#darts').replaceChildren(...[0, 1, 2].map((i) => el('span', { textContent: darts[i]?.label || '–' })));

  let hint = '';
  if (state.visit?.bust) hint = 'Bust!';
  else if (state.visit?.won) hint = 'Leg won!';
  else if (state.visit?.complete) hint = 'Remove the darts.';
  else if (g === 'x01' && !over) {
    const p = state.players[state.current];
    hint = (p.opened && checkout(p.remaining, 3 - darts.length, match.config.out)?.join('  ')) || '';
  }
  $('#hint').textContent = hint;
}

let last = '';
function start(code) {
  $('#join').hidden = true;
  watch(code, (message) => {
    const next = JSON.stringify(message?.match ?? null);
    if (next === last) return;
    last = next;
    render(message.match);
  }, (text) => { $('#status').textContent = text; })
    .catch((e) => { $('#status').textContent = e.message; });
  const lock = () => navigator.wakeLock?.request('screen').catch(() => {});
  lock();
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && lock());
}

const fromLink = cleanCode(new URLSearchParams(location.hash.slice(1)).get('code') || '');
if (fromLink.length === 8) start(fromLink);
else {
  $('#join').hidden = false;
  $('#join').onsubmit = (e) => {
    e.preventDefault();
    const code = cleanCode($('#code').value);
    if (code.length === 8) { history.replaceState(null, '', `#code=${code}`); start(code); }
    else $('#status').textContent = 'The code has 8 characters.';
  };
}
