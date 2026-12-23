import {
  blank, validate, periodKey, periodBounds, monthShift, today, addDays, cents,
  totals, types, quickParse, goalBalance, debtBalance, transfer, fundingProjection,
} from './model.js';
import {sameState, mergeStates, pairDevice, fetchCloud, saveCloud, revokeDevice} from './sync.js';
import {mountDashboard} from './dashboard.bundle.js';

const STORE = 'moneycount-pocket-v1';
const DEVICE = 'moneycount-sync-device-v1';
const SYNC_BASE = 'moneycount-sync-base-v1';
const $ = selector => document.querySelector(selector);
const main = $('#main');
const modal = $('#modal');
const form = $('#editor');
const fields = $('#fields');
const error = $('#form-error');
const fileInput = $('#import-file');
const nf = new Intl.NumberFormat('ru-BY', {maximumFractionDigits: 2});
const df = new Intl.DateTimeFormat('ru', {day: 'numeric', month: 'short'});
const mf = new Intl.DateTimeFormat('ru', {month: 'long', year: 'numeric'});
const money = value => nf.format(value / 100);
const day = value => df.format(new Date(value + 'T12:00:00'));
const esc = value => String(value ?? '').replace(/[&<>"']/g, ch =>
  ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[ch]);
const uid = () => crypto.randomUUID();
const systemDate = () => periodKey(today());
let key = systemDate();
let state = blank();
let serialized = null;
let readError = '';
let toastTimer;
let search = '';
let filter = '';
let saveForm;
let offline = false;
let storageChanged = false;
let cloudToken = '';
let cloudBase = null;
let cloudConflict = null;
let cloudBusy = false;
let cloudTimer;
let cloudStatus = 'Устройство пока не подключено.';
const links = {
  overview: ['Обзор', 'home'], entries: ['Журнал', 'list'], plan: ['Бюджет', 'plan'],
  settings: ['Настройки', 'settings'],
};
const paths = {
  home: '<rect x="3" y="3" width="18" height="18" rx="5"/><path d="M8 16v-3m4 3V8m4 8v-5"/>',
  list: '<rect x="4" y="3" width="16" height="18" rx="3"/><path d="M8 8h8m-8 4h8m-8 4h5"/>',
  plan: '<path d="M3 9h18m-15 0V6a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v3"/><rect x="3" y="9" width="18" height="11" rx="3"/><path d="M9 14h6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  back: '<path d="m15 6-6 6 6 6"/>',
  in: '<path d="m8 9 4 4 4-4m-4-5v9M5 14v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4"/>',
  out: '<path d="m8 8 4-4 4 4m-4-4v10M5 14v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="m9 3-1 3-3 1-2 3 2 2-1 3 2 3 3-1 2 3 4-1 1-3 3-1 2-3-2-2 1-3-2-3-3 1-2-2Z"/>',
};
const icon = name => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${paths[name]}</svg>`;
const button = (action, label, kind = 'secondary', data = '') =>
  `<button type="button" class="${kind}" data-action="${action}"${data ? ` data-id="${esc(data)}"` : ''}>${label}</button>`;
const section = (title, content, action = '') =>
  `<section class="card"><div class="section-head"><h2>${title}</h2>${action}</div>${content}</section>`;
const empty = text => `<p class="empty">${text}</p>`;
const metric = (label, value) => `<div class="metric"><small>${label}</small><strong>${value}</strong></div>`;
const heading = (title, action = '') => `<div class="page-head"><h1>${title}</h1>${action}</div>`;
const route = () => Object.hasOwn(links, location.hash.slice(1)) ? location.hash.slice(1) : 'overview';
const categoryName = id => state.categories.find(category => category.id === id)?.name || 'Прочее';
const goalName = id => state.goals.find(goal => goal.id === id)?.name;
const planOf = (draft, month = key) => draft.plans[month] ??= {opening: null, limits: {}, due: {}};

function read() {
  try {
    const stored = localStorage.getItem(STORE);
    state = stored ? validate(JSON.parse(stored)) : blank();
    serialized = stored;
    readError = '';
  } catch {
    readError = 'Хранилище недоступно или запись повреждена. Попробуй открыть приложение снова. Можно выгрузить исходную запись из настроек.';
  }
}
function commit(update) {
  if (readError) throw new Error(readError);
  if (localStorage.getItem(STORE) !== serialized) {
    storageChanged = true;
    throw new Error('Записи изменились в другой вкладке. Закрой форму и попробуй снова.');
  }
  const next = structuredClone(state);
  update(next);
  validate(next);
  const snapshot = JSON.stringify(next);
  localStorage.setItem(STORE, snapshot);
  serialized = snapshot;
  state = next;
  if (cloudToken) {
    setCloudStatus('Изменения сохранены на устройстве. Синхронизирую…');
    scheduleCloud();
  }
}
function notify(message) {
  clearTimeout(toastTimer);
  const toast = $('#toast');
  toast.hidden = false;
  toast.textContent = message;
  toastTimer = setTimeout(() => { toast.hidden = true; }, 3200);
}
function period() {
  const [start, end] = periodBounds(key);
  const title = mf.format(new Date(start + 'T12:00:00')).replace(/^./u, ch => ch.toUpperCase());
  return `<div class="period">
    <button class="icon-button" data-action="previous" aria-label="Предыдущий период">${icon('back')}</button>
    <div class="period-label"><strong>${title}</strong><small>${day(start)} — ${day(end)}</small></div>
    ${key !== systemDate() ? button('current', 'Текущий', 'text-button') : ''}
    <button class="icon-button" data-action="next" aria-label="Следующий период">${icon('chevron')}</button>
  </div>`;
}
function entryTitle(entry) {
  return entry.note.trim() || (entry.type === 'expense' ? categoryName(entry.category) : types[entry.type]);
}
function entryRow(entry) {
  const detail = [day(entry.date), types[entry.type], entry.category && categoryName(entry.category),
    entry.goal && goalName(entry.goal)].filter(Boolean).join(' · ');
  const sign = entry.type === 'income' ? '+' : ['expense', 'goal_spend'].includes(entry.type) ? '−' : '';
  return `<button class="row row-button" data-action="edit-entry" data-id="${esc(entry.id)}">
    <span class="row-chip">${icon(entry.type === 'income' ? 'in' : 'out')}</span>
    <span class="row-main"><strong>${esc(entryTitle(entry))}</strong><small>${esc(detail)}</small></span>
    <span class="row-value">${sign}${money(entry.amount)} <small>BYN</small></span>
  </button>`;
}
const latest = entries => entries.slice().reverse().sort((a, b) => b.date.localeCompare(a.date));

function spendingData(entries) {
  const [start, end] = periodBounds(key);
  const last = key === systemDate() ? today() : end;
  const byDay = new Map();
  const categories = new Map();
  for (const entry of entries) {
    if (!['expense', 'goal_spend'].includes(entry.type)) continue;
    byDay.set(entry.date, (byDay.get(entry.date) || 0) + entry.amount);
    const id = entry.category || 'reserve';
    const item = categories.get(id) || {id, label: entry.category ? categoryName(id) : 'Из резерва', amount: 0};
    item.amount += entry.amount;
    categories.set(id, item);
  }
  return {
    days: Array.from({length: 7}, (_, i) => {
      const date = addDays(last, i - 6);
      return {id: date, label: day(date), short: date.slice(-2), amount: date < start ? 0 : byDay.get(date) || 0};
    }),
    categories: [...categories.values()].sort((a, b) => b.amount - a.amount),
  };
}
function envelope(line, allowPay = false) {
  const due = line.due && line.left > 0 ? (line.due < today() ? 'Просрочено с ' : 'До ') + day(line.due) : '';
  const limit = line.limit === null ? 'Лимит не задан' : `${money(line.fact)} из ${money(line.limit)} BYN`;
  return `<div class="row">
    <button class="row-main row-button" data-action="limit" data-id="${esc(line.id)}">
      <strong>${esc(line.name)}</strong><small>${limit}${due ? ' · ' + due : ''}</small>
      ${line.monthly != null ? `<small>Около ${money(line.monthly)} BYN в месяц</small>` : ''}
      ${line.note ? `<small>${esc(line.note)}</small>` : ''}
    </button>
    ${allowPay && line.left > 0 ? button('pay', 'Оплатить', 'text-button', line.id) :
      `<div class="row-value ${line.left < 0 ? 'danger' : ''}">${line.left === null ? '—' : money(line.left)}<small>${line.left === null ? '' : 'осталось'}</small></div>`}
  </div>${line.limit > 0 ? `<progress class="progress" aria-label="${esc(line.name)}" value="${Math.min(line.fact, line.limit)}" max="${line.limit}"></progress>` : ''}`;
}
function overview(view, forecast) {
  const upcoming = view.envelopes.filter(line => line.due && line.left > 0).sort((a, b) => a.due.localeCompare(b.due));
  const number = view.plan.opening === null ? '—' : `${money(view.free)} <span>BYN</span>`;
  const daily = view.dailyLeft !== null && view.days ? `${money(Math.floor(Math.max(view.dailyLeft, 0) / view.days))} BYN` : '—';
  const activeLimits = view.envelopes.filter(line => line.limit !== null);
  const cap = activeLimits.reduce((sum, line) => sum + line.limit, 0);
  const used = activeLimits.reduce((sum, line) => sum + line.fact, 0);
  const usd = (view.plan.cash || []).filter(item => item.currency === 'USD').reduce((sum, item) => sum + item.amount, 0);
  const journalLink = '<a class="text-button" href="#entries">Все операции</a>';
  return heading('Обзор') + period() + historical(view) + `<div class="dashboard-layout">
    <section class="card hero">
      <div class="hero-title">${key === systemDate() ? 'Доступно сейчас' : 'Остаток периода'}</div>
      <strong class="hero-amount">${number}</strong>
      ${usd ? `<span class="currency-pill">+ ${money(usd)} USD</span>` : ''}
      ${view.plan.opening === null ? button('opening', 'Указать остаток на начало', 'text-button') : ''}
      <div class="hero-meta">
        <div><small>Доходы</small><strong>+${money(view.income)} BYN</strong></div>
        <div><small>Расходы</small><strong>−${money(view.spent)} BYN</strong></div>
      </div>
      ${view.plan.cash?.length ? `<details class="wallet-details"><summary>Карта и наличные · ${day(view.plan.asOf || periodBounds(key)[0])}</summary>
        ${view.plan.cash.map(item => amountRow(item.name, item.amount, item.currency)).join('')}</details>` : ''}
    </section>
    <section class="card plan-summary">
      <div class="section-head"><h2>План на период</h2><a class="text-button" href="#plan">Открыть ${icon('chevron')}</a></div>
      <div class="metrics">${metric('В день', daily)}
        ${metric('Прогноз остатка', view.projected === null ? '—' : money(view.projected) + ' BYN')}</div>
      ${cap > 0 ? `<progress class="progress" value="${Math.min(used, cap)}" max="${cap}" aria-label="Использование лимитов"></progress>
        <small>По лимитам использовано ${money(used)} из ${money(cap)} BYN</small>` : empty('Лимиты можно задать в плане.')}
    </section>
    <div id="spending-chart"></div>
    ${forecast ? `<section class="card project-card">
      <div class="section-head"><h2>${esc(forecast.title)}</h2></div>
      <div id="forecast-chart"></div>
      <details class="disclosure"><summary>Сроки оформления и допущения</summary>
        <ol class="timeline">${forecast.milestones.map(step => `<li><strong>${esc(step.name)}</strong><small>${esc(step.note)}</small></li>`).join('')}</ol>
        <p class="caption muted">${esc(forecast.note)}</p>
      </details>
    </section>` : ''}
    <section class="card activity-card">
      <div class="section-head"><h2>Последние операции</h2>${journalLink}</div>
      ${latest(view.entries).slice(0, 3).map(entryRow).join('') || empty('За этот период операций пока нет.')}
      <details class="disclosure"><summary>Быстрая запись текстом</summary>
        <form id="quick" class="quick"><input name="quick" autocomplete="off" aria-label="Текст операции" placeholder="Кофе 7,50; бенз 60" required maxlength="1000"><button class="primary" type="submit">Разобрать</button></form>
        <p id="quick-error" class="error" role="alert" hidden></p>
      </details>
    </section>
    ${view.receipts.length || upcoming.length ? `<section class="card upcoming-card">
      <div class="section-head"><h2>Ожидаемые операции</h2></div>
      ${view.receipts.filter(item => item.left > 0).map(item => amountRow(item.name, item.left, 'BYN',
        item.note || (item.date ? day(item.date) : 'Срок уточняется'), button('receive', 'Получено', 'text-button', item.id))).join('')}
      ${upcoming.map(line => envelope(line, true)).join('') || (view.receipts.some(item => item.left > 0) ? '' : empty('Всё получено.'))}
    </section>` : ''}
  </div>`;
}

function projectOutlook() {
  const anchor = Object.keys(state.plans).sort().reverse().find(month => {
    const outlook = state.plans[month].outlook;
    return outlook && key >= month && key <= periodKey(outlook.checkpoints[1]);
  });
  if (!anchor) return null;
  const forecast = fundingProjection(state, anchor);
  return {...forecast, checkpoints: forecast.checkpoints.map(point => ({...point, label: day(point.date)}))};
}
function historical(view) {
  return view.plan.history ? '<p class="notice">Архивный период. Это данные переноса из прежней версии MoneyCount.</p>' : '';
}
function amountRow(name, amount, currency, detail = '', action = '') {
  return `<div class="row"><span class="row-main"><strong>${esc(name)}</strong>${detail ? `<small>${esc(detail)}</small>` : ''}</span>
    <span class="row-value">${money(amount)} <small>${currency}</small></span>${action}</div>`;
}
function journal(view) {
  return heading('Журнал') + period() + historical(view) + section('Операции', `
    <div class="filters">
      <label>Поиск<input type="search" id="search" placeholder="Описание или категория" value="${esc(search)}"></label>
      <label>Тип<select id="type-filter">${option('', 'Все операции', filter)}${Object.entries(types).map(([id, name]) => option(id, name, filter)).join('')}</select></label>
    </div>
    <div id="results">${results(view)}</div>`);
}
function results(view) {
  const query = search.trim().toLocaleLowerCase('ru');
  const entries = latest(view.entries).filter(entry => (!filter || entry.type === filter) &&
    [entryTitle(entry), entry.category && categoryName(entry.category), entry.goal && goalName(entry.goal)]
      .filter(Boolean).join(' ').toLocaleLowerCase('ru').includes(query));
  return entries.map(entryRow).join('') || empty('Здесь пока нет подходящих операций.');
}
function budget(view) {
  return heading('Бюджет') + period() + historical(view) + `<div class="grid"><div class="stack">
    ${section('Исходный остаток', empty(view.plan.opening === null ? 'Введи доступные деньги на начало периода, без средств, уже отложенных в цели.' :
      `${money(view.plan.opening)} BYN${view.plan.asOf ? ' на ' + day(view.plan.asOf) : ''} · сумма без резервов`), button('opening', 'Изменить', 'text-button'))}
    ${section('Категории', view.envelopes.filter(line => line.limit !== null || line.fact || line.note).map(line => envelope(line)).join('') +
      (view.envelopes.some(line => line.limit === null && !line.fact && !line.note) ? `<details class="disclosure">
        <summary>Остальные категории</summary>${view.envelopes.filter(line => line.limit === null && !line.fact && !line.note).map(line => envelope(line)).join('')}</details>` : '') +
      '<div class="actions">' + button('category', 'Категория') + button('transfer', 'Перенести лимит') +
      (Object.keys(view.plan.limits).length === 0 && state.plans[monthShift(key, -1)] &&
        Object.keys(state.plans[monthShift(key, -1)].limits).length ?
        button('copy-limits', 'Скопировать прошлые лимиты') : '') + '</div>')}
  </div><div class="stack">
    ${section('Накопления', state.goals.filter(goal => !goal.history || view.plan.history).map(goal => {
      const saved = goalBalance(state.entries, goal.id);
      return `<button class="row row-button" data-action="goal" data-id="${esc(goal.id)}"><span class="row-main"><strong>${esc(goal.name)}</strong><small>${goal.target ? 'Цель ' + money(goal.target) + ' BYN' : 'Без целевой суммы'}${goal.deadline ? ' · до ' + day(goal.deadline) : ''}</small></span>
        <span class="row-value">${money(saved)}<small>BYN</small></span></button>
        ${goal.target ? `<progress class="progress" aria-label="${esc(goal.name)}" value="${Math.min(saved, goal.target)}" max="${goal.target}"></progress>` : ''}`;
    }).join('') || empty('Создай цель, чтобы отдельно учитывать деньги, которые ты отложил.'), button('goal', 'Новая цель', 'text-button'))}
    ${section('Долги', state.debts.map(debt => `<button class="row row-button" data-action="debt" data-id="${esc(debt.id)}"><span class="row-main"><strong>${esc(debt.name)}</strong><small>${debt.history ? 'Архивный остаток · ' : debt.estimated ? 'Примерный остаток · ' : 'Основной долг · '}${day(debt.from)}</small>${debt.priority ? '<small>Высокий приоритет</small>' : ''}</span><span class="row-value">${money(debtBalance(state.entries, debt))}<small>BYN</small></span></button>`).join('') ||
      empty('Добавь основной долг. В платеже можно указать, сколько из суммы пошло на его погашение.'), button('debt', 'Новый долг', 'text-button'))}
  </div></div>`;
}
function settings() {
  const installed = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  return heading('Настройки') + `<div class="grid">
    ${section('Приватная синхронизация', `<p id="cloud-status" class="empty" role="status">${esc(cloudStatus)}</p>
      <div class="actions">${cloudToken ?
        button('cloud-sync', 'Синхронизировать', 'primary') + button('cloud-disconnect', 'Отключить') :
        button('cloud-connect', 'Подключить устройство', 'primary')}
        ${cloudConflict ? button('cloud-resolve', 'Разобрать конфликт') : ''}</div>`)}
    ${section('Резервная копия', `<p class="empty">Операции хранятся в этом экземпляре приложения. JSON-копию можно восстановить после переустановки или перенести на другой телефон.</p><div class="actions">${button('export', 'Сохранить копию', 'primary')}${button('import', 'Импорт из файла')}${readError ? button('raw', 'Выбрать исходную запись') : ''}</div>`)}
    ${section('Установка на iPhone', empty(installed ? 'Приложение открыто с экрана «Домой».' :
      'Открой страницу в Safari. В меню «Поделиться» выбери «На экран Домой», включи «Открывать как веб‑приложение» и нажми «Добавить».') +
      `<p class="caption muted">${offline ? 'Офлайн-режим готов.' : 'Офлайн-режим готовится при первом открытии по HTTPS.'}</p>`)}
  </div>`;
}
function render() {
  const page = route();
  const view = totals(state, key);
  $('#nav').innerHTML = ['overview', 'new', 'entries'].map(tab => tab === 'new'
    ? `<button type="button" data-action="new"><span class="nav-icon">${icon('plus')}</span>Добавить</button>`
    : `<a href="#${tab}"${page === tab ? ' aria-current="page"' : ''}><span class="nav-icon">${icon(links[tab][1])}</span>${links[tab][0]}</a>`).join('');
  const forecast = page === 'overview' ? projectOutlook() : null;
  const content = page === 'overview' ? overview(view, forecast) : {entries: journal, plan: budget, settings}[page](view);
  main.innerHTML = (readError ? `<p class="notice" role="alert">${esc(readError)}</p>` : '') + content;
  mountDashboard({period: key, forecast, spending: page === 'overview' ? spendingData(view.entries) : null});
  document.title = `${links[page][0]} · MoneyCount`;
}

const option = (value, text, selected) =>
  `<option value="${esc(value)}"${value === selected ? ' selected' : ''}>${esc(text)}</option>`;
const input = (name, text, value = '', attributes = '') =>
  `<label>${text}<input name="${name}" value="${esc(value)}" ${attributes}></label>`;
const select = (name, text, options) => `<label>${text}<select name="${name}">${options}</select></label>`;
const amountInput = (name, text, value, required = true) =>
  input(name, text, value == null ? '' : value / 100, `inputmode="decimal" maxlength="14" placeholder="0,00" ${required ? 'required' : ''}`);
const categoryOptions = selected => state.categories.map(item => option(item.id, item.name, selected)).join('');
const defaultDate = () => key === systemDate() ? today() : periodBounds(key)[0];
const noteField = (value, limit = 500) =>
  `<label>Описание<textarea name="note" maxlength="${limit}">${esc(value)}</textarea></label>`;

function dialog(title, body, save, label = 'Сохранить', extra = '') {
  if (readError) return notify(readError);
  $('#modal-title').textContent = title;
  fields.innerHTML = body;
  $('#form-actions').innerHTML = extra + `<button class="primary" type="submit">${label}</button>`;
  saveForm = save;
  error.hidden = true;
  if (!modal.open) modal.showModal();
}
function saveEntry(entry, original) {
  commit(draft => {
    if (original) {
      const index = draft.entries.findIndex(item => item.id === original.id);
      draft.entries[index] = entry;
    } else {
      draft.entries.push(entry);
    }
  });
  key = periodKey(entry.date);
}
function entryDialog(original, preset = {}) {
  const entry = {...{id: original?.id || uid(), type: 'expense', date: defaultDate(), note: ''}, ...original, ...preset};
  const debtOptions = option('', 'Без привязки', entry.debt || '') +
    state.debts.map(debt => option(debt.id, debt.name, entry.debt)).join('');
  const goalOptions = option('', 'Выбрать цель', entry.goal || '') +
    state.goals.filter(goal => !goal.history || goal.id === entry.goal || state.plans[key]?.history)
      .map(goal => option(goal.id, goal.name, entry.goal)).join('');
  dialog(original ? 'Правка операции' : 'Новая операция',
    select('type', 'Тип операции', Object.entries(types).map(([id, name]) => option(id, name, entry.type)).join('')) +
    amountInput('amount', 'Сумма, BYN', entry.amount) +
    input('date', 'Дата', entry.date, 'type="date" min="2000-01-01" max="9998-12-31" required') +
    `<div data-for="expense reserve">${select('category', 'Категория', categoryOptions(entry.category || 'other'))}</div>
     <div data-for="reserve goal_spend release">${select('goal', 'Цель', goalOptions)}${state.goals.length ? '' : empty('Создай цель в разделе «Бюджет».')}</div>
     <div data-for="expense">${select('debt', 'Платёж по долгу', debtOptions)}</div>
     <div id="principal">${amountInput('principal', 'Пошло в основной долг, BYN', entry.principal, false)}
       <p class="caption muted">Оставь поле пустым, если разбивка платежа неизвестна.</p></div>` + noteField(entry.note),
    data => {
      const type = data.get('type');
      const amount = cents(data.get('amount'));
      if (!amount) throw new Error('Сумма должна быть больше нуля.');
      const next = {id: entry.id, date: data.get('date'), type, amount, note: data.get('note').trim()};
      if (['expense', 'reserve'].includes(type)) next.category = data.get('category');
      if (['reserve', 'goal_spend', 'release'].includes(type)) {
        next.goal = data.get('goal');
        if (!next.goal) throw new Error('Выбери цель.');
      }
      if (type === 'expense' && data.get('debt')) {
        next.debt = data.get('debt');
        if (data.get('principal').trim()) {
          next.principal = cents(data.get('principal'));
          if (next.principal > amount) throw new Error('Основной долг не может превышать сумму платежа.');
          if (next.date < state.debts.find(debt => debt.id === next.debt).from) {
            throw new Error('Дата платежа раньше даты указанного остатка долга.');
          }
        }
      }
      if (type === 'income' && entry.source) next.source = entry.source;
      if (type === 'income' && entry.receipt) next.receipt = entry.receipt;
      saveEntry(next, original);
      notify('Операция сохранена');
    }, 'Сохранить', original ? button('delete', 'Удалить', 'text-button danger', entry.id) : '');
  form.onchange = updateEntryFields;
  updateEntryFields();
}
function updateEntryFields() {
  if (!form.elements.type) return;
  const type = form.elements.type.value;
  for (const group of fields.querySelectorAll('[data-for]')) group.hidden = !group.dataset.for.split(' ').includes(type);
  $('#principal').hidden = type !== 'expense' || !form.elements.debt.value;
}
function openingDialog() {
  const reference = state.plans[key]?.asOf;
  dialog('Деньги на этот период', amountInput('opening', reference ? 'Остаток на ' + day(reference) + ', BYN' : 'Доступно на 10-е число, BYN', state.plans[key]?.opening, false) +
    (state.plans[key]?.receipts?.length ? '' : amountInput('expected', 'План дохода на период, BYN', state.plans[key]?.expected, false)) +
    empty(state.plans[key]?.cash?.length ? 'Если изменить сумму в BYN, разбивка рублёвого остатка будет заменена общей суммой.' :
      'В начальный остаток не входят деньги, уже отложенные в резервы.'),
    data => commit(draft => {
      const value = data.get('opening').trim();
      const expected = data.get('expected')?.trim();
      const plan = planOf(draft);
      const opening = value ? cents(value, true) : null;
      if (plan.cash && plan.opening !== opening) {
        plan.cash = plan.cash.filter(item => item.currency !== 'BYN');
        if (opening > 0) plan.cash.push({id: uid(), name: 'BYN · общий остаток', amount: opening, currency: 'BYN'});
      }
      plan.opening = opening;
      if (expected !== undefined) plan.expected = expected ? cents(expected) : null;
    }));
}
function limitDialog(id) {
  const category = state.categories.find(item => item.id === id);
  const current = state.plans[key];
  dialog(category.name,
    input('name', 'Название категории', category.name, 'maxlength="100" required') +
    `<label class="check"><input type="checkbox" name="daily" ${category.daily ? 'checked' : ''}> Повседневная категория</label>` +
    amountInput('limit', 'Лимит на период, BYN', current?.limits[id], false) +
    input('due', 'Срок платежа', current?.due?.[id], 'type="date" min="2000-01-01" max="9998-12-31"') +
    empty('Пустое поле убирает лимит или срок.'),
    data => commit(draft => {
      const category = draft.categories.find(item => item.id === id);
      category.name = data.get('name').trim();
      category.daily = data.has('daily');
      const plan = planOf(draft);
      const limit = data.get('limit').trim();
      if (limit) plan.limits[id] = cents(limit); else delete plan.limits[id];
      const due = data.get('due');
      plan.due ??= {};
      if (due && !limit) throw new Error('Чтобы отслеживать срок, укажи сумму платежа в лимите.');
      if (due) plan.due[id] = due; else delete plan.due[id];
    }));
}
function categoryDialog() {
  dialog('Новая категория', input('name', 'Название', '', 'maxlength="100" required') +
    '<label class="check"><input type="checkbox" name="daily"> Повседневная категория</label>',
    data => commit(draft => draft.categories.push({id: uid(), name: data.get('name').trim(), daily: data.has('daily')})));
}
function transferDialog() {
  const sources = totals(state, key).envelopes.filter(item => item.left > 0);
  if (!sources.length) return notify('В категориях нет свободного лимита для переноса.');
  dialog('Перенести лимит',
    select('from', 'Из категории', sources.map(item => option(item.id, `${item.name} · доступно ${money(item.left)} BYN`)).join('')) +
    select('to', 'В категорию', option('', 'Выбрать категорию', '') + categoryOptions()) +
    amountInput('amount', 'Сумма, BYN') + empty('Перенос меняет план периода. Суммы расходов сохраняются.'),
    data => commit(draft => {
      const to = data.get('to');
      if (!to) throw new Error('Выбери категорию назначения.');
      const from = data.get('from');
      const amount = cents(data.get('amount'));
      if (amount > totals(draft, key).envelopes.find(item => item.id === from).left) {
        throw new Error('Сумма превышает свободный остаток лимита.');
      }
      transfer(planOf(draft), from, to, amount);
    }));
}
function copyLimits() {
  dialog('Скопировать лимиты?',
    empty('Возьмём суммы категорий из предыдущего периода. Начальный остаток, сроки платежей и операции нужно указать отдельно.'),
    () => commit(draft => {
      planOf(draft).limits = {...draft.plans[monthShift(key, -1)].limits};
    }), 'Скопировать');
}
function goalDialog(id) {
  const goal = state.goals.find(item => item.id === id);
  dialog(goal ? 'Правка цели' : 'Новая цель',
    input('name', 'Название', goal?.name, 'maxlength="100" required') +
    amountInput('target', 'Целевая сумма, BYN', goal?.target, false) +
    input('deadline', 'До даты', goal?.deadline, 'type="date" min="2000-01-01" max="9998-12-31"') + noteField(goal?.note, 2000),
    data => commit(draft => {
      const item = {id: goal?.id || uid(), name: data.get('name').trim(), target: cents(data.get('target') || '0'),
        deadline: data.get('deadline'), note: data.get('note').trim()};
      const index = draft.goals.findIndex(row => row.id === id);
      if (index < 0) draft.goals.push(item); else draft.goals[index] = {...draft.goals[index], ...item};
    }),
    'Сохранить', goal ? button('fund', 'Пополнить', 'secondary', goal.id) : '');
}
function debtDialog(id) {
  const debt = state.debts.find(item => item.id === id);
  dialog(debt ? 'Правка долга' : 'Новый долг',
    input('name', 'Название', debt?.name, 'maxlength="100" required') +
    amountInput('balance', 'Основной долг на указанную дату, BYN', debt?.balance) +
    input('from', 'Дата исходного остатка', debt?.from || today(), 'type="date" min="2000-01-01" max="9998-12-31" required') +
    `<label class="check"><input type="checkbox" name="estimated" ${debt?.estimated ? 'checked' : ''}> Остаток приблизительный</label>
    <label class="check"><input type="checkbox" name="priority" ${debt?.priority ? 'checked' : ''}> Высокий приоритет</label>` +
    empty('Платежи с этой даты уменьшают остаток на указанную часть основного долга.') + noteField(debt?.note, 2000),
    data => commit(draft => {
      const from = data.get('from');
      const item = {id: debt?.id || uid(), name: data.get('name').trim(), balance: cents(data.get('balance')),
        from, note: data.get('note').trim(), estimated: data.has('estimated'), priority: data.has('priority'),
        history: Boolean(debt?.history && from === debt.from)};
      const index = draft.debts.findIndex(row => row.id === id);
      if (index < 0) draft.debts.push(item); else draft.debts[index] = item;
    }),
    'Сохранить', debt ? button('debt-payment', 'Записать платёж', 'secondary', debt.id) : '');
}
function quick(text) {
  const entries = quickParse(text, state.categories, defaultDate());
  if (entries.length === 1) return entryDialog(null, entries[0]);
  dialog('Проверка операций', entries.map((entry, i) => `<div class="row"><div class="row-main"><strong>${esc(entryTitle(entry))}</strong>
    <small>${day(entry.date)} · ${money(entry.amount)} BYN</small>${entry.type === 'expense'
      ? select('cat-' + i, 'Категория', categoryOptions(entry.category)) : '<small>Доход</small>'}</div></div>`).join(''),
  data => {
    commit(draft => draft.entries.push(...entries.map((entry, i) => ({...entry, id: uid(),
      ...(entry.type === 'expense' ? {category: data.get('cat-' + i)} : {})}))));
    key = periodKey(entries[0].date);
    notify('Операции сохранены');
  }, 'Сохранить всё');
}

function download(content, filename) {
  const url = URL.createObjectURL(new Blob([content], {type: 'application/json'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function exportData() {
  if (readError) return notify(readError);
  download(JSON.stringify(state, null, 2), `MoneyCount-${today()}.json`);
}
fileInput.addEventListener('change', async () => {
  const file = fileInput.files[0];
  fileInput.value = '';
  if (!file) return;
  try {
    if (file.size > 8 * 1024 * 1024) throw new Error('Этот файл больше 8 МБ. Выбери JSON-копию MoneyCount меньшего размера.');
    let restored;
    try { restored = JSON.parse((await file.text()).replace(/^\uFEFF/, '')); }
    catch { throw new Error('Не удалось прочитать JSON-файл.'); }
    validate(restored);
    const history = Object.keys(restored.plans).filter(month => restored.plans[month].history).sort();
    dialog('Восстановить копию?',
      empty(`В файле ${restored.entries.length} операций, ${restored.goals.length} целей и ${restored.debts.length} долгов. Импорт заменит текущие записи и настройки бюджета.`),
      () => {
        commit(draft => {
          for (const field of ['categories', 'plans', 'entries', 'goals', 'debts']) draft[field] = restored[field];
        });
        key = Object.hasOwn(restored.plans, systemDate()) ? systemDate() : history.at(-1) || systemDate();
        location.hash = 'overview';
        notify('Копия восстановлена');
      }, 'Восстановить', button('export', 'Сохранить текущую копию'));
  } catch (problem) {
    notify(problem.message);
  }
});

form.addEventListener('submit', async event => {
  event.preventDefault();
  const submit = form.querySelector('[type="submit"]');
  if (!submit || submit.disabled) return;
  submit.disabled = true;
  try {
    await saveForm(new FormData(form));
    modal.close();
    render();
  } catch (problem) {
    error.textContent = problem.message;
    error.hidden = false;
  } finally {
    submit.disabled = false;
  }
});
modal.addEventListener('close', () => {
  form.onchange = null;
  if (storageChanged) {
    storageChanged = false;
    read();
    render();
  }
});
main.addEventListener('submit', event => {
  if (event.target.id !== 'quick') return;
  event.preventDefault();
  const warning = $('#quick-error');
  warning.hidden = true;
  try { quick(new FormData(event.target).get('quick')); }
  catch (problem) { warning.textContent = problem.message; warning.hidden = false; }
});
main.addEventListener('input', event => {
  if (event.target.id === 'search') search = event.target.value;
  else if (event.target.id === 'type-filter') filter = event.target.value;
  else return;
  $('#results').innerHTML = results(totals(state, key));
});
document.addEventListener('click', event => {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  const {action, id} = button.dataset;
  const actions = {
    settings: () => { location.hash = 'settings'; },
    previous: () => { key = monthShift(key, -1); render(); },
    next: () => { key = monthShift(key, 1); render(); },
    current: () => { key = systemDate(); render(); },
    new: () => entryDialog(),
    'edit-entry': () => entryDialog(state.entries.find(entry => entry.id === id)),
    close: () => modal.close(),
    delete: () => {
      if (!confirm('Удалить эту операцию?')) return;
      commit(draft => { draft.entries = draft.entries.filter(entry => entry.id !== id); });
      modal.close();
      render();
      notify('Операция удалена');
    },
    opening: openingDialog,
    limit: () => limitDialog(id),
    category: categoryDialog,
    transfer: transferDialog,
    'copy-limits': copyLimits,
    receive: () => {
      const receipt = totals(state, key).receipts.find(item => item.id === id);
      entryDialog(null, {type: 'income', date: today(), amount: receipt.left, note: receipt.name, receipt: id});
    },
    pay: () => {
      const line = totals(state, key).envelopes.find(item => item.id === id);
      entryDialog(null, {type: line.goal ? 'reserve' : 'expense', category: id,
        date: key === systemDate() ? today() : defaultDate(),
        amount: line.left, note: line.name, goal: line.goal, debt: line.debt});
    },
    goal: () => goalDialog(id),
    fund: () => entryDialog(null, {type: 'reserve', goal: id}),
    debt: () => debtDialog(id),
    'debt-payment': () => entryDialog(null, {debt: id}),
    export: exportData,
    raw: () => {
      const raw = localStorage.getItem(STORE);
      if (raw) download(raw, 'MoneyCount-recovery.json');
    },
    import: () => { if (!readError) fileInput.click(); },
    'cloud-connect': cloudConnect,
    'cloud-sync': () => { void syncNow(); },
    'cloud-disconnect': cloudDisconnect,
    'cloud-resolve': cloudResolve,
    'cloud-keep': () => { void keepLocal(); },
  };
  try { actions[action]?.(); }
  catch (problem) { notify(problem.message); }
});
window.addEventListener('hashchange', () => {
  render();
  window.scrollTo(0, 0);
});
window.addEventListener('storage', event => {
  if (event.key === DEVICE || event.key === SYNC_BASE) {
    readCloud();
    if (route() === 'settings' && !modal.open) render();
    return;
  }
  if (event.key !== STORE && event.key !== null) return;
  if (!modal.open) { read(); render(); }
  scheduleCloud();
});
let lastDate = today();
function refreshDate() {
  const date = today();
  if (date === lastDate || modal.open) return;
  if (key === periodKey(lastDate)) key = periodKey(date);
  lastDate = date;
  render();
}
document.addEventListener('visibilitychange', refreshDate);
setInterval(refreshDate, 60000);
$('#settings').innerHTML = icon('settings');
read();
readCloud();
render();
scheduleCloud(0);
window.addEventListener('online', () => scheduleCloud(0));
window.addEventListener('pageshow', () => scheduleCloud(0));
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) scheduleCloud(0);
});
setInterval(() => { if (!document.hidden) void syncNow(); }, 45000);
if ('serviceWorker' in navigator && isSecureContext) {
  navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).then(() => {
    offline = true;
    if (route() === 'settings') render();
  }).catch(() => {});
}

function readCloud() {
  try {
    const token = localStorage.getItem(DEVICE);
    cloudToken = /^[a-f0-9]{64}$/.test(token || '') ? token : '';
    cloudBase = cloudToken ? JSON.parse(localStorage.getItem(SYNC_BASE) || 'null') : null;
    if (cloudBase?.state) validate(cloudBase.state);
    cloudStatus = cloudToken ? 'Ожидаю синхронизацию…' : 'Устройство пока не подключено.';
  } catch {
    cloudBase = null;
    cloudStatus = 'Не удалось прочитать настройки синхронизации.';
  }
}

function setCloudStatus(message) {
  cloudStatus = message;
  const line = $('#cloud-status');
  if (line) line.textContent = message;
}
function scheduleCloud(delay = 850) {
  if (!cloudToken || cloudConflict) return;
  clearTimeout(cloudTimer);
  cloudTimer = setTimeout(() => { void syncNow(); }, delay);
}
function cloudConnectionExists(token) {
  return token === cloudToken && localStorage.getItem(DEVICE) === token;
}
function canApplyCloud(token) {
  return cloudConnectionExists(token) && !modal.open && !readError &&
    localStorage.getItem(STORE) === serialized;
}
function storeSynced(snapshot, localMayHaveChanged = false) {
  if (!localMayHaveChanged && !sameState(state, snapshot.state)) {
    const next = JSON.stringify(snapshot.state);
    localStorage.setItem(STORE, next);
    serialized = next;
    state = snapshot.state;
    render();
  }
  localStorage.setItem(SYNC_BASE, JSON.stringify(snapshot));
  cloudBase = snapshot;
  setCloudStatus('Синхронизировано в ' + new Date().toLocaleTimeString('ru', {hour: '2-digit', minute: '2-digit'}));
}
async function syncNow() {
  if (!cloudToken || cloudConflict || cloudBusy || modal.open || readError || document.hidden) return;
  if (!navigator.onLine) {
    setCloudStatus('Нет сети. Изменения сохранены на устройстве.');
    return;
  }
  const token = cloudToken;
  cloudBusy = true;
  let retry = false;
  try {
    const remote = await fetchCloud(token);
    if (!canApplyCloud(token)) return;
    const start = serialized;
    const localAtStart = state;
    const {state: merged, conflicts} = mergeStates(cloudBase?.state, localAtStart, remote.state);
    if (conflicts.length) {
      cloudConflict = {...remote, start};
      setCloudStatus('В облаке и на телефоне есть разные правки. Выбери, какую копию оставить.');
      if (route() === 'settings') render();
      else notify('Для синхронизации выбери копию в настройках.');
      return;
    }
    if (sameState(merged, remote.state)) {
      storeSynced(remote);
      return;
    }
    const saved = await saveCloud(token, remote.revision, merged);
    if (!cloudConnectionExists(token)) return;
    const stillCurrent = start === serialized && canApplyCloud(token);
    if (stillCurrent || sameState(localAtStart, merged)) {
      storeSynced({revision: saved.revision, state: merged}, !stillCurrent);
    }
    retry = !stillCurrent;
  } catch (problem) {
    retry = problem.status === 409;
    setCloudStatus(problem.status === 401 ? problem.message :
      'Синхронизация пока недоступна. Изменения сохранены на устройстве.');
  } finally {
    cloudBusy = false;
    if (retry) scheduleCloud(1200);
  }
}

function cloudConnect() {
  dialog('Подключить устройство',
    input('code', 'Одноразовый код', '', 'required maxlength="36" autocapitalize="off" autocomplete="off" spellcheck="false"') +
    empty('После подключения MoneyCount загружает правки при открытии и синхронизирует операции, когда есть интернет.'),
    async data => {
      form.elements.code.disabled = true;
      let token;
      try { token = await pairDevice(data.get('code')); }
      finally { form.elements.code.disabled = false; }
      localStorage.removeItem(SYNC_BASE);
      localStorage.setItem(DEVICE, token);
      cloudToken = token;
      cloudBase = null;
      cloudConflict = null;
      setCloudStatus('Подключено. Загружаю копию…');
      scheduleCloud(400);
    }, 'Подключить');
}
function cloudDisconnect() {
  dialog('Отключить синхронизацию?',
    empty('Ключ этого устройства будет отозван. Его локальный журнал останется доступен.'),
    async () => {
      try { await revokeDevice(cloudToken); } catch (problem) {
        if (problem.status !== 401) throw new Error('Подключись к интернету, чтобы отозвать ключ устройства.');
      }
      localStorage.removeItem(DEVICE);
      localStorage.removeItem(SYNC_BASE);
      cloudToken = '';
      cloudBase = null;
      cloudConflict = null;
      setCloudStatus('Устройство отключено.');
    }, 'Отключить');
}
function cloudResolve() {
  dialog('Выбери версию бюджета',
    empty('Правки пересекаются. Перед выбором можно сохранить локальную копию в JSON.'),
    () => {
      const snapshot = cloudConflict;
      if (snapshot.start !== serialized || localStorage.getItem(STORE) !== serialized) {
        cloudConflict = null;
        scheduleCloud();
        throw new Error('Локальная копия изменилась. Закрой окно и повтори синхронизацию.');
      }
      cloudConflict = null;
      storeSynced(snapshot);
    }, 'Загрузить облачную', button('export', 'Сохранить локальную копию') + button('cloud-keep', 'Оставить локальную'));
}
async function keepLocal() {
  const snapshot = cloudConflict;
  if (!snapshot || cloudBusy) return;
  if (snapshot.start !== serialized || localStorage.getItem(STORE) !== serialized) {
    cloudConflict = null;
    modal.close();
    scheduleCloud();
    notify('Локальная копия изменилась. Сверяю версии заново.');
    return;
  }
  cloudBusy = true;
  const token = cloudToken;
  const current = structuredClone(state);
  const start = serialized;
  try {
    const saved = await saveCloud(token, snapshot.revision, current);
    if (!cloudConnectionExists(token)) return;
    cloudConflict = null;
    storeSynced({revision: saved.revision, state: current}, true);
    modal.close();
    render();
    if (start !== serialized) scheduleCloud();
  } catch (problem) {
    if (problem.status === 409) {
      modal.close();
      cloudConflict = null;
      scheduleCloud();
    }
    notify(problem.message || 'Синхронизация временно недоступна.');
  } finally { cloudBusy = false; }
}
