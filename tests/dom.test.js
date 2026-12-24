/*
 * Интеграционный тест фронта «Найди пару» в Node.js с минимальной заглушкой DOM:
 * прогоняет партию до победы и до поражения, проверяет payload для бота.
 * Запуск: node tests/dom.test.js
 */
const fs = require('fs');
const path = require('path');

const FRONT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(FRONT, 'index.html'), 'utf8');
global.CONFIG = require(path.join(FRONT, 'config.js'));

/* ------------------------- мини-заглушка DOM ------------------------- */

class El {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.dataset = {};
    this.style = {};
    this.attrs = {};
    this.listeners = {};
    this.textContent = '';
    this._classes = new Set();
    const self = this;
    this.classList = {
      add: (c) => self._classes.add(c),
      remove: (c) => self._classes.delete(c),
      contains: (c) => self._classes.has(c),
      toggle: (c, force) => {
        if (force === undefined) {
          if (self._classes.has(c)) self._classes.delete(c);
          else self._classes.add(c);
        } else if (force) self._classes.add(c);
        else self._classes.delete(c);
      },
    };
  }
  set className(v) { this._classes = new Set(String(v).split(/\s+/).filter(Boolean)); }
  get className() { return [...this._classes].join(' '); }
  set innerHTML(v) { if (v === '') this.children = []; this._innerHTML = v; }
  get innerHTML() { return this._innerHTML || ''; }
  appendChild(c) { this.children.push(c); return c; }
  addEventListener(type, handler) { (this.listeners[type] = this.listeners[type] || []).push(handler); }
  setAttribute(k, v) { this.attrs[k] = v; }
  dispatch(type) { (this.listeners[type] || []).forEach((h) => h({ target: this })); }
}

const byId = {};
[...html.matchAll(/id="([^"]+)"/g)].forEach((m) => { byId[m[1]] = new El('div'); });

const docHandlers = {};
const alerts = [];
global.document = {
  getElementById: (id) => byId[id] || null,
  createElement: (tag) => new El(tag),
  addEventListener: (type, handler) => { (docHandlers[type] = docHandlers[type] || []).push(handler); },
};
global.window = {
  alert: (msg) => alerts.push(msg),
  close: () => { alerts.push('closed'); },
};

/* ------------------------------ запуск ------------------------------ */

require(path.join(FRONT, 'game.js'));

let failed = 0;
const check = (name, cond, extra) => {
  if (cond) console.log('OK   ' + name);
  else { failed += 1; console.log('FAIL ' + name + (extra !== undefined ? ' -> ' + JSON.stringify(extra) : '')); }
};

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const SCREENS = ['screen-start', 'screen-rules', 'screen-game', 'screen-win', 'screen-lose'];
const activeScreen = () => SCREENS.find((id) => byId[id].classList.contains('active'));

const board = byId['board'];
const cardEl = (i) => board.children[i];
const faceOf = (el) => el.children[0].children[1].src;
const isMatched = (el) => el.classList.contains('matched');

(async () => {
  (docHandlers['DOMContentLoaded'] || []).forEach((h) => h());
  check('инициализация показала старт', activeScreen() === 'screen-start', activeScreen());
  check('текст правил подставлен', byId['rules-text'].innerHTML.includes('Цель игры'));

  /* правила -> старт -> игра */
  byId['btn-start-rules'].dispatch('click');
  check('кнопка «Правила» открывает правила', activeScreen() === 'screen-rules', activeScreen());
  byId['btn-rules-play'].dispatch('click');
  check('«Играть» с правил запускает партию', activeScreen() === 'screen-game', activeScreen());
  check('на поле 12 карточек', board.children.length === 12, board.children.length);
  check('счётчик пар 0/6', byId['stat-pairs'].textContent === '0 / 6', byId['stat-pairs'].textContent);
  check('счётчик попыток 5/5', byId['stat-attempts'].textContent === '5 / 5', byId['stat-attempts'].textContent);

  /* первый тап по карточке открывает её */
  cardEl(0).dispatch('click');
  check('первая карточка открыта', cardEl(0).classList.contains('open'));
  check('после одного тапа ход не засчитан', byId['stat-pairs'].textContent === '0 / 6');

  /* партия до победы: открываем карточки парами */
  byId['btn-back'].dispatch('click');
  check('стрелка «назад» возвращает на старт', activeScreen() === 'screen-start', activeScreen());
  byId['btn-start-play'].dispatch('click');

  let moves = 0;
  for (let step = 0; step < 6; step++) {
    const rest = board.children.map((el, i) => ({ el: el, i: i })).filter((o) => !isMatched(o.el));
    const a = rest[0];
    const b = rest.find((o) => o.i !== a.i && faceOf(o.el) === faceOf(a.el));
    a.el.dispatch('click');
    b.el.dispatch('click');
    moves += 1;
    await wait(CONFIG.ANIM_MATCH_MS + 120);
    check('пара ' + moves + ' найдена', isMatched(a.el) && isMatched(b.el));
  }

  check('после 6 пар экран победы', activeScreen() === 'screen-win', activeScreen());
  check('счётчик пар 6/6', byId['stat-pairs'].textContent === '6 / 6', byId['stat-pairs'].textContent);
  check('попытки не потрачены', byId['stat-attempts'].textContent === '5 / 5', byId['stat-attempts'].textContent);
  check('ходов 6', byId['win-moves'].textContent === '6', byId['win-moves'].textContent);
  check('осталось попыток 5/5', byId['win-attempts'].textContent === '5 / 5', byId['win-attempts'].textContent);

  /* кнопка «Промокод» шлёт payload (вне Telegram — alert) */
  byId['btn-promo'].dispatch('click');
  const payload = JSON.parse(String(alerts[alerts.length - 1]).replace('Данные для бота: ', ''));
  check('payload: game=findpair', payload.game === 'findpair', payload);
  check('payload: result=win', payload.result === 'win', payload);
  check('payload: pairs_total=6', payload.pairs_total === 6, payload);
  check('payload: pairs_found=6', payload.pairs_found === 6, payload);
  check('payload: attempts_limit=5', payload.attempts_limit === 5, payload);
  check('payload: attempts_left=5', payload.attempts_left === 5, payload);
  check('payload: moves=6', payload.moves === 6, payload);

  /* партия до поражения: 5 промахов подряд */
  byId['btn-start-play'].dispatch('click');
  const missA = cardEl(0);
  const missB = board.children.find((el) => faceOf(el) !== faceOf(missA));
  for (let k = 1; k <= CONFIG.ATTEMPTS_LIMIT; k++) {
    missA.dispatch('click');
    missB.dispatch('click');
    await wait(CONFIG.ANIM_MISMATCH_MS + 120);
    check('после промаха ' + k + ': попытки ' + (CONFIG.ATTEMPTS_LIMIT - k) + ' / 5',
      byId['stat-attempts'].textContent === (CONFIG.ATTEMPTS_LIMIT - k) + ' / 5',
      byId['stat-attempts'].textContent);
  }
  check('при нуле попыток экран поражения', activeScreen() === 'screen-lose', activeScreen());
  check('карточки закрыты после промахов', !missA.classList.contains('open') && !missB.classList.contains('open'));
  check('текст поражения с числом пар',
    byId['lose-text'].innerHTML.includes('0') && byId['lose-text'].innerHTML.includes('6'),
    byId['lose-text'].innerHTML);

  /* рестарт с экрана поражения */
  byId['btn-lose-restart'].dispatch('click');
  check('«Играть» с поражения запускает новую партию', activeScreen() === 'screen-game', activeScreen());
  check('новая партия: попытки сброшены', byId['stat-attempts'].textContent === '5 / 5', byId['stat-attempts'].textContent);
  check('новая партия: пары сброшены', byId['stat-pairs'].textContent === '0 / 6', byId['stat-pairs'].textContent);
  check('новая партия: 12 карточек', board.children.length === 12, board.children.length);

  /* звук переключается */
  byId['btn-sound'].dispatch('click');
  check('иконка звука переключилась', byId['sound-icon'].src === 'pic/sound_off.png', byId['sound-icon'].src);

  console.log(failed ? '\nПРОВАЛЕНО: ' + failed : '\nВсе проверки пройдены');
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error('ОШИБКА ТЕСТА:', e);
  process.exit(1);
});
