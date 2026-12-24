'use strict';

/*
 * Игра «Найди пару»: движок без сторонних библиотек.
 * В браузере (Telegram WebApp) работает с DOM, чистые функции логики партии
 * экспортируются через module.exports для автотестов в Node.js.
 */

/* ============================== Утилиты ============================== */

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function randInt(n) {
  return Math.floor(Math.random() * n);
}

function shuffleArray(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = randInt(i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

/* ==================== Чистая логика партии (без DOM) ==================== */

/* Всего карточек на поле */
function cellsCount() {
  const cells = CONFIG.ROWS * CONFIG.COLS;
  return Math.max(2, cells - (cells % 2));
}

/* Число пар в партии: половина поля, но не больше числа картинок из конфига */
function pairsCount() {
  const raw = Math.floor(cellsCount() / 2);
  return Math.max(1, Math.min(CONFIG.FACE_ASSETS.length, raw));
}

/* Случайный набор уникальных «лиц» для партии (индексы в CONFIG.FACE_ASSETS) */
function pickFaces(pairs) {
  const idx = [];
  for (let i = 0; i < CONFIG.FACE_ASSETS.length; i++) idx.push(i);
  shuffleArray(idx);
  return idx.slice(0, Math.max(0, Math.min(pairs, idx.length)));
}

/* Колода партии: каждое лицо ровно два раза, порядок случайный */
function createDeck() {
  const faces = pickFaces(pairsCount());
  const deck = [];
  for (let i = 0; i < faces.length; i++) deck.push(faces[i], faces[i]);
  return shuffleArray(deck);
}

/* Состояние карточек по колоде */
function createCards(deck) {
  return deck.map((face) => ({ face: face, open: false, matched: false }));
}

/* Совпали ли карточки */
function isMatch(a, b) {
  return !!a && !!b && a.face === b.face;
}

/* Все пары найдены? */
function isAllMatched(cards) {
  return cards.length > 0 && cards.every((card) => card.matched);
}

/*
 * Итог хода (две открытые карточки):
 *   совпали   -> карточки становятся matched, попытки не тратятся;
 *   не совпали -> попытка сгорает (закрытие карточек — на совести вызывающего).
 */
function applyTurn(cards, i, j, attemptsLeft) {
  const a = cards[i];
  const b = cards[j];
  if (!a || !b || i === j || a.matched || b.matched) {
    return { type: 'ignored', attemptsLeft: attemptsLeft };
  }
  if (isMatch(a, b)) {
    a.open = true;
    b.open = true;
    a.matched = true;
    b.matched = true;
    return { type: 'match', attemptsLeft: attemptsLeft };
  }
  return { type: 'mismatch', attemptsLeft: Math.max(0, attemptsLeft - 1) };
}

/* ============================== Состояние ============================== */

const SCREEN_IDS = {
  start: 'screen-start',
  rules: 'screen-rules',
  game: 'screen-game',
  win: 'screen-win',
  lose: 'screen-lose',
};

const state = {
  cards: [],             // карточки партии: { face, open, matched }
  opened: [],            // индексы открытых карточек (0..2)
  pairsTotal: 0,         // сколько пар на поле
  pairsFound: 0,         // сколько пар уже найдено
  attemptsLimit: 0,      // лимит промахов
  attemptsLeft: 0,       // сколько промахов осталось
  moves: 0,              // ходов (пар карточек) сделано
  busy: false,           // идёт анимация — ввод заблокирован
  soundOn: true,
  screen: 'start',
  gameId: 0,             // растёт при новой партии/выходе — отменяет старые асинхронные шаги
  cardElements: [],
};

/* ============================ Telegram / звук ============================ */

function getWindow() {
  return typeof window !== 'undefined' ? window : null;
}

function getTg() {
  const w = getWindow();
  if (!w || !w.Telegram || !w.Telegram.WebApp) return null;
  return w.Telegram.WebApp;
}

/* ======================= Размер поля (макет 375×734) ======================= */

/*
 * Поле нарисовано под 375×734 (см. .app в main.css): крупнее его не растягиваем
 * (на десктопе макет просто стоит по центру окна), а если окно WebApp меньше
 * макета — пропорционально уменьшаем через CSS-переменную --app-scale.
 * Базовые размеры читаем у самого .app, чтобы не дублировать числа из стилей.
 */
function fitApp() {
  if (typeof document === 'undefined' || typeof document.querySelector !== 'function') return;
  const app = document.querySelector('.app');
  const w = getWindow();
  if (!app || !w) return;
  const vw = w.innerWidth || 0;
  const vh = w.innerHeight || 0;
  const baseW = app.offsetWidth || 0;
  const baseH = app.offsetHeight || 0;
  if (!vw || !vh || !baseW || !baseH) return;
  const scale = Math.min(1, vw / baseW, vh / baseH);
  try {
    app.style.setProperty('--app-scale', String(scale));
  } catch (e) { /* в тестовом DOM стилей может не быть */ }
}

/* Пересчёт масштаба: поворот экрана, изменение окна WebApp, зум и т.п. */
function bindResize() {
  const w = getWindow();
  if (!w || typeof w.addEventListener !== 'function') return;
  w.addEventListener('resize', fitApp);
  w.addEventListener('orientationchange', fitApp);
  if (w.visualViewport && typeof w.visualViewport.addEventListener === 'function') {
    w.visualViewport.addEventListener('resize', fitApp);
  }
}

function initTelegram() {
  const tg = getTg();
  if (!tg) return;
  try { tg.ready(); } catch (e) { /* вне Telegram методы могут отсутствовать */ }
  try { tg.expand(); } catch (e) { /* ... */ }
  try {
    if (typeof tg.disableVerticalSwipes === 'function') tg.disableVerticalSwipes();
  } catch (e) { /* ... */ }
  try {
    if (typeof tg.onEvent === 'function') tg.onEvent('viewportChanged', fitApp);
  } catch (e) { /* ... */ }
  try {
    if (tg.BackButton && typeof tg.BackButton.onClick === 'function') {
      tg.BackButton.onClick(() => {
        if (state.screen === 'game') leaveGame();
        else if (state.screen === 'rules') showScreen('start');
      });
    }
  } catch (e) { /* ... */ }
}

function updateTelegramBackButton() {
  const tg = getTg();
  if (!tg || !tg.BackButton) return;
  try {
    if (state.screen === 'game' || state.screen === 'rules') tg.BackButton.show();
    else tg.BackButton.hide();
  } catch (e) { /* ... */ }
}

const audioCache = {};

/* play() возвращает промис, который может отклониться (автоплей в WebView) */
function safePlay(audio) {
  if (!audio) return;
  try {
    const promise = audio.play();
    if (promise && typeof promise.catch === 'function') promise.catch(() => {});
  } catch (e) { /* звук не критичен для игры */ }
}

function playSound(name) {
  if (!state.soundOn) return;
  const src = CONFIG.SOUNDS ? CONFIG.SOUNDS[name] : '';
  if (!src) return;
  const w = getWindow();
  if (!w || typeof w.Audio !== 'function') return;
  try {
    if (!audioCache[name]) audioCache[name] = new w.Audio(src);
    const audio = audioCache[name];
    audio.currentTime = 0;
    safePlay(audio);
  } catch (e) { /* звук не критичен для игры */ }
}

/* ============================ Фоновая музыка ============================ */

let musicAudio = null;

function musicVolume() {
  const v = Number(CONFIG.MUSIC_VOLUME);
  if (!isFinite(v)) return 0.35;
  return Math.max(0, Math.min(1, v));
}

/* Один-единственный Audio на всю игру: зацикленная мелодия */
function getMusicAudio() {
  const src = CONFIG.MUSIC ? String(CONFIG.MUSIC) : '';
  if (!src) return null;
  if (!musicAudio) {
    const w = getWindow();
    if (!w || typeof w.Audio !== 'function') return null;
    try {
      musicAudio = new w.Audio(src);
      musicAudio.loop = true;
      musicAudio.preload = 'auto';
      musicAudio.volume = musicVolume();
    } catch (e) {
      musicAudio = null;
    }
  }
  return musicAudio;
}

/* Мелодия с начала — когда начинается партия */
function startMusic() {
  if (!state.soundOn) return;
  const audio = getMusicAudio();
  if (!audio) return;
  try { audio.currentTime = 0; } catch (e) { /* ... */ }
  safePlay(audio);
}

/* Продолжить с места паузы — когда звук включили обратно */
function resumeMusic() {
  if (!state.soundOn) return;
  safePlay(getMusicAudio());
}

function pauseMusic() {
  if (!musicAudio) return;
  try { musicAudio.pause(); } catch (e) { /* ... */ }
}

/* Остановить мелодию: пауза и возврат в начало (итоги партии, выход на старт) */
function stopMusic() {
  pauseMusic();
  if (!musicAudio) return;
  try { musicAudio.currentTime = 0; } catch (e) { /* ... */ }
}

/* Кнопка звука: глушит/возвращает и эффекты, и мелодию.
 * При включении ничего не проигрываем: мелодия просто продолжает играть
 * с того места, где её поставили на паузу. */
function toggleSound() {
  state.soundOn = !state.soundOn;
  const icon = document.getElementById('sound-icon');
  if (icon) icon.src = state.soundOn ? 'pic/sound_on.png' : 'pic/sound_off.png';
  if (!state.soundOn) {
    pauseMusic();
    return;
  }
  if (state.screen === 'game') resumeMusic();
}

/* ============================== Отрисовка ============================== */

function setText(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

function showScreen(name) {
  state.screen = name;
  Object.keys(SCREEN_IDS).forEach((key) => {
    const el = document.getElementById(SCREEN_IDS[key]);
    if (el) el.classList.toggle('active', key === name);
  });
  updateTelegramBackButton();
}

/* Карточка: рубашка + лицевая сторона (картинка лица из CONFIG.FACE_ASSETS) */
function makeCardElement(faceIndex, index) {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'card';
  el.dataset.index = String(index);
  el.setAttribute('aria-label', 'Карточка ' + (index + 1));

  const inner = document.createElement('span');
  inner.className = 'card-inner';

  const back = document.createElement('img');
  back.className = 'card-side card-side-back';
  back.src = CONFIG.CARD_BACK_ASSET;
  back.alt = '';

  const face = document.createElement('img');
  face.className = 'card-side card-side-face';
  face.src = CONFIG.FACE_ASSETS[faceIndex];
  face.alt = '';

  inner.appendChild(back);
  inner.appendChild(face);
  el.appendChild(inner);

  el.addEventListener('click', () => openCard(index));
  return el;
}

function renderBoard() {
  const board = document.getElementById('board');
  if (!board) return;
  board.innerHTML = '';
  board.style.gridTemplateColumns = 'repeat(' + CONFIG.COLS + ', 1fr)';

  state.cardElements = [];
  state.cards.forEach((card, i) => {
    const el = makeCardElement(card.face, i);
    board.appendChild(el);
    state.cardElements.push(el);
  });
}

function renderCard(index) {
  const el = state.cardElements[index];
  const card = state.cards[index];
  if (!el || !card) return;
  el.classList.remove('wrong');
  el.classList.toggle('open', !!card.open);
  el.classList.toggle('matched', !!card.matched);
}

function renderStats() {
  setText('stat-pairs', state.pairsFound + ' / ' + state.pairsTotal);
  setText('stat-attempts', state.attemptsLeft + ' / ' + state.attemptsLimit);
}

function renderRulesText() {
  const el = document.getElementById('rules-text');
  if (el) el.innerHTML = CONFIG.TEXTS.RULES_HTML;
}

function renderLoseText() {
  const el = document.getElementById('lose-text');
  if (!el) return;
  el.innerHTML = String(CONFIG.TEXTS.LOSE_HTML)
    .replace('{found}', String(state.pairsFound))
    .replace('{total}', String(state.pairsTotal));
}

function renderWinScreen() {
  setText('win-moves', String(state.moves));
  setText('win-attempts', state.attemptsLeft + ' / ' + state.attemptsLimit);
}

/* ============================== Ход игры ============================== */

/* Тап по карточке: открываем её, на второй карточке разыгрываем ход */
async function openCard(index) {
  if (state.busy || state.screen !== 'game') return;
  const card = state.cards[index];
  if (!card || card.matched || card.open) return;
  if (state.opened.length >= 2) return;

  card.open = true;
  renderCard(index);
  playSound('flip');
  state.opened.push(index);
  if (state.opened.length < 2) return;

  const first = state.opened[0];
  const second = state.opened[1];
  const gameId = state.gameId;

  state.moves += 1;
  state.busy = true;

  const result = applyTurn(state.cards, first, second, state.attemptsLeft);

  // пара найдена: карточки остаются открытыми
  if (result.type === 'match') {
    state.opened = [];
    state.pairsFound += 1;
    await sleep(CONFIG.ANIM_MATCH_MS);
    if (gameId !== state.gameId) return;
    renderCard(first);
    renderCard(second);
    renderStats();
    playSound('match');
    state.busy = false;
    if (isAllMatched(state.cards)) finishWin();
    return;
  }

  // не совпали: попытка сгорает, карточки закрываются обратно
  state.attemptsLeft = result.attemptsLeft;
  renderStats();
  playSound('miss');
  markWrong(first);
  markWrong(second);
  await sleep(CONFIG.ANIM_MISMATCH_MS);
  if (gameId !== state.gameId) return;
  state.cards[first].open = false;
  state.cards[second].open = false;
  state.opened = [];
  renderCard(first);
  renderCard(second);
  state.busy = false;
  if (state.attemptsLeft <= 0) finishLose();
}

/* Подсветка «не совпало» (класс снимается в renderCard) */
function markWrong(index) {
  const el = state.cardElements[index];
  if (el) el.classList.add('wrong');
}

/* ============================ Итоги партии ============================ */

function finishWin() {
  state.busy = true;
  stopMusic();
  playSound('win');
  renderWinScreen();
  showScreen('win');
}

function finishLose() {
  state.busy = true;
  stopMusic();
  playSound('lose');
  renderLoseText();
  showScreen('lose');
}

function newGame() {
  state.gameId += 1;
  state.cards = createCards(createDeck());
  state.opened = [];
  state.pairsTotal = state.cards.length / 2;
  state.pairsFound = 0;
  state.attemptsLimit = Math.max(1, Math.round(CONFIG.ATTEMPTS_LIMIT));
  state.attemptsLeft = state.attemptsLimit;
  state.moves = 0;
  state.busy = false;
  showScreen('game');
  renderBoard();
  renderStats();
  startMusic();
}

/* Выход на стартовый экран из партии (стрелка «назад» / BackButton Telegram) */
function leaveGame() {
  state.gameId += 1;
  state.busy = false;
  state.opened = [];
  stopMusic();
  showScreen('start');
}

/* Отправка результата боту: бот выдаёт промокод дня */
function sendWinResult() {
  const payload = {
    game: 'findpair',
    result: 'win',
    pairs_total: state.pairsTotal,
    pairs_found: state.pairsFound,
    attempts_limit: state.attemptsLimit,
    attempts_left: state.attemptsLeft,
    moves: state.moves,
  };

  const tg = getTg();
  if (tg && tg.initData && typeof tg.sendData === 'function') {
    tg.sendData(JSON.stringify(payload));
    return;
  }

  // Локальный запуск вне Telegram — показываем, что ушло бы боту
  const w = getWindow();
  const msg = 'Данные для бота: ' + JSON.stringify(payload);
  if (w && typeof w.alert === 'function') w.alert(msg);
}

function exitGame() {
  const tg = getTg();
  if (tg && typeof tg.close === 'function') {
    tg.close();
    return;
  }
  const w = getWindow();
  if (w && typeof w.close === 'function') w.close();
}

/* ============================ Инициализация ============================ */

function bindClick(id, handler) {
  const el = document.getElementById(id);
  if (el) el.addEventListener('click', handler);
}

function initApp() {
  if (!document.getElementById('board')) return;

  initTelegram();
  fitApp();
  bindResize();
  renderRulesText();

  bindClick('btn-start-play', newGame);
  bindClick('btn-start-rules', () => showScreen('rules'));
  bindClick('btn-rules-play', newGame);
  bindClick('btn-back', leaveGame);
  bindClick('btn-sound', toggleSound);
  bindClick('btn-promo', sendWinResult);
  bindClick('btn-lose-restart', newGame);
  bindClick('btn-lose-exit', exitGame);

  // Мелодию создаём заранее (без play) — она подгружается, пока игрок на старте
  getMusicAudio();

  showScreen('start');
}

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', initApp);
}

/* Экспорт чистых функций для автотестов в Node.js (в браузере module не определён) */
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    cellsCount: cellsCount,
    pairsCount: pairsCount,
    pickFaces: pickFaces,
    createDeck: createDeck,
    createCards: createCards,
    isMatch: isMatch,
    isAllMatched: isAllMatched,
    applyTurn: applyTurn,
  };
}
