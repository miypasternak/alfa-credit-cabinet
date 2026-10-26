// Сквозной сценарий: 5 персон + аналитик против запущенного стенда (по умолчанию Docker, http://localhost:8080;
// другой адрес — переменная E2E_BASE). Один раз: npm i --no-save playwright@1.64.1 && npx playwright install chromium,
// затем npm run e2e.
import { chromium } from 'playwright';

const BASE = process.env.E2E_BASE ?? 'http://localhost:8080';
const OUT = new URL('./shots/', import.meta.url).pathname;
await import('node:fs').then((fs) => fs.mkdirSync(OUT, { recursive: true }));
const errors = [];
const log = (...a) => console.log('•', ...a);

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });

function watch(page, name) {
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`[${name}] ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`[${name}] PAGEERROR ${e.message}`));
}

const page = await ctx.newPage();
watch(page, 'client');
await page.goto(BASE + '/');
await page.waitForSelector('text=Сколько будет платёж');
await page.screenshot({ path: OUT + '01-landing.png', fullPage: false });
await page.locator('#calculator').scrollIntoViewIfNeeded();
await page.screenshot({ path: OUT + '02-landing-calc.png' });

// чистое состояние (как «Демо» → «Сброс»): прогон не зависит от предыдущих
await page.evaluate(() => fetch('/api/v1/demo/reset', { method: 'POST' }));
// ускоряем конвейер для теста
await page.evaluate(() => fetch('/api/v1/demo/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ speed: 10 }) }));

await page.goto(BASE + '/login');
await page.waitForSelector('text=Демо-аккаунты');
await page.screenshot({ path: OUT + '03-login.png' });

async function loginAs(p, email) {
  await p.goto(BASE + '/login');
  await p.getByRole('button', { name: new RegExp(email.replace('.', '\\.')) }).click();
  await p.waitForURL(/\/(app|bank)/);
}

async function startScenario(p) {
  await p.getByRole('button', { name: 'Демо' }).click();
  await p.getByRole('button', { name: /Начать заявку с этими параметрами/ }).click();
  try {
    await p.waitForURL(/\/app\/apply\//, { timeout: 8000 });
  } catch (e) {
    await p.screenshot({ path: OUT + 'fail.png' });
    console.log('URL at fail', p.url());
    throw e;
  }
}

async function passWizard(p, { revenue } = {}) {
  await p.waitForSelector('text=Что и на сколько нужно');
  await p.getByRole('button', { name: 'Продолжить' }).click();
  await p.waitForSelector('text=Данные компании');
  await p.getByText('Данные верны', { exact: true }).click();
  await p.getByRole('button', { name: 'Продолжить' }).click();
  await p.waitForSelector('text=Финансовые показатели');
  if (revenue) {
    await p.locator('#rev').fill(String(revenue));
  }
  await p.getByText('Согласие на запрос кредитной истории', { exact: true }).click();
  await p.getByText('Согласие на обработку персональных данных', { exact: true }).click();
  await p.getByRole('button', { name: 'Продолжить' }).click();
  await p.waitForSelector('text=Проверьте заявку');
  await p.getByRole('button', { name: 'Отправить заявку' }).click();
  await p.waitForURL(/\/app\/applications\//);
}

async function waitStatus(p, label, timeout = 30000) {
  await p.locator('main').getByText(label, { exact: true }).first().waitFor({ timeout });
}

// ---------- 1. Кофейня: одобрение → подпись → выдача
await loginAs(page, 'coffee@demo.ru');
await page.waitForSelector('text=Лента для вас');
await page.waitForTimeout(600);
await page.screenshot({ path: OUT + '04-dashboard-coffee.png' });
await startScenario(page);
await page.waitForSelector('text=Что и на сколько нужно');
await page.screenshot({ path: OUT + '05-wizard-step1.png' });
await page.getByRole('button', { name: 'Продолжить' }).click();
await page.waitForSelector('text=Данные компании');
await page.screenshot({ path: OUT + '06-wizard-step2.png' });
await page.getByText('Данные верны', { exact: true }).click();
await page.getByRole('button', { name: 'Продолжить' }).click();
await page.waitForSelector('text=Финансовые показатели');
await page.getByRole('button', { name: 'Продолжить' }).click(); // без согласий — должны появиться ошибки
await page.waitForSelector('text=Без согласия банк не сможет запросить кредитную историю');
log('validation errors shown on step 3');
await page.getByText('Согласие на запрос кредитной истории', { exact: true }).click();
await page.getByText('Согласие на обработку персональных данных', { exact: true }).click();
await page.screenshot({ path: OUT + '07-wizard-step3.png' });
await page.getByRole('button', { name: 'Продолжить' }).click();
await page.waitForSelector('text=Проверьте заявку');
await page.getByRole('button', { name: 'Отправить заявку' }).click();
await page.waitForURL(/\/app\/applications\//);
await page.waitForTimeout(700);
await page.screenshot({ path: OUT + '08-app-checking.png' });
await waitStatus(page, 'Одобрено');
log('coffee approved');
await page.waitForTimeout(400);
await page.screenshot({ path: OUT + '09-app-approved.png', fullPage: true });
await page.getByRole('button', { name: /Принять условия/ }).click();
await page.waitForSelector('text=Кредитный договор');
await page.getByText('Я ознакомился с условиями договора').click();
await page.screenshot({ path: OUT + '10-sign.png' });
await page.getByRole('button', { name: /Подписать простой электронной подписью/ }).click();
await page.locator('#sign-pass').fill('wrong');
await page.getByRole('button', { name: 'Подписать', exact: true }).click();
await page.waitForSelector('text=Неверный пароль');
log('wrong password rejected');
await page.locator('#sign-pass').fill('demo');
await page.getByRole('button', { name: 'Подписать', exact: true }).click();
await waitStatus(page, 'Выдан');
log('coffee issued');
await page.waitForTimeout(500);
await page.screenshot({ path: OUT + '11-issued.png' });
await page.getByRole('link', { name: /График платежей/ }).first().click();
await page.waitForSelector('text=График платежей');
await page.screenshot({ path: OUT + '12-loan.png' });
await page.goto(BASE + '/app/feed');
await page.waitForSelector('text=Почему вы это видите');
await page.screenshot({ path: OUT + '13-feed-coffee.png' });
const coffeeFeed = await page.locator('article h3').allTextContents();

// помощник: подбор продукта по свободному тексту
await page.getByRole('banner').getByRole('button', { name: 'Финансовый помощник' }).click();
await page.getByLabel('Сообщение помощнику').fill('Нужно 2 млн на оборудование, верну за 2 года');
await page.getByRole('button', { name: 'Отправить', exact: true }).click();
await page.waitForSelector('text=Понял задачу', { timeout: 15000 });
await page.waitForSelector('text=В калькулятор');
log('assistant recommends');
await page.screenshot({ path: OUT + '13b-assistant.png' });
// переписка хранится на сервере: после перезагрузки страницы она на месте
await page.reload();
await page.getByRole('banner').getByRole('button', { name: 'Финансовый помощник' }).click();
await page.waitForSelector('text=Понял задачу', { timeout: 15000 });
log('assistant history survives reload');
await page.keyboard.press('Escape');
await page.keyboard.press('Escape');

// лента: скрыть новость → «Отменить»; скрыть → «Скрытые (1)» → «Вернуть»
const firstNews = page.locator('article').filter({ hasText: 'Общепит: спрос' });
await firstNews.hover();
await firstNews.getByRole('button', { name: 'Скрыть' }).click();
await page.getByRole('button', { name: 'Отменить' }).click();
await page.waitForTimeout(800);
if (!(await firstNews.count())) throw new Error('card not restored by undo');
await firstNews.hover();
await firstNews.getByRole('button', { name: 'Скрыть' }).click();
await page.getByRole('button', { name: /Скрытые \(1\)/ }).click();
await page.getByRole('button', { name: 'Вернуть' }).click();
await page.locator('article').filter({ hasText: 'Общепит: спрос' }).waitFor();
log('feed hide, undo and restore');
if (await page.locator('article').filter({ hasText: 'Ближайший платёж' }).getByRole('button', { name: 'Скрыть' }).count()) throw new Error('payment card must not be hideable');

// отмена черновика и удаление из списка
await startScenario(page);
const draftId = page.url().split('/apply/')[1].split(/[?#]/)[0];
await page.goto(BASE + '/app/applications/' + draftId);
await page.getByRole('button', { name: 'Ещё действия' }).click();
await page.getByRole('menuitem', { name: /Отменить заявку/ }).click();
await page.getByRole('button', { name: 'Отменить заявку' }).click();
await waitStatus(page, 'Отменена');
await page.getByRole('button', { name: 'Ещё действия' }).click();
await page.getByRole('menuitem', { name: /Удалить из списка/ }).click();
await page.getByRole('button', { name: 'Удалить', exact: true }).click();
await page.waitForURL(BASE + '/app/applications');
await page.screenshot({ path: OUT + '13c-applications.png' });
log('cancelled application deleted from list');

// студия синтетических данных: профиль → предпросмотр → создать → войти → удалить
await page.goto(BASE + '/login');
await page.getByText('Создать своего клиента').click();
await page.waitForURL(/\/studio/);
await page.getByRole('button', { name: /С просрочкой/ }).click();
await page.locator('aside').getByText('Отказ', { exact: true }).waitFor();
await page.getByRole('button', { name: /Создать клиента/ }).click();
await page.getByRole('dialog').getByText('Клиент создан').waitFor();
const studioCompany = (await page.getByRole('dialog').locator('p').first().textContent()).split(' · ')[0];
await page.getByRole('button', { name: /Войти как этот клиент/ }).click();
await page.waitForURL(/\/app/);
await page.getByText('Предложение появится после погашения просроченной задолженности').waitFor();
log('studio client created and logged in:', studioCompany);
await page.goto(BASE + '/studio');
await page.getByRole('tab', { name: /Созданные/ }).click();
await page.getByRole('button', { name: /^Удалить ООО|^Удалить АО|^Удалить ИП/ }).first().click();
await page.getByRole('dialog').getByRole('button', { name: 'Удалить' }).click();
await page.getByText('Пока никого нет').waitFor();
log('studio client deleted');

// ---------- 2. Логистика: контрпредложение
await loginAs(page, 'vector@demo.ru');
await startScenario(page);
await passWizard(page);
await waitStatus(page, 'Есть предложение');
log('vector counter offer');
const before = await page.locator('[aria-live=polite]').filter({ hasText: '₽' }).first().textContent();
const slider = page.getByRole('slider', { name: 'Срок предложения' });
await slider.focus();
for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowLeft');
const after = await page.locator('[aria-live=polite]').filter({ hasText: '₽' }).first().textContent();
log('counter amount changes with term:', before, '→', after);
await page.screenshot({ path: OUT + '14-counter-offer.png', fullPage: true });
// «Параметры заявки» следуют за ползунком

const offered = page.getByText('Предложено банком').locator('xpath=..');
const amountOnly = (t) => t.replace(/[^0-9]/g, '');
const offeredText = await offered.textContent();
if (!amountOnly(offeredText).startsWith(amountOnly(after))) throw new Error(`params do not follow slider: ${offeredText} vs ${after}`);
const chosenTerm = (await page.getByRole('slider', { name: 'Срок предложения' }).getAttribute('aria-valuenow'));
log('params follow slider:', offeredText.trim());
await page.getByRole('button', { name: 'Принять предложение' }).click();
await page.getByText('Подпишите договор').waitFor();
const termRow = await page.getByText('Срок', { exact: true }).locator('xpath=..').first().textContent();
if (!termRow.includes(chosenTerm)) throw new Error(`params term after accept: ${termRow}, chosen ${chosenTerm}`);
await page.getByText(/^Запрашивали:/).waitFor();
const vectorAppId = page.url().split('/').pop();
log('accepted counter: params', termRow.trim(), '· chosen', chosenTerm);

// ---------- 3. Пекарня: отказ
await loginAs(page, 'romashka@demo.ru');
await startScenario(page);
await passWizard(page);
await waitStatus(page, 'Не одобрено');
log('romashka rejected');
await page.waitForTimeout(300);
await page.screenshot({ path: OUT + '15-rejected.png', fullPage: true });

// ---------- 4. Молодой бизнес: документы → ручная проверка; сбой БКИ
await loginAs(page, 'start@demo.ru');
await page.evaluate(() => fetch('/api/v1/demo/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bkiDown: true, speed: 10 }) }));
await startScenario(page);
await passWizard(page);
await page.waitForSelector('text=/БКИ не отвечает|бюро не отвечает/', { timeout: 20000 });
await page.waitForTimeout(1200);
await page.screenshot({ path: OUT + '16-bki-retry.png' });
log('bki retry visible');
await page.evaluate(() => fetch('/api/v1/demo/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bkiDown: false }) }));
await waitStatus(page, 'Нужны документы', 40000);
log('start needs info');
for (let i = 0; i < 2; i++) {
  await page.getByRole('button', { name: /Тестовый документ/ }).first().click();
  await page.waitForTimeout(700);
}
await page.waitForSelector('text=Все документы на месте');
await page.screenshot({ path: OUT + '17-docs.png', fullPage: true });
await page.getByRole('button', { name: /Отправить на проверку/ }).click();
await waitStatus(page, 'У специалиста', 30000);
log('start manual review');

// ---------- 5. Завод: две компании, расхождение выручки → ручная проверка
await loginAs(page, 'factory@demo.ru');
await page.waitForSelector('text=Лента для вас');
await page.waitForSelector('aside article h3');
const factoryFeed = await page.locator('aside article h3').allTextContents();
await startScenario(page);
await passWizard(page, { revenue: 12000000 });
await waitStatus(page, 'У специалиста');
log('factory manual review');
await page.screenshot({ path: OUT + '18-manual-review.png' });

// ---------- 6. Аналитик в отдельной вкладке (своя сессия)
const bank = await ctx.newPage();
watch(bank, 'bank');
await bank.goto(BASE + '/login?as=analyst@demo.ru');
await bank.waitForURL(/\/bank/);
await bank.waitForSelector('text=Очередь заявок');
await bank.waitForTimeout(800);
await bank.screenshot({ path: OUT + '19-queue.png' });
// принятое контрпредложение у аналитика — с итоговыми суммой и сроком
await bank.goto(BASE + '/bank/applications/' + vectorAppId);
await bank.getByText('Запрошено изначально').waitFor();
const head = await bank.locator('h1').locator('xpath=../..').locator('p').first().textContent();
if (!head.includes(`на ${chosenTerm} мес.`)) throw new Error(`analyst header term: ${head}`);
log('analyst sees accepted terms:', head.trim());
await bank.goto(BASE + '/bank');
await bank.waitForSelector('text=Очередь заявок');
await bank.getByText('ООО «СтанкоПром»').filter({ visible: true }).first().click();
await bank.waitForSelector('text=Решение специалиста');
await bank.screenshot({ path: OUT + '20-review.png', fullPage: true });
// «Одобрить» — без полей суммы и срока, условия как в заявке
if (await bank.locator('#d-amount').count()) throw new Error('approve must not have editable amount');
const reviewHead = await bank.locator('h1').locator('xpath=../..').locator('p').first().textContent();
const [, reqAmount, reqTerm] = reviewHead.match(/·\s*([\d\s\u00a0]+)\s*₽ на (\d+) мес\./);
const approveTerms = await bank.getByTestId('approve-terms').textContent();
const digits = (t) => t.replace(/\D/g, '');
if (!digits(approveTerms).includes(digits(reqAmount)) || !approveTerms.includes(`${reqTerm} мес.`)) throw new Error(`approve terms: ${approveTerms} vs ${reviewHead}`);
log('approve terms fixed:', approveTerms.slice(0, 40));
await bank.getByText(/^Контр\u00ad?предложение$/).click();
// контрпредложение на запрошенных условиях запрещено
await bank.locator('#d-amount').fill(digits(reqAmount));
await bank.locator('#d-term').fill(reqTerm);
await bank.getByText('Условия совпадают с запросом клиента').waitFor();
await bank.locator('#d-amount').fill('20000000');
await bank.getByRole('button', { name: 'Сумма снижена с учётом фактических оборотов' }).click();
await bank.getByRole('button', { name: 'Принять решение' }).click();
await bank.waitForURL(BASE + '/bank');
log('analyst decided');

// клиент видит решение без перезагрузки
await waitStatus(page, 'Есть предложение', 15000);
log('client sees analyst decision live');
await page.waitForTimeout(600);
await page.screenshot({ path: OUT + '21-client-after-analyst.png', fullPage: true });

// ---------- 7. Мобильная вёрстка
const m = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', isMobile: true });
const mp = await m.newPage();
watch(mp, 'mobile');
await mp.goto(BASE + '/login?as=coffee@demo.ru');
await mp.waitForURL(/\/app/);
await mp.waitForSelector('text=Лента для вас');
await mp.screenshot({ path: OUT + '22-mobile-dashboard.png' });
await mp.goto(BASE + '/app/applications');
await mp.getByRole('tab', { name: 'Все' }).click();
await mp.locator('a[href^="/app/applications/"]').first().click();
await mp.waitForSelector('text=Что уже сделано');
await mp.screenshot({ path: OUT + '23-mobile-application.png', fullPage: true });
const overflow = await mp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
log('mobile horizontal overflow px:', overflow);

// тёмная тема
await page.evaluate(() => { localStorage.setItem('alfa-theme', 'dark'); });
await page.reload();
await page.waitForSelector('text=Что уже сделано');
await page.waitForTimeout(1500);
await page.screenshot({ path: OUT + '24-dark.png' });

// ---------- 8. Выход в одной вкладке — выход во всех вкладках этого пользователя
const t = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ru-RU' });
const enter = async (who) => { const p = await t.newPage(); watch(p, 'tabs'); await p.goto(`${BASE}/login?as=${who}`); await p.waitForURL(/\/app/); await p.waitForSelector('text=Лента для вас'); return p; };
const tabA = await enter('romashka@demo.ru'), tabB = await enter('romashka@demo.ru'), tabC = await enter('start@demo.ru');
await tabA.getByRole('button', { name: 'Меню пользователя' }).first().click();
await tabA.getByRole('menuitem', { name: /Выйти/ }).click();
await tabB.waitForURL(/\/login/, { timeout: 5000 });
await tabB.getByText('Вы вышли из кабинета в другой вкладке').waitFor();
await tabC.reload(); await tabC.waitForSelector('text=Лента для вас');
log('logout in all tabs of the same user; other user stays:', tabC.url().includes('/app'));
// публичная часть: «Наверх» и страница о персональных данных
const pub = await t.newPage(); watch(pub, 'public');
await pub.goto(BASE + '/'); await pub.mouse.wheel(0, 4000); await pub.waitForTimeout(500);
await pub.locator('button[aria-label="Наверх"]').click(); await pub.waitForFunction(() => scrollY === 0);
await pub.getByRole('link', { name: 'Обработка персональных данных' }).click();
await pub.getByRole('heading', { name: 'Обработка персональных данных', level: 1 }).waitFor();
log('scroll-to-top and /privacy ok');
// заголовок вкладки меняется при переходе со страницы персональных данных в кабинет
const tt = await t.newPage(); watch(tt, 'titles');
await tt.goto(BASE + '/login?as=coffee@demo.ru'); await tt.waitForURL(/\/app/); await tt.goto(BASE + '/privacy');
const privTitle = await tt.title();
await tt.getByRole('link', { name: /В кабинет/ }).click(); await tt.waitForURL(/\/app/); await tt.waitForTimeout(500);
if ((await tt.title()) === privTitle) throw new Error('title did not change after leaving /privacy');
log('titles:', privTitle, '→', await tt.title());
await t.close();

log('coffee feed top:', coffeeFeed.slice(0, 4));
log('factory feed top:', factoryFeed.slice(0, 4));
console.log('\nERRORS:', errors.length ? errors : 'none');
await browser.close();
