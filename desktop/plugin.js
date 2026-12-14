import { host, queryClient, useQuery, useQueryClient, useValue, Tip } from '@hermes/plugin-sdk';
import { useEffect, useState } from 'react';
import { jsx } from 'react/jsx-runtime';

const empty = { get: () => null, subscribe: () => () => {} };
const ru = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });
const exact = new Intl.NumberFormat('ru-RU');
const valid = n => Number.isFinite(n) && n >= 0;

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
  return [['5 часов', short], ['Неделя', long]].map(([label, window]) => {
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
  });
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
  return { enabled, connection, profile, storedId, sessionId, request, unresolved };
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

function QuotaCountdown({ windows }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return jsx('div', { className: 'whitespace-nowrap tabular-nums',
    children: quotaTooltip(...windows, now).map(line => jsx('div', { children: line }, line.split(':')[0])) });
}

function Limits() {
  const scope = useScope();
  const q = useQuery({
    queryKey: ['gpt-status', 'quota', scope.connection, scope.profile],
    enabled: scope.enabled,
    queryFn: () => scope.request('model.options', { explicit_only: true }),
    staleTime: 15000,
    refetchInterval: q => quotaWindows(q.state.data).every(Boolean) ? 60000 : 15000,
    retry: false
  });
  const data = scope.enabled && !q.isError ? q.data : null;
  const [short, long] = quotaWindows(data);
  const percent = w => w ? `${ru.format(100 - w.used_percent)}%` : '—';
  return jsx(Tip, {
    side: 'top', boundary: 'viewport', style: quotaPopupStyle,
    label: jsx(QuotaCountdown, { windows: quotaWindows(data, Date.now(), true) }),
    children: chip(`GPT 5ч ${percent(short)} · 7д ${percent(long)}`, undefined, true)
  });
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
    host.onEvent?.('message.complete', event => {
      void queryClient.invalidateQueries(contextEventFilter(event));
    });
    ctx.register({ id: 'limits', area: 'statusBar.right', order: 900, render: () => jsx(Limits, {}) });
    ctx.register({ id: 'context', area: 'statusBar.right', order: 901, render: () => jsx(Context, { cache }) });
  }
};
