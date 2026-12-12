'use strict';
const byId = id => document.getElementById(id);
const menu = byId('menu'), game = byId('game'), start = byId('start');
const hero = byId('hero'), mascot = hero.parentElement, pause = byId('pause');
const recordKey = 'medoedy.best.v1';
const holes = [];
let best = 0, score, lives, previousBest;
let active = -1, previous, timer, deadline, remaining, paused = false;

try {
  const saved = Number(localStorage.getItem(recordKey));
  if (Number.isSafeInteger(saved) && saved > 0) best = saved;
} catch { /* Storage can be disabled in private browsing. */ }
byId('best').textContent = best;

for (let i = 0; i < 9; i++) {
  const hole = document.createElement('button');
  hole.className = 'hole';
  hole.dataset.key = i + 1;
  hole.setAttribute('aria-label', 'Норка ' + (i + 1));
  hole.innerHTML = '<span class="burrow"></span>';
  hole.onclick = () => hit(i);
  holes.push(hole);
  byId('board').append(hole);
}

function showLives() {
  const hearts = byId('lives');
  hearts.setAttribute('aria-label', 'Осталось жизней ' + lives);
  hearts.innerHTML = '♥'.repeat(lives) + '<span>' + '♥'.repeat(3 - lives) + '</span>';
}

function schedule(delay) {
  deadline = performance.now() + delay;
  timer = setTimeout(advance, delay);
}

function advance() {
  if (active !== -1) return hide(false);
  // Exclude the previous hole, including after a miss.
  active = Math.floor(Math.random() * (previous < 0 ? 9 : 8));
  if (previous >= 0 && active >= previous) active++;
  const hole = holes[active];
  hole.classList.remove('hit');
  hole.classList.add('up');
  hole.append(hero);
  schedule(Math.max(480, 1450 - score * 24));
}

function hit(i) {
  if (paused || game.hidden || active !== i) return;
  hide(performance.now() < deadline);
}

function hide(caught) {
  clearTimeout(timer);
  previous = active;
  active = -1;
  holes[previous].classList.remove('up');
  mascot.append(hero);
  if (caught) {
    holes[previous].classList.add('hit');
    byId('score').textContent = ++score;
    if (score > best) {
      best = score;
      byId('best').textContent = byId('high').textContent = best;
      try { localStorage.setItem(recordKey, String(best)); } catch { /* Keep session best. */ }
    }
  } else {
    lives--;
    showLives();
    if (!lives) return finish();
  }
  schedule(caught ? 170 : 340);
}

function finish() {
  game.hidden = true;
  menu.hidden = false;
  document.body.classList.remove('playing');
  byId('prompt').textContent = (score > previousBest ? 'Новый рекорд! ' : 'Игра окончена. Счёт — ') + score;
  start.querySelector('span').textContent = 'Ещё раз';
  start.focus({preventScroll: true});
}

start.onclick = () => {
  previousBest = best;
  score = 0;
  lives = 3;
  previous = -1;
  for (const hole of holes) hole.classList.remove('hit');
  byId('score').textContent = score;
  byId('high').textContent = best;
  showLives();
  menu.hidden = true;
  game.hidden = false;
  document.body.classList.add('playing');
  advance();
};

function togglePause() {
  if (game.hidden) return;
  paused = !paused;
  game.classList.toggle('paused', paused);
  pause.textContent = paused ? 'Продолжить' : 'Пауза';
  if (paused) {
    clearTimeout(timer);
    remaining = Math.max(0, deadline - performance.now());
  } else {
    schedule(remaining);
  }
}
pause.onclick = togglePause;
document.addEventListener('visibilitychange', () => {
  if (document.hidden && !paused) togglePause();
});
window.addEventListener('keydown', event => {
  if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.key === 'Escape') togglePause();
  if (/^[1-9]$/.test(event.key)) hit(Number(event.key) - 1);
});

async function connect() {
  if (!window.YaGames) return;
  const sdk = await YaGames.init();
  sdk.features.LoadingAPI.ready();
}
window.addEventListener('load', connect);
