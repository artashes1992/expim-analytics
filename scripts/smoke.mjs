// Сквозная проверка интерфейса в настоящем браузере (Chrome через playwright-core).
// Запуск: npm run build && npx vite preview --port 4317, затем
//   node scripts/smoke.mjs [url] [папка-для-скриншотов]
// Проверяет цифры на экране, детализацию, добавление операций с пересчётом, загрузки API,
// фильтр периода и отсутствие ошибок в консоли.

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const URL = process.argv[2] ?? 'http://localhost:4317/';
const SHOTS = process.argv[3] ?? null;
const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const NBSP = /\u00a0/g;
const norm = (s) => (s ?? '').replace(NBSP, ' ').replace(/\s+/g, ' ').trim();

let failed = 0;
function check(name, actual, expected) {
  const ok = norm(actual) === norm(expected);
  if (!ok) failed++;
  console.log(`${ok ? '✓' : '✗'} ${name}: ${norm(actual)}${ok ? '' : `   (ожидалось: ${expected})`}`);
}
function checkTrue(name, cond, extra = '') {
  if (!cond) failed++;
  console.log(`${cond ? '✓' : '✗'} ${name}${extra ? `: ${extra}` : ''}`);
}

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, locale: 'ru-RU' });
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(String(e)));

async function shot(name, opts = {}) {
  if (!SHOTS) return;
  await page.waitForTimeout(350); // дождаться окончания анимаций
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `${name}.png`), ...opts });
}
const kpi = (metric) => page.locator(`.kpi[data-metric="${metric}"] .kpi__value`).innerText();

await page.goto(URL);
await page.locator('.kpi').first().waitFor();

console.log('— Исходные тестовые данные, весь период');
check('Прибыль', await kpi('profit'), '1 610 ₽');
check('Выручка', await kpi('revenue'), '6 900 ₽');
check('Себестоимость', await kpi('cogs'), '4 000 ₽');
check('Расходы МП', await kpi('expenses'), '1 290 ₽');
check('Остатки', await kpi('stock'), '2 800 ₽');
check('Маржа', await page.locator('.kpi[data-metric="profit"] .kpi__sub').innerText(), 'маржинальность 23,33%');
checkTrue('Сверка движения сходится', (await page.locator('#stock .check--ok').count()) === 1);
await shot('01-dashboard', { fullPage: true });

console.log('— Детализация прибыли');
await page.locator('.kpi[data-metric="profit"]').click();
await page.locator('.drawer').waitFor();
check('Итог в панели', await page.locator('.drawer__total').innerText(), '1 610 ₽');
checkTrue('Сумма строк = показатель', (await page.locator('.drawer > .check--ok').count()) === 1, norm(await page.locator('.drawer > .check').innerText()));
checkTrue('В панели 3 продажи', (await page.locator('.drawer .dsale').count()) === 3);
await shot('02-drill-profit');
await page.keyboard.press('Escape');

console.log('— Детализация ячейки «Товар А × Ozon, себестоимость»');
await page.locator('#products .expander').first().click();
const subRow = page.locator('#products .row-sub').filter({ hasText: 'Ozon' }).first();
await subRow.locator('.num--link').nth(1).click();
check('Себестоимость А-Ozon', await page.locator('.drawer__total').innerText(), '1 800 ₽');
checkTrue('Списаны две партии', (await page.locator('.drawer .dlines__cost').count()) === 2);
await shot('03-drill-cogs');
await page.keyboard.press('Escape');

console.log('— Добавление продажи 08.12 WB, Товар А 1 × 1600, комиссия 160, логистика 50');
await page.getByRole('button', { name: '+ Операция' }).click();
const modal = page.locator('.modal');
await modal.locator('input[type="date"]').fill('2026-12-08');
await modal.locator('select').first().selectOption('wb');
await modal.locator('select').nth(1).selectOption({ label: 'Товар А' });
const inputs = modal.locator('input:not([type="date"])');
await inputs.nth(0).fill('1');
await inputs.nth(1).fill('1600');
await inputs.nth(2).fill('160');
await inputs.nth(3).fill('50');
await inputs.nth(4).fill('');
check('Подсказка об остатке', await modal.locator('.field__hint').first().innerText(), 'Можно продать на 08.12.2026: 1 шт.');
await shot('04-add-sale');
await modal.getByRole('button', { name: 'Добавить и пересчитать' }).click();
await page.locator('.toast').waitFor();
check('Прибыль после продажи', await kpi('profit'), '2 000 ₽');
check('Остатки после продажи', await kpi('stock'), '1 800 ₽');
checkTrue('Уведомление «было → стало»', norm(await page.locator('.toast').innerText()).includes('Прибыль: 1 610 ₽ → 2 000 ₽ (+390 ₽)'), norm(await page.locator('.toast').innerText()));
await shot('05-after-sale');

console.log('— Проверка остатка: вторая продажа Товара А той же датой должна быть отклонена');
await page.getByRole('button', { name: '+ Операция' }).click();
await modal.locator('input[type="date"]').fill('2026-12-08');
await modal.locator('select').nth(1).selectOption({ label: 'Товар А' });
await modal.getByRole('button', { name: 'Добавить и пересчитать' }).click();
checkTrue('Ошибка «нет остатка»', (await modal.locator('.field__error').innerText()).includes('Нет остатка'), norm(await modal.locator('.field__error').innerText()));
await page.keyboard.press('Escape');

console.log('— Отмена продажи');
await page.locator('.toast').getByRole('button', { name: 'Отменить' }).click();
check('Прибыль после отмены', await kpi('profit'), '1 610 ₽');

console.log('— Поступление задним числом: 02.12 Товар А 2 × 700');
await page.getByRole('button', { name: '+ Операция' }).click();
await modal.getByRole('tab', { name: 'Поступление товара' }).click();
await modal.locator('input[type="date"]').fill('2026-12-02');
await modal.locator('select').first().selectOption({ label: 'Товар А' });
const rin = modal.locator('input:not([type="date"])');
await rin.nth(0).fill('2');
await rin.nth(1).fill('700');
await modal.getByRole('button', { name: 'Добавить и пересчитать' }).click();
await page.locator('.toast').waitFor();
check('Себестоимость', await kpi('cogs'), '3 400 ₽');
check('Прибыль', await kpi('profit'), '2 210 ₽');
check('Остатки', await kpi('stock'), '4 800 ₽');
await page.locator('.toast').getByRole('button', { name: 'Отменить' }).click();
check('После отмены прибыль', await kpi('profit'), '1 610 ₽');

console.log('— Загрузки API');
await page.locator('#journal').scrollIntoViewIfNeeded();
await page.getByRole('tab', { name: /Загрузки из API/ }).click();
await page.getByRole('button', { name: 'Повторить загрузку Ozon' }).click();
checkTrue('Повтор Ozon без дублей', norm(await page.locator('.toast').innerText()).includes('новых 0, изменено 0, без изменений 8'), norm(await page.locator('.toast').innerText()));
check('Прибыль не изменилась', await kpi('profit'), '1 610 ₽');
await page.getByRole('button', { name: /Получить пересчёт WB/ }).click();
checkTrue('Пересчёт WB: 1 изменение', norm(await page.locator('.toast').innerText()).includes('изменено 1, без изменений 3'), norm(await page.locator('.toast').innerText()));
check('Прибыль после пересчёта WB', await kpi('profit'), '1 580 ₽');
checkTrue('Журнал изменений', norm(await page.locator('.changes').innerText()).includes('50 ₽ → 80 ₽'), norm(await page.locator('.changes').innerText()));
await page.locator('#journal').screenshot(SHOTS ? { path: join(SHOTS, '06-api.png') } : {});

console.log('— Сброс к тестовым данным');
page.once('dialog', (d) => d.accept());
await page.getByRole('button', { name: 'Сбросить к тестовым данным' }).click();
check('Прибыль после сброса', await kpi('profit'), '1 610 ₽');

console.log('— Фильтр периода: 05.12.2026');
await page.locator('.period__date input').nth(0).fill('2026-12-05');
await page.locator('.period__date input').nth(1).fill('2026-12-05');
check('Выручка за 05.12', await kpi('revenue'), '3 000 ₽');
check('Прибыль за 05.12', await kpi('profit'), '650 ₽');
check('Остатки на 05.12', await kpi('stock'), '5 000 ₽');
console.log('— Фильтр периода: 06–07.12');
await page.locator('.period__date input').nth(0).fill('2026-12-06');
await page.locator('.period__date input').nth(1).fill('2026-12-07');
check('Прибыль за 06–07.12', await kpi('profit'), '960 ₽');
check('Остатки на 07.12', await kpi('stock'), '2 800 ₽');
await page.getByRole('button', { name: 'Весь период' }).click();
check('Снова весь период', await kpi('profit'), '1 610 ₽');

console.log('— Мобильная ширина');
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(URL);
await page.locator('.kpi').first().waitFor();
const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
checkTrue('Нет горизонтальной прокрутки страницы', overflow <= 0, `${overflow}px`);
await shot('07-mobile', { fullPage: true });

checkTrue('Ошибок в консоли нет', errors.length === 0, errors.join(' | '));
await browser.close();
console.log(failed ? `\nПРОВАЛЕНО проверок: ${failed}` : '\nВсе проверки интерфейса пройдены');
process.exit(failed ? 1 : 0);
