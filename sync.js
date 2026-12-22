import {blank, validate} from './model.js';

const URL = 'https://moneycount-sync.vasakrasava13.workers.dev';
const asRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const canonical = value => {
  if (Array.isArray(value)) return value.map(canonical);
  if (!asRecord(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
};
export const sameState = (a, b) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));

function mergeRecord(base, local, remote, path, conflicts) {
  const keys = new Set([...Object.keys(remote), ...Object.keys(local)]);
  return Object.fromEntries([...keys].flatMap(key => {
    const merged = mergeValue(base?.[key], local[key], remote[key], [...path, key], conflicts);
    return merged === undefined ? [] : [[key, merged]];
  }));
}

const identified = items => Array.isArray(items) && items.every(item =>
  asRecord(item) && typeof item.id === 'string' && item.id !== '');
const byId = items => Object.fromEntries((items || []).map(item => [item.id, item]));

function mergeValue(base, local, remote, path, conflicts) {
  if (sameState(local, remote) || sameState(remote, base)) return local;
  if (sameState(local, base)) return remote;
  if (asRecord(local) && asRecord(remote) && (base === undefined || asRecord(base))) {
    return mergeRecord(base, local, remote, path, conflicts);
  }
  if (identified(local) && identified(remote) && (base === undefined || identified(base))) {
    return Object.values(mergeRecord(byId(base), byId(local), byId(remote), path, conflicts));
  }
  conflicts.add(path.length > 1 ? path.slice(0, 2).join('.') : path[0]);
  return local;
}

export function mergeStates(base, local, remote) {
  if (!remote) return {state: local, conflicts: []};
  if (!base && sameState(local, blank())) return {state: remote, conflicts: []};
  const conflicts = new Set();
  const state = mergeRecord(base || blank(), local, remote, [], conflicts);
  if (!conflicts.size) {
    try { validate(state); }
    catch { conflicts.add('Связанные записи'); }
  }
  return {state, conflicts: [...conflicts]};
}

export class SyncError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function request(path, {method = 'GET', token, body} = {}) {
  const headers = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  if (body) headers['Content-Type'] = 'application/json';
  const result = await fetch(URL + path, {
    method, headers, ...(body ? {body: JSON.stringify(body)} : {}),
    cache: 'no-store', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(12000),
  });
  if (!result.ok) {
    const messages = {
      400: 'Хранилище не приняло копию данных.',
      401: path === '/pair' ? 'Код не найден, уже использован или просрочен.' : 'Нужно заново подключить устройство.',
      409: 'Облачная копия изменилась.',
    };
    throw new SyncError(result.status, messages[result.status] || 'Хранилище временно недоступно.');
  }
  return result.status === 204 ? null : result.json();
}

export async function pairDevice(code) {
  const {token} = await request('/pair', {method: 'POST', body: {code}});
  if (!/^[a-f0-9]{64}$/.test(token)) throw new Error('Хранилище не выдало ключ устройства.');
  return token;
}
export async function fetchCloud(token) {
  const snapshot = await request('/state', {token});
  if (!Number.isSafeInteger(snapshot.revision) || snapshot.revision < 0) throw new Error('Неверная версия облачной копии.');
  if (snapshot.state !== null) validate(snapshot.state);
  return snapshot;
}
export const saveCloud = (token, revision, state) =>
  request('/state', {method: 'PUT', token, body: {revision, state}});
export const revokeDevice = token => request('/device', {method: 'DELETE', token});
