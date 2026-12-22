export const categories = [
  {id: 'groceries', name: 'Продукты', daily: true, aliases: ['еда', 'магазин']},
  {id: 'transport', name: 'Транспорт', daily: true, aliases: ['бенз', 'бензин', 'метро', 'такси']},
  {id: 'cafe', name: 'Кафе', daily: true, aliases: ['кофе', 'обед']},
  {id: 'home', name: 'Дом', daily: false, aliases: ['квартира', 'жкх']},
  {id: 'health', name: 'Здоровье', daily: false, aliases: ['аптека']},
  {id: 'other', name: 'Прочее', daily: true, aliases: []},
];
export const types = {
  expense: 'Расход', income: 'Доход', reserve: 'В резерв',
  goal_spend: 'Трата из резерва', release: 'Из резерва',
};
export const blank = () => ({
  version: 1, categories: structuredClone(categories), plans: {}, entries: [], goals: [], debts: []
});
export const iso = date => [
  String(date.getFullYear()).padStart(4, '0'),
  String(date.getMonth() + 1).padStart(2, '0'),
  String(date.getDate()).padStart(2, '0'),
].join('-');
const dateAt = date => new Date(date + 'T12:00:00');
export function addDays(day, count) {
  const date = dateAt(day);
  date.setDate(date.getDate() + count);
  return iso(date);
}
export function monthShift(key, count) {
  const date = dateAt(key + '-10');
  date.setMonth(date.getMonth() + count);
  return iso(date).slice(0, 7);
}
export const periodKey = date => date.slice(8) < '10'
  ? monthShift(date.slice(0, 7), -1) : date.slice(0, 7);
export const periodBounds = key => [key + '-10', monthShift(key, 1) + '-09'];
export const today = () => iso(new Date());
const cashEffect = entry => {
  if (['income', 'release'].includes(entry.type)) return entry.amount;
  if (['expense', 'reserve'].includes(entry.type)) return -entry.amount;
  return 0;
};

export function cents(text, signed = false) {
  const value = String(text).trim().replace(',', '.');
  const match = value.match(/^(-?)(\d{1,9})(?:\.(\d{1,2}))?$/);
  if (!match || (match[1] && !signed)) throw new Error('Укажи сумму цифрами, до двух знаков после запятой.');
  const result = Number(match[2]) * 100 + Number((match[3] || '').padEnd(2, '0'));
  return match[1] ? -result : result;
}

const words = value => value.trim().toLocaleLowerCase('ru').replace(/ё/g, 'е');
const incomeWords = /^(зарплата|зп|аванс|доход|пришло)(?:\s|$)/u;
export function quickParse(input, sourceCategories, date) {
  const parts = input.trim().split(/\s*[;\n]\s*|,(?!\d)\s*/).filter(Boolean);
  if (!parts.length) throw new Error('Напиши операцию, например «кофе 7,50».');
  const aliases = sourceCategories.flatMap(category =>
    [category.name, ...(category.aliases || [])].map(alias => [words(alias), category.id])
  ).sort((a, b) => b[0].length - a[0].length);
  return parts.map(part => {
    const match = part.match(/^(.*?\s)?(\d{1,9}(?:[.,]\d{1,2})?)(?:\s+(.+))?$/u);
    if (!match || /[$€]/u.test(part)) throw new Error('Формат записи: «кофе 7,50». Для нескольких записей используй точку с запятой.');
    const description = [match[1], match[3]].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
    if (/\d/u.test(description)) throw new Error('В каждой записи должна быть одна сумма. Для нескольких записей используй точку с запятой.');
    const amount = cents(match[2]);
    if (!amount) throw new Error('Сумма должна быть больше нуля.');
    const normal = words(description);
    const previous = /(?:^|\s)(позавчера|вчера)(?:\s|$)/u.exec(normal);
    const label = normal.replace(/(?:^|\s)(позавчера|вчера)(?=\s|$)/u, ' ').trim();
    const category = aliases.find(([alias]) => label === alias || label.startsWith(alias + ' ') || label.endsWith(' ' + alias));
    const income = incomeWords.test(label);
    return {
      date: previous ? addDays(date, previous[1] === 'позавчера' ? -2 : -1) : date,
      type: income ? 'income' : 'expense', amount, note: description,
      ...(income ? {} : {category: category?.[1] || 'other'}),
    };
  });
}

const sum = (items, value) => items.reduce((total, item) => total + value(item), 0);
export function totals(state, key) {
  const plan = state.plans[key] || {opening: null, limits: {}, due: {}};
  const entries = state.entries.filter(entry => periodKey(entry.date) === key);
  const income = sum(entries.filter(entry => entry.type === 'income'), entry => entry.amount);
  const spent = sum(entries.filter(entry => ['expense', 'goal_spend'].includes(entry.type)), entry => entry.amount);
  const reserved = sum(entries, entry => entry.type === 'reserve' ? entry.amount :
    ['goal_spend', 'release'].includes(entry.type) ? -entry.amount : 0);
  const used = new Map();
  for (const entry of entries) {
    if (entry.type === 'expense' || entry.type === 'reserve') {
      used.set(entry.category, (used.get(entry.category) || 0) + entry.amount);
    }
  }
  const envelopes = state.categories.map(category => {
    const limit = plan.limits[category.id] ?? null;
    const fact = used.get(category.id) || 0;
    return { ...category, limit, fact, left: limit === null ? null : limit - fact,
      due: plan.due?.[category.id], note: plan.notes?.[category.id] };
  });
  const daily = envelopes.filter(line => line.daily && line.limit !== null);
  const remainingDays = Math.round((dateAt(periodBounds(key)[1]) - dateAt(today())) / 86400000) + 1;
  const sinceOpening = plan.asOf ? entries.filter(entry => entry.date >= plan.asOf) : entries;
  const free = (plan.opening ?? 0) + sum(sinceOpening, cashEffect);
  const receipts = (plan.receipts || []).map(receipt => ({
    ...receipt,
    left: Math.max(0, receipt.amount - sum(state.entries.filter(entry => entry.receipt === receipt.id),
      entry => entry.amount)),
  }));
  const confirmed = sum(receipts.filter(item => item.confirmed), item => item.left);
  const unsettled = sum(receipts.filter(item => !item.confirmed), item => item.left);
  const expected = plan.receipts?.length ? confirmed : Math.max(0, (plan.expected ?? 0) - income);
  const projected = plan.opening === null || plan.expected == null && !plan.receipts?.length ? null :
    free + expected -
    sum(envelopes.filter(line => line.left > 0), line => line.left);
  return {
    plan, entries, income, spent, reserved, envelopes, free, projected, receipts, confirmed, unsettled,
    dailyLeft: daily.length ? sum(daily, line => line.left) : null,
    days: key === periodKey(today()) ? remainingDays : null,
  };
}

export function goalBalance(entries, goal) {
  return sum(entries.filter(entry => entry.goal === goal), entry => entry.type === 'reserve'
    ? entry.amount : ['goal_spend', 'release'].includes(entry.type) ? -entry.amount : 0);
}
export const debtBalance = (entries, debt) =>
  debt.balance - sum(entries.filter(entry => entry.debt === debt.id && entry.date >= debt.from),
    entry => entry.principal || 0);

export function fundingProjection(state, anchor) {
  const setup = state.plans[anchor]?.outlook;
  if (!setup) return null;
  const debt = state.debts.find(item => item.id === setup.debt);
  const goal = state.goals.find(item => item.id === setup.goal);
  const checkpoints = setup.checkpoints.map(date => {
    const settled = state.entries.filter(entry => entry.date <= date);
    const endKey = periodKey(date);
    let forecast = 0;
    let optional = 0;
    for (let key = anchor; key <= endKey; key = monthShift(key, 1)) {
      const plan = state.plans[key];
      if (!plan) continue;
      if (plan.opening != null) { forecast = plan.opening; optional = 0; }
      const since = plan.asOf || periodBounds(key)[0];
      const entries = settled.filter(entry => periodKey(entry.date) === key);
      forecast += sum(entries.filter(entry => entry.date >= since), cashEffect);
      const remaining = totals({...state, entries: settled}, key);
      for (const receipt of remaining.receipts.filter(item => (item.date || periodBounds(key)[1]) <= date)) {
        if (receipt.confirmed) forecast += receipt.left;
        else optional += receipt.left;
      }
      forecast -= sum(remaining.envelopes, line => Math.max(line.left || 0, 0));
    }
    const held = goalBalance(settled, goal.id);
    const full = debtBalance(settled, debt);
    const alreadyPaid = Math.max(0, debt.balance - full);
    const minimum = Math.max(0, Math.min(full, setup.minimum - alreadyPaid));
    return {date, optional, held, scenarios: [minimum, full].map(payment => {
      const available = forecast + held - payment;
      return {payment, available, difference: available - goal.target};
    })};
  });
  return {...setup, target: goal.target, checkpoints};
}

const id = value => typeof value === 'string' && /^[\w-]{1,100}$/.test(value) &&
  !['__proto__', 'constructor', 'prototype'].includes(value);
const label = (value, limit = 500) => typeof value === 'string' && value.trim().length > 0 && value.length <= limit;
const amount = value => Number.isSafeInteger(value) && value >= 0 && value <= 99999999999;
const date = value => typeof value === 'string' && /^[2-9]\d{3}-\d\d-\d\d$/.test(value) && iso(dateAt(value)) === value;
const month = value => /^\d{4}-(0[1-9]|1[0-2])$/.test(value) && date(value + '-10');
const record = value => value && typeof value === 'object' && !Array.isArray(value);
const unique = list => Array.isArray(list) && list.every(item => record(item) && id(item.id)) &&
  new Set(list.map(item => item.id)).size === list.length;

export function validate(state) {
  const require = (ok, message) => { if (!ok) throw new Error(message); };
  require(record(state) && state.version === 1, 'Файл не похож на копию MoneyCount.');
  require(unique(state.categories) && state.categories.every(category =>
    label(category.name, 100) && typeof category.daily === 'boolean' &&
    (!category.aliases || Array.isArray(category.aliases) && category.aliases.every(alias => label(alias, 100))) &&
    (!category.goal || id(category.goal)) && (!category.debt || id(category.debt)) &&
    (category.monthly == null || amount(category.monthly))),
  'В копии есть некорректные категории.');
  const categoryIds = new Set(state.categories.map(category => category.id));
  require(categoryIds.has('other'), 'В копии отсутствует категория «Прочее».');
  require(unique(state.goals) && state.goals.every(goal =>
    label(goal.name, 100) && amount(goal.target) && (!goal.deadline || date(goal.deadline)) &&
    (goal.note === undefined || typeof goal.note === 'string' && goal.note.length <= 2000)), 'Проверь цели в копии.');
  require(unique(state.debts) && state.debts.every(debt =>
    label(debt.name, 100) && amount(debt.balance) && date(debt.from) &&
    (debt.estimated === undefined || typeof debt.estimated === 'boolean') &&
    (debt.note === undefined || typeof debt.note === 'string' && debt.note.length <= 2000)), 'Проверь долги в копии.');
  const goalIds = new Set(state.goals.map(goal => goal.id));
  const debtIds = new Set(state.debts.map(debt => debt.id));
  require(state.categories.every(category => (!category.goal || goalIds.has(category.goal)) &&
    (!category.debt || debtIds.has(category.debt))), 'В категории есть ссылка на отсутствующую цель или долг.');
  require(record(state.plans) && Object.entries(state.plans).every(([key, plan]) =>
    month(key) && record(plan) && (plan.opening === null || amount(Math.abs(plan.opening)) && typeof plan.opening === 'number') &&
    (plan.expected == null || amount(plan.expected)) &&
    (plan.asOf == null || date(plan.asOf) && periodKey(plan.asOf) === key) &&
    (plan.cash == null || unique(plan.cash) && plan.cash.every(item =>
      label(item.name, 100) && amount(item.amount) && ['BYN', 'USD'].includes(item.currency)) &&
      (!plan.cash.some(item => item.currency === 'BYN') ||
        sum(plan.cash.filter(item => item.currency === 'BYN'), item => item.amount) === plan.opening)) &&
    (plan.receipts == null || unique(plan.receipts) && plan.receipts.every(item =>
      label(item.name, 100) && amount(item.amount) && item.amount > 0 && typeof item.confirmed === 'boolean' &&
      (item.note === undefined || label(item.note, 200)) &&
      (!item.date || date(item.date) && periodKey(item.date) === key))) &&
    (plan.notes == null || record(plan.notes) && Object.entries(plan.notes).every(([category, note]) =>
      categoryIds.has(category) && label(note))) &&
    (plan.outlook == null || record(plan.outlook) && goalIds.has(plan.outlook.goal) &&
      debtIds.has(plan.outlook.debt) && label(plan.outlook.title, 100) &&
      amount(plan.outlook.minimum) && label(plan.outlook.note, 1600) &&
      Array.isArray(plan.outlook.checkpoints) && plan.outlook.checkpoints.length === 2 &&
      plan.outlook.checkpoints.every(day => date(day) && day >= key + '-10' && day <= monthShift(key, 6) + '-09') &&
      plan.outlook.checkpoints[0] < plan.outlook.checkpoints[1] &&
      Array.isArray(plan.outlook.milestones) && plan.outlook.milestones.every(item =>
        record(item) && label(item.name, 100) && label(item.note, 350))) &&
    record(plan.limits) && Object.entries(plan.limits).every(([category, value]) => categoryIds.has(category) && amount(value)) &&
    (plan.due === undefined || record(plan.due) && Object.entries(plan.due).every(([category, value]) => categoryIds.has(category) && date(value))) &&
    (plan.history === undefined || typeof plan.history === 'boolean')), 'Проверь суммы или даты в плане.');
  const plannedReceipts = Object.values(state.plans).flatMap(plan => plan.receipts || []);
  require(unique(plannedReceipts), 'У планируемых поступлений должны быть разные идентификаторы.');
  const receiptIds = new Set(plannedReceipts.map(receipt => receipt.id));
  require(unique(state.entries) && state.entries.every(entry =>
    date(entry.date) && Object.hasOwn(types, entry.type) && amount(entry.amount) && entry.amount > 0 &&
    typeof entry.note === 'string' && entry.note.length <= 500 &&
    (!['expense', 'reserve'].includes(entry.type) || categoryIds.has(entry.category)) &&
    (!['reserve', 'goal_spend', 'release'].includes(entry.type) || goalIds.has(entry.goal)) &&
    (!entry.receipt || entry.type === 'income' && receiptIds.has(entry.receipt)) &&
    (!entry.debt || entry.type === 'expense' && debtIds.has(entry.debt) &&
      (entry.principal === undefined || amount(entry.principal) && entry.principal <= entry.amount))),
  'Проверь операции в копии.');
  const byDate = state.entries.slice().sort((a, b) => a.date.localeCompare(b.date) ||
    Number(b.type === 'reserve') - Number(a.type === 'reserve'));
  const held = new Map();
  for (const entry of byDate) {
    if (!['reserve', 'goal_spend', 'release'].includes(entry.type)) continue;
    const balance = (held.get(entry.goal) || 0) + (entry.type === 'reserve' ? entry.amount : -entry.amount);
    require(balance >= 0, 'На дату операции в резерве недостаточно денег.');
    held.set(entry.goal, balance);
  }
  require(state.debts.every(debt => debtBalance(state.entries, debt) >= 0), 'Погашение превышает остаток основного долга.');
  return state;
}

export function transfer(plan, from, to, value) {
  if (from === to || value <= 0 || (plan.limits[from] || 0) < value) {
    throw new Error('Укажи разные категории и сумму в пределах лимита источника.');
  }
  plan.limits[from] -= value;
  plan.limits[to] = (plan.limits[to] || 0) + value;
}
