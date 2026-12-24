/*
 * Проверка целостности фронта «Найди пару»:
 *   - все локальные ассеты из index.html / main.css / config.js существуют;
 *   - все id, к которым обращается game.js, есть в index.html.
 * Запуск: node tests/assets.test.js
 */
const fs = require('fs');
const path = require('path');

const FRONT = path.join(__dirname, '..');
const read = (name) => fs.readFileSync(path.join(FRONT, name), 'utf8');

const html = read('index.html');
const css = read('main.css');
const gameJs = read('game.js');
const configSrc = read('config.js');

let failed = 0;
const check = (name, cond, extra) => {
  if (cond) console.log('OK   ' + name);
  else { failed += 1; console.log('FAIL ' + name + (extra !== undefined ? ' -> ' + JSON.stringify(extra) : '')); }
};

/* ссылки из html */
const htmlRefs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)]
  .map((m) => m[1])
  .filter((u) => !/^https?:/.test(u));
const missingHtml = htmlRefs.filter((rel) => !fs.existsSync(path.join(FRONT, rel)));
check('ассеты из index.html на месте', missingHtml.length === 0, missingHtml);

/* ссылки из css */
const cssRefs = [...css.matchAll(/url\('([^']+)'\)/g)].map((m) => m[1]);
const missingCss = cssRefs.filter((rel) => !fs.existsSync(path.join(FRONT, rel)));
check('ассеты из main.css на месте', missingCss.length === 0, missingCss);

/* ссылки из config.js: картинки (pic/) и звуки (music/) */
const configRefs = [...configSrc.matchAll(/'(pic\/[^']+)'/g)].map((m) => m[1]);
const missingConfig = configRefs.filter((rel) => !fs.existsSync(path.join(FRONT, rel)));
check('ассеты из config.js на месте', missingConfig.length === 0, missingConfig);

/* все включённые звуки и мелодия существуют файлами */
const cfg = require(path.join(FRONT, 'config.js'));
const soundRefs = Object.values(cfg.SOUNDS || {}).filter((v) => v);
if (cfg.MUSIC) soundRefs.push(cfg.MUSIC);
const missingSounds = soundRefs.filter((rel) => !fs.existsSync(path.join(FRONT, rel)));
check('звуки и мелодия из config.js на месте', missingSounds.length === 0, missingSounds);
console.log('     звуки: ' + (soundRefs.join(', ') || '— выключены'));

/* id из game.js -> index.html */
const htmlIds = new Set([...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]));
const jsIds = new Set([
  ...[...gameJs.matchAll(/getElementById\('([^']+)'\)/g)].map((m) => m[1]),
  ...[...gameJs.matchAll(/setText\('([^']+)'/g)].map((m) => m[1]),
  ...[...gameJs.matchAll(/bindClick\('([^']+)'/g)].map((m) => m[1]),
  ...[...gameJs.matchAll(/'(screen-[a-z]+)'/g)].map((m) => m[1]),
]);
const missingIds = [...jsIds].filter((id) => !htmlIds.has(id));
check('все id из game.js есть в index.html', missingIds.length === 0, missingIds);

/* все 5 экранов присутствуют и только старт активен по умолчанию */
const screens = [...html.matchAll(/id="(screen-[a-z]+)"/g)].map((m) => m[1]);
check('5 экранов в разметке', screens.length === 5, screens);
const activeScreens = [...html.matchAll(/class="screen active"/g)].length;
check('по умолчанию активен один экран', activeScreens === 1, activeScreens);

/* порядок скриптов */
const cfgPos = html.indexOf('config.js');
const gamePos = html.indexOf('game.js');
check('config.js подключается раньше game.js', cfgPos > 0 && gamePos > cfgPos, { cfgPos, gamePos });

/* шрифты */
['fonts/commissioner.ttf', 'fonts/commissioner_bold.ttf'].forEach((f) => {
  check('шрифт ' + f, fs.existsSync(path.join(FRONT, f)));
});

console.log('\nФайлы фронта:');
fs.readdirSync(FRONT).forEach((name) => console.log('  ' + name));

console.log(failed ? '\nПРОВАЛЕНО: ' + failed : '\nВсе проверки пройдены');
process.exit(failed ? 1 : 0);
