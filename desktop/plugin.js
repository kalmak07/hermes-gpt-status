import { atom, host, queryClient, useQuery, useQueryClient, useValue, Tip } from '@hermes/plugin-sdk';
import { useEffect, useState } from 'react';
import { jsx } from 'react/jsx-runtime';

const empty = { get: () => null, subscribe: () => () => {} };
const ru = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });
const exact = new Intl.NumberFormat('ru-RU');
const valid = n => Number.isFinite(n) && n >= 0;
const providerNames = new Map(Object.entries({ 'openai-codex':'GPT (Codex)', openai:'OpenAI API', anthropic:'Claude', deepseek:'DeepSeek', 'qwen-oauth':'Qwen подписка', alibaba:'Qwen API', 'alibaba-coding-plan':'Qwen Coding Plan', openrouter:'OpenRouter', nous:'Nous', gemini:'Gemini', xai:'xAI', zai:'GLM', minimax:'MiniMax', 'kimi-coding':'Kimi' }));
const slugOK = id => typeof id === 'string' && /^[a-z0-9][a-z0-9_.:-]{0,95}$/.test(id);
export function selectedProviders(saved) {
  return Array.isArray(saved) ? [...new Set(saved.filter(slugOK))].slice(0, 100) : ['openai-codex'];
}
export function providerWindows(provider) {
  const usage = provider?.usage;
  if (usage?.accounts?.length) {
    const accounts = usage.accounts.filter(a => a.state !== 'unavailable');
    return accounts.length === 1 && accounts[0].state !== 'unknown' ? accounts[0].windows ?? [] : [];
  }
  const gauges = provider?.plan_usage?.gauges?.filter(g => valid(g.left_fraction) && g.left_fraction <= 1);
  if (gauges?.length) return gauges.map(g => ({ label: g.title || g.label,
    used_percent: 100 * (1 - g.left_fraction), scope: g.scope === 'all' ? 'account' : 'model',
    resets_at: valid(g.resets_at_ms) && g.resets_at_ms <= 8.64e15 ? new Date(g.resets_at_ms).toISOString() : null }));
  return usage?.windows ?? [];
}
export function balanceTexts(result) {
  return (result?.balances ?? []).filter(b => ['CNY','USD'].includes(b.currency) && typeof b.amount === 'string' && /^\d{1,15}(?:\.\d{1,8})?$/.test(b.amount))
    .map(b => `${new Intl.NumberFormat('ru-RU', {maximumFractionDigits: 8}).format(Number(b.amount))} ${b.currency}`);
}

export function quotaWindows(options, now = Date.now(), includeExpired = false) {
  const usage = options?.providers?.find(p => p.slug === 'openai-codex')?.usage;
  const accounts = usage?.accounts?.filter(a => a.state !== 'unavailable');
  const windows = usage?.accounts?.length
    ? (accounts.length === 1 && accounts[0].state !== 'unknown' ? accounts[0].windows : [])
    : usage?.windows;
  return ['session', 'weekly'].map(label => windows?.find(w =>
    w.label?.trim().toLowerCase() === label && w.scope !== 'model' &&
    valid(w.used_percent) && w.used_percent <= 100 &&
    (includeExpired || !w.resets_at || Date.parse(w.resets_at) > now)) ?? null);
}

export function quotaTooltip(short, long, now = Date.now()) {
  return [['5 часов', short], ['Неделя', long]].map(([label, window]) => resetLine(label, window, now));
}

function resetLine(label, window, now) {
    const reset = Date.parse(window?.resets_at);
    if (!Number.isFinite(reset)) return `${label}: время сброса неизвестно`;
    const left = reset - now;
    if (left <= 0) return `${label}: ждём обновления лимита`;
    const minutes = Math.floor(left / 60000);
    if (!minutes) return `${label}: до сброса меньше минуты`;
    const d = Math.floor(minutes / 1440), h = Math.floor(minutes / 60) % 24, m = minutes % 60;
    const duration = d ? `${d} д${h ? ` ${h} ч` : ''}`
      : [h && `${h} ч`, m && `${m} мин`].filter(Boolean).join(' ');
    return `${label}: сброс через ${duration}`;
}

export function contextLabel(usage) {
  const n = usage?.context_used;
  if (!valid(n) || (n === 0 && !usage.context_max)) return 'Контекст —';
  return `Контекст ${usage.context_estimated ? '≈' : ''}${n < 1000 ? exact.format(n) : `${ru.format(n / 1000)} тыс.`}`;
}

const hasContext = usage => valid(usage?.context_used) &&
  (usage.context_used > 0 || usage.context_max > 0);

export function contextCache(storage) {
  const key = 'context-v1';
  const identity = s => s.storedId && s.connection && s.profile &&
    JSON.stringify([s.connection, s.profile, s.storedId]);
  return {
    read(scope) {
      const id = identity(scope);
      const entry = id && storage?.get(key, {})?.[id];
      return hasContext(entry) ? entry : null;
    },
    write(scope, usage) {
      const id = identity(scope);
      if (!id || !storage || !hasContext(usage)) return;
      const previous = storage.get(key, {}) ?? {};
      const next = {
        context_used: usage.context_used,
        context_max: usage.context_max ?? 0,
        context_estimated: !!usage.context_estimated
      };
      if (JSON.stringify(previous[id]) === JSON.stringify(next)) return;
      storage.set(key, Object.fromEntries([[id, next],
        ...Object.entries(previous).filter(([k]) => k !== id).slice(0, 199)]));
    }
  };
}

export function contextQuery(scope, busy) {
  return {
    queryKey: ['gpt-status', 'context-v2', scope.connection, scope.profile, scope.storedId, scope.sessionId],
    enabled: scope.enabled && !!scope.sessionId && !busy,
    queryFn: async () => {
      const usage = await scope.request('session.context_breakdown', { session_id: scope.sessionId });
      if (!hasContext(usage)) throw new Error('Контекст ещё недоступен');
      return { context_used: usage.context_used, context_max: usage.context_max, context_estimated: usage.context_estimated };
    },
    staleTime: Infinity,
    gcTime: 30 * 60 * 1000,
    refetchInterval: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: n => n < 3,
    retryDelay: n => [1000, 4000, 12000][n] ?? 12000
  };
}

export function scopeReady(gateway, unresolved, remoteOwner, profile, activeProfile) {
  return gateway === 'open' && !unresolved && (!!remoteOwner || profile === activeProfile);
}

export function contextEventFilter(event) {
  return {
    queryKey: ['gpt-status', 'context-v2'],
    predicate: ({ queryKey: [, , connection, profile, , runtime] }) =>
      !!event.session_id && runtime === event.session_id &&
      (event.connectionId ? connection === event.connectionId : !connection || connection === 'local') &&
      (!event.profile || profile === event.profile)
  };
}

function useScope() {
  const state = host.state;
  const gateway = useValue(state.gateway);
  const activeProfile = useValue(state.profile);
  const activeConnection = useValue(state.connectionId ?? empty);
  const owner = useValue(state.focusedSessionOwner ?? empty);
  const profile = useValue(state.focusedSessionProfile ?? state.profile);
  const storedId = useValue(state.focusedStoredSessionId ?? empty);
  const sessionId = useValue(state.focusedSessionId ?? state.activeSessionId);
  const connection = owner?.connectionId ?? activeConnection;
  const remoteOwner = owner && (owner.profile !== activeProfile || connection !== activeConnection);
  const unresolved = state.focusedSessionOwner && storedId && !owner;
  const enabled = scopeReady(gateway, unresolved, remoteOwner, profile, activeProfile);
  async function request(method, params) {
    if (!remoteOwner) return host.request(method, params);
    const routes = await host.profileRoutes();
    const route = routes.find(r => r.connectionId === connection && r.profile === profile);
    if (!route) throw new Error('Профиль чата недоступен');
    return host.requestProfile(route, method, params);
  }
  return { enabled, connection, profile, storedId, sessionId, request, unresolved, activeProfile, activeConnection };
}

export const statusTextStyle = { color: 'var(--ui-text-secondary)' };
export const quotaPopupStyle = {
  backgroundColor: 'var(--ui-surface-background)',
  color: 'var(--ui-text-primary)',
  border: '1px solid var(--ui-stroke-primary)',
  '--foreground': 'var(--ui-surface-background)' // Stock tooltip arrow fill.
};

function chip(text, title, focusable = false) {
  return jsx('span', {
    className: 'px-1 text-[0.6875rem] tabular-nums whitespace-nowrap',
    style: statusTextStyle,
    tabIndex: focusable ? 0 : undefined,
    title, children: text
  });
}

function QuotaCountdown({ windows, generic = false }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return jsx('div', { className: 'whitespace-nowrap tabular-nums',
    children: (generic ? windows.map(w => resetLine(`${w.label}${w.scope === 'model' ? ' (модели)' : ''} · ${percent(w, now)}`, w, now))
      : quotaTooltip(...windows, now)).map((line, i) => jsx('div', { children: line }, i)) });
}

function useCatalog(scope, enabled) {
  return useQuery({
    queryKey: ['gpt-status', 'quota', scope.connection, scope.profile],
    enabled: scope.enabled && enabled,
    queryFn: () => scope.request('model.options', { explicit_only: true }),
    staleTime: 15000,
    refetchInterval: q => quotaWindows(q.state.data).every(Boolean) ? 60000 : 15000,
    retry: false
  });
}

const percent = (w, now = Date.now()) => w && valid(w.used_percent) && w.used_percent <= 100 &&
  (!w.resets_at || Date.parse(w.resets_at) > now) ? `${ru.format(100 - w.used_percent)}%` : '—';

function providerChip(text, label) {
  return jsx(Tip, {
    side: 'top', boundary: 'viewport', style: quotaPopupStyle,
    label, children: chip(text, undefined, true)
  });
}

function Limits({ preferences, rest }) {
  const scope = useScope();
  const selected = useValue(preferences);
  const q = useCatalog(scope, selected.length > 0);
  const data = scope.enabled && !q.isError ? q.data : null;
  const sameProfile = scope.enabled && scope.profile === scope.activeProfile && scope.connection === scope.activeConnection;
  const balance = useQuery({ queryKey: ['gpt-status','deepseek-balance',scope.connection,scope.profile],
    enabled: sameProfile && typeof rest === 'function' && selected.includes('deepseek'),
    queryFn: () => rest('/deepseek-balance', {timeoutMs: 12000}), staleTime: 60000, refetchInterval: 120000, retry: false });
  return selected.map(id => jsx(ProviderReading, {id, data, deepseek: sameProfile && !balance.isError ? balance.data : null}, id));
}

function ProviderReading({ id, data, deepseek }) {
  const row = data?.providers?.find(p => p.slug === id);
  const name = providerNames.get(id) || row?.name || id;
  if (id === 'openai-codex') {
    const [short,long] = quotaWindows(data);
    return providerChip(`GPT 5ч ${percent(short)} · 7д ${percent(long)}`, jsx(QuotaCountdown, {windows: quotaWindows(data, Date.now(), true)}));
  }
  if (id === 'deepseek') {
    const amounts = balanceTexts(deepseek);
    const nonzero = amounts.filter(text => !/^0 /.test(text));
    if (amounts.length) return providerChip(`DeepSeek ${(nonzero.length ? nonzero : amounts).join(' · ')}`, `Баланс API: ${amounts.join(' · ')}`);
    return providerChip('DeepSeek —', deepseek?.state === 'not_configured' ? 'Нет ключа DeepSeek в этом профиле' : 'Баланс недоступен. Проверь серверную часть плагина и активный профиль.');
  }
  const windows = providerWindows(row).filter(w => typeof w.label === 'string' && valid(w.used_percent) && w.used_percent <= 100);
  const account = windows.filter(w => w.scope !== 'model');
  const shown = account.length ? account : windows;
  if (shown.length) return providerChip(`${name}${account.length ? '' : ' (модели)'} ${shown.slice(0, 2).map(w => percent(w)).join(' · ')}`,
    jsx(QuotaCountdown, {windows, generic:true}));
  const pooled = row?.usage?.accounts?.filter(a => a.state !== 'unavailable')?.length > 1;
  return providerChip(`${name} —`, pooled ? 'Несколько аккаунтов: квоты не объединяются.' : 'Hermes не получил квоту или баланс для этого подключения.');
}

function Settings({ preferences, save }) {
  const selected = useValue(preferences);
  const scope = useScope();
  const q = useCatalog(scope, true);
  const options = new Map(providerNames);
  for (const p of q.data?.providers ?? []) if (slugOK(p.slug) && !options.has(p.slug)) options.set(p.slug, p.name || p.slug);
  for (const id of selected) if (!options.has(id)) options.set(id, id);
  return jsx('section', { className:'space-y-3', children:[
    jsx('p', {children:'Выбери провайдеров для нижней полосы. Прочерк означает, что показатель для подключения недоступен. Настройка сохраняется сразу.'}, 'intro'),
    jsx('div', {className:'grid gap-2 sm:grid-cols-2', children:[...options].map(([id,name]) => jsx('label', {
      className:'flex items-center gap-2', children:[
        jsx('input', {type:'checkbox', checked:selected.includes(id), onChange:e => {
          const current = preferences.get();
          save(e.currentTarget.checked ? [...current,id] : current.filter(x => x !== id));
        }}, 'input'), jsx('span', {children:name}, 'label')]
    }, id))}, 'options')
  ] });
}

function Context({ cache }) {
  const scope = useScope();
  const reported = useValue(host.state.focusedUsage ?? empty);
  const busy = useValue(host.state.busy);
  const client = useQueryClient();
  const q = useQuery(contextQuery(scope, busy));
  const live = scope.enabled && scope.sessionId && hasContext(reported) ? reported : null;
  const fresh = busy ? live : (!q.isError && !q.isStale && q.data) || live;
  const saved = !fresh && !scope.unresolved ? cache.read(scope) : null;
  const usage = fresh || saved;

  // Enabling the query on turn end refreshes the invalidated snapshot once.
  const { connection, profile, storedId, sessionId } = scope;
  useEffect(() => {
    if (busy && sessionId) {
      const filter = { queryKey: contextQuery({ connection, profile, storedId, sessionId }, true).queryKey, exact: true };
      void client.cancelQueries(filter);
      void client.invalidateQueries({ ...filter, refetchType: 'none' });
    }
  }, [busy, client, connection, profile, storedId, sessionId]);
  useEffect(() => {
    if (scope.enabled && fresh) cache.write({ connection, profile, storedId }, fresh);
  }, [cache, connection, profile, storedId, scope.enabled, fresh]);

  const loading = !usage && scope.enabled && !!scope.sessionId && q.isFetching;
  const label = loading ? 'Контекст …' : contextLabel(usage);
  const title = !usage ? (loading ? 'Hermes запрашивает контекст чата' : 'Hermes ещё не сообщил контекст этого чата. Обычно он появляется после ответа.')
    : `${saved ? 'Последнее сохранённое значение: ' : ''}${usage.context_estimated ? 'Оценка: ' : ''}${exact.format(usage.context_used)}${usage.context_max > 0 ? ` / ${exact.format(usage.context_max)}` : ''} токенов в контексте текущего чата`;
  return chip(label, title);
}

export default {
  id: 'gpt-status',
  name: 'Лимиты GPT и контекст',
  register(ctx) {
    const cache = contextCache(ctx.storage);
    const preferences = atom(selectedProviders(ctx.storage?.get('visible-providers', null)));
    const save = value => {
      const selected = selectedProviders(value);
      ctx.storage?.set('visible-providers', selected);
      preferences.set(selected);
    };
    host.onEvent?.('message.complete', event => {
      void queryClient.invalidateQueries(contextEventFilter(event));
    });
    ctx.register({ id: 'limits', area: 'statusBar.right', order: 900, render: () => jsx(Limits, {preferences, rest:ctx.rest}) });
    ctx.registerSettingsPage?.({id:'providers', title:'Лимиты и балансы', icon:'graph', render:() => jsx(Settings, {preferences, save})});
    ctx.register({ id: 'context', area: 'statusBar.right', order: 901, render: () => jsx(Context, { cache }) });
  }
};
