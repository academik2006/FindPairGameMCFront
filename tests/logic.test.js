/*
 * Автотест чистой логики фронта «Найди пару» (Node.js).
 * Запуск: node tests/logic.test.js
 */
const path = require('path');

const FRONT = path.join(__dirname, '..');

global.CONFIG = require(path.join(FRONT, 'config.js'));
const game = require(path.join(FRONT, 'game.js'));

let failed = 0;

function check(name, cond, extra) {
  if (cond) {
    console.log('OK   ' + name);
  } else {
    failed += 1;
    console.log('FAIL ' + name + (extra !== undefined ? ' -> ' + JSON.stringify(extra) : ''));
  }
}

/* ---------- размеры поля ---------- */
check('cellsCount = 12', game.cellsCount() === 12, game.cellsCount());
check('pairsCount = 6', game.pairsCount() === 6, game.pairsCount());
check('картинок хватает на все пары', CONFIG.FACE_ASSETS.length >= game.pairsCount());

/* ---------- колода ---------- */
const deck = game.createDeck();
const freq = {};
deck.forEach((f) => { freq[f] = (freq[f] || 0) + 1; });

check('в колоде 12 карточек', deck.length === 12, deck.length);
check('каждое лицо ровно дважды', Object.keys(freq).length === 6 && Object.values(freq).every((n) => n === 2), freq);
check('индексы лиц в пределах FACE_ASSETS', deck.every((f) => f >= 0 && f < CONFIG.FACE_ASSETS.length));

/* перемешивание действительно случайное (10 колод не идентичны) */
const decks = new Set();
for (let i = 0; i < 10; i++) decks.add(game.createDeck().join(','));
check('колода перемешивается', decks.size > 1, decks.size);

/* ---------- ходы ---------- */
const cards = game.createCards(game.createDeck());
const firstFace = cards[0].face;
const twin = cards.findIndex((c, i) => i > 0 && c.face === firstFace);
const stranger = cards.findIndex((c) => c.face !== firstFace);

const matched = game.applyTurn(cards, 0, twin, 5);
check('совпавшая пара: match', matched.type === 'match', matched);
check('совпавшая пара: попытки не тратятся', matched.attemptsLeft === 5, matched.attemptsLeft);
check('совпавшая пара: карточки matched', cards[0].matched && cards[twin].matched);
check('после совпадения не все пары найдены', game.isAllMatched(cards) === false);

/* промах разыгрываем на нетронутых карточках */
const openCards = cards.filter((c) => !c.matched);
const missA = cards.indexOf(openCards[0]);
const missB = cards.indexOf(openCards.find((c) => c.face !== openCards[0].face));

const missed = game.applyTurn(cards, missA, missB, 5);
check('несовпавшие: mismatch', missed.type === 'mismatch', missed);
check('несовпавшие: попытка сгорела', missed.attemptsLeft === 4, missed.attemptsLeft);
check('несовпавшие: карточка не matched', cards[missB].matched === false);
check('несовпавшие: попытки не уходят в минус', game.applyTurn(cards, missA, missB, 0).attemptsLeft === 0);
check('тот же индекс игнорируется', game.applyTurn(cards, missA, missA, 5).type === 'ignored');
check('уже найденная карточка игнорируется', game.applyTurn(cards, 0, stranger, 5).type === 'ignored');

/* ---------- партия целиком: игрок знает, где пары ---------- */
function playPerfectGame() {
  const cards2 = game.createCards(game.createDeck());
  let attemptsLeft = CONFIG.ATTEMPTS_LIMIT;
  let moves = 0;
  let pairsFound = 0;

  for (let i = 0; i < cards2.length; i++) {
    if (cards2[i].matched) continue;
    const j = cards2.findIndex((c, k) => k !== i && !c.matched && c.face === cards2[i].face);
    if (j < 0) continue;
    moves += 1;
    const res = game.applyTurn(cards2, i, j, attemptsLeft);
    attemptsLeft = res.attemptsLeft;
    if (res.type === 'match') pairsFound += 1;
  }
  return { cards: cards2, attemptsLeft: attemptsLeft, moves: moves, pairsFound: pairsFound };
}

const perfect = playPerfectGame();
check('идеальная партия выигрывается за 6 ходов', perfect.moves === 6, perfect.moves);
check('идеальная партия: 6 пар найдено', perfect.pairsFound === 6, perfect.pairsFound);
check('идеальная партия: попытки не потрачены', perfect.attemptsLeft === CONFIG.ATTEMPTS_LIMIT, perfect.attemptsLeft);
check('идеальная партия: все пары matched', game.isAllMatched(perfect.cards) === true);

/* ---------- поражение: только промахи ---------- */
const cards3 = game.createCards(game.createDeck());
let attempts = CONFIG.ATTEMPTS_LIMIT;
let mismatches = 0;
for (let i = 0; i < cards3.length && attempts > 0; i++) {
  const j = cards3.findIndex((c, k) => k > i && c.face !== cards3[i].face);
  if (j < 0) continue;
  const res = game.applyTurn(cards3, i, j, attempts);
  attempts = res.attemptsLeft;
  if (res.type === 'mismatch') mismatches += 1;
}
check('после ATTEMPTS_LIMIT промахов попытки = 0', attempts === 0, attempts);
check('промахов ровно ATTEMPTS_LIMIT', mismatches === CONFIG.ATTEMPTS_LIMIT, mismatches);
check('при нуле попыток пары не найдены', game.isAllMatched(cards3) === false);

/* ---------- картинки из конфига существуют ---------- */
const fs = require('fs');
const missing = [CONFIG.CARD_BACK_ASSET].concat(CONFIG.FACE_ASSETS)
  .filter((rel) => !fs.existsSync(path.join(FRONT, rel)));
check('все ассеты карточек на месте', missing.length === 0, missing);

console.log(failed ? '\nПРОВАЛЕНО: ' + failed : '\nВсе проверки пройдены');
process.exit(failed ? 1 : 0);
