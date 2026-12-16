import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync, existsSync} from 'node:fs';
import {QueryClient} from '@tanstack/query-core';
const file = new URL('../desktop/plugin.js', import.meta.url);
test('English is the default and Russian is optional', async () => {
  const {contextLabel, languageStrings, default: plugin} = await load();
  assert.equal(plugin.name, 'GPT Status');
  assert.equal(contextLabel({context_used:42501}), 'Context 42.5k');
  assert.equal(contextLabel({context_used:42501}, languageStrings({mode:'ru'})), 'Контекст 42,5 тыс.');
});
test('custom translation uses safe plain text and falls back to English', async () => {
  const {parseTranslation, languageStrings, contextLabel} = await load();
  const pack = parseTranslation('{"locale":"de-DE","strings":{"context":"Kontext","__proto__":"test"}}');
  const language = languageStrings({mode:'custom',pack});
  assert.equal(contextLabel({context_used:42501},language), 'Kontext 42,5k');
  assert.equal(language.strings.week, 'Weekly');
  assert.deepEqual(Object.keys(pack.strings), ['context']);
  assert.throws(() => parseTranslation('{"locale":"wrong locale","strings":{"context":"Test"}}'));
  assert.throws(() => parseTranslation('{"locale":"de","strings":{"context":42}}'));
});
test('settings save the selected language without changing provider preferences', async () => {
  const {default:plugin} = await load();
  const values = new Map([['visible-providers',['deepseek']]]);
  let page;
  plugin.register({register(){},registerSettingsPage:p=>{page=p;},storage:{get:(k,d)=>values.get(k)??d,set:(k,v)=>values.set(k,v)}});
  const render = element => element.type(element.props);
  const panel = () => render(render(page.render()).props.children[0]);
  const select = panel().props.children[0].props.children[2];
  assert.equal(select.props.value, 'en');
  select.props.onChange({currentTarget:{value:'ru'}});
  assert.equal(panel().props.children[0].props.children[0], 'Язык');
  assert.deepEqual(values.get('language-v1'), {mode:'ru'});
  assert.deepEqual(values.get('visible-providers'), ['deepseek']);
});
test('provider preferences preserve GPT by default and allow hiding everything', async () => {
  const {selectedProviders} = await load();
  assert.deepEqual(selectedProviders(null), ['openai-codex']);
  assert.deepEqual(selectedProviders([]), []);
  assert.deepEqual(selectedProviders(['deepseek', 'deepseek', '../bad', 'qwen-oauth']), ['deepseek', 'qwen-oauth']);
});
test('generic windows preserve scope, never aggregate accounts, and accept plan gauges', async () => {
  const {providerWindows} = await load();
  assert.deepEqual(providerWindows({usage:{accounts:[{state:'ready'}, {state:'unknown'}],windows:[{label:'Weekly',used_percent:10}]}}), []);
  assert.deepEqual(providerWindows({usage:{windows:[{label:'Opus week',used_percent:25,scope:'model'}]}}), [{label:'Opus week',used_percent:25,scope:'model'}]);
  assert.equal(providerWindows({plan_usage:{gauges:[{label:'week',left_fraction:0.75}]}})[0].used_percent, 25);
});
test('deepseek balance preserves currency and zero without inventing missing balances', async () => {
  const {balanceTexts} = await load();
  assert.deepEqual(balanceTexts({balances:[{currency:'CNY',amount:'3.06'},{currency:'USD',amount:'0.00'},{currency:'USD',amount:null}]}), ['3.06 CNY','0 USD']);
  assert.deepEqual(balanceTexts({state:'unavailable'}), []);
});
test('quota is ready for a known profile before the chat runtime exists', async () => {
  const {scopeReady} = await load();
  assert.equal(scopeReady('open', false, false, 'default', 'default'), true);
  assert.equal(scopeReady('open', true, false, 'default', 'default'), false);
});
test('background completion refreshes only the matching context cache', async () => {
  const {contextEventFilter, contextQuery} = await load();
  const client = new QueryClient();
  const make = connection => contextQuery({connection,profile:'default',storedId:'a',sessionId:'r1', enabled:true}, false).queryKey;
  const local = make('local'), remote = make('remote');
  client.setQueryData(local, {context_used:10});
  client.setQueryData(remote, {context_used:20});
  await client.invalidateQueries(contextEventFilter({session_id:'r1',connectionId:'remote',profile:'default'}));
  assert.equal(client.getQueryState(local).isInvalidated,false);
  assert.equal(client.getQueryState(remote).isInvalidated,true);
  client.clear();
});
const window = (label, used_percent, resets_at) => ({label, used_percent, resets_at});
async function load() {
  assert.ok(existsSync(file), 'desktop plugin is not implemented');
  const source = `const host = {state:{gateway:{get:()=> 'closed'},profile:{get:()=> 'default'},activeSessionId:{get:()=>null}}};
const atom = value => ({get:()=>value,set:next=>{value=next;}});
const jsx = (type,props) => ({type,props}); const useValue = source => source.get();
const useQuery = () => ({}); const useState = initial => [typeof initial === 'function' ? initial() : initial, ()=>{}];\n` + readFileSync(file, 'utf8').replace(/^import .*;\r?\n/gm, '');
  return import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
}
test('adds two ordered chips to the right status bar', async () => {
  const plugin = (await load()).default;
  const items = [];
  plugin.register({register: item => items.push(item)});
  assert.equal(plugin.id, 'gpt-status');
  assert.deepEqual(items.map(i => [i.id, i.area]), [['limits','statusBar.right'], ['context','statusBar.right']]);
  assert.ok(items[0].order < items[1].order);
});
test('shows remaining Codex limits by window label, not position', async () => {
  const {quotaWindows} = await load();
  const weekly = window('Weekly', 28);
  const session = window('Session', 0);
  const options = {providers:[{slug:'anthropic', usage:{windows:[window('Session', 99)]}}, {slug:'openai-codex', usage:{windows:[weekly,session]}}]};
  assert.deepEqual(quotaWindows(options, 0), [session,weekly]);
});
test('never mixes accounts, invents missing quotas or shows expired snapshots', async () => {
  const {quotaWindows} = await load();
  const usage = {accounts:[{state:'ready',windows:[window('Session',10)]},{state:'ready',windows:[window('Weekly',20)]}]};
  const o = {providers:[{slug:'openai-codex',usage}]};
  assert.deepEqual(quotaWindows(o,0), [null,null]);
  usage.accounts[0].state = 'unavailable';
  usage.accounts[1].windows.push(window('Session', 5, '2026-01-01T00:00:00Z'));
  assert.deepEqual(quotaWindows(o, Date.parse('2026-01-03')), [null,usage.accounts[1].windows[0]]);
});
test('context uses occupancy, not cumulative tokens, and marks estimates', async () => {
  const {contextLabel} = await load();
  assert.equal(contextLabel({total:1200000}), 'Context —');
  assert.equal(contextLabel({context_used:42501,total:1200000}), 'Context 42.5k');
  assert.equal(contextLabel({context_used:12040,context_estimated:true}), 'Context ≈12k');
  assert.equal(contextLabel({context_used:42}), 'Context 42');
});
test('idle context is reused without polling and refreshed on invalidation', async () => {
  const {contextQuery} = await load();
  const client = new QueryClient();
  let calls = 0;
  const scope = {connection:'local',profile:'default',storedId:'a',sessionId:'r1',enabled:true,
    request: async () => ({context_used:1000 * ++calls})};
  const a = contextQuery(scope, false);
  assert.equal(a.refetchInterval, false);
  assert.equal(contextQuery(scope, true).enabled, false);
  assert.equal((await client.fetchQuery(a)).context_used, 1000);
  assert.equal((await client.fetchQuery(a)).context_used, 1000);
  assert.equal((await client.fetchQuery(contextQuery({...scope,storedId:'b'},false))).context_used, 2000);
  await client.invalidateQueries({queryKey:a.queryKey,exact:true});
  assert.equal((await client.fetchQuery(a)).context_used, 3000);
  client.clear();
});
test('cold runtimes retry empty context briefly instead of caching a zero', async () => {
  const {contextQuery} = await load();
  const q = contextQuery({sessionId:'r1',enabled:true,request:async () => ({context_used:0,context_max:0})},false);
  await assert.rejects(q.queryFn(), /Context unavailable/i);
  assert.deepEqual([0,1,2].map(q.retryDelay), [1000,4000,12000]);
  assert.equal(q.retry(3), false);
});
test('persistent cache survives runtime changes but isolates owners and chats', async () => {
  const {contextCache} = await load();
  const values = new Map();
  const storage = {get:(k,d) => values.get(k) ?? d,set:(k,v) => values.set(k,v)};
  const a = {connection:'local',profile:'default',storedId:'a',sessionId:'r1'};
  const cache = contextCache(storage);
  cache.write(a,{context_used:1234,context_max:32000,context_estimated:true,total:12345678,content:'never store this'});
  cache.write(a,{context_used:0,context_max:0});
  assert.deepEqual(contextCache(storage).read({...a,sessionId:'r2'}),{context_used:1234,context_max:32000,context_estimated:true});
  for (const other of [{profile:'other'},{connection:'remote'},{storedId:'b'},{storedId:null}]) {
    assert.equal(cache.read({...a,...other}),null);
  }
});
test('quota tooltip formats both reset countdowns from Codex timestamps', async () => {
  const {quotaTooltip} = await load();
  const now = Date.parse('2026-12-14T05:00:00Z');
  const short = window('Session', 20, '2026-12-14T07:15:00Z');
  const long = window('Weekly', 30, '2026-12-17T09:00:00Z');
  assert.deepEqual(quotaTooltip(short,long,now), ['5 hours: resets in 2h 15m', 'Weekly: resets in 3d 4h']);
  assert.equal(quotaTooltip(short,long,now+60000)[0], '5 hours: resets in 2h 14m');
});
test('quota tooltip handles missing, invalid, imminent and elapsed resets', async () => {
  const {quotaTooltip} = await load();
  const now = Date.parse('2026-12-14T05:00:00Z');
  const w = reset => window('Session', 100, reset);
  assert.deepEqual(quotaTooltip(w('bad'),null,now), ['5 hours: reset time unknown', 'Weekly: reset time unknown']);
  assert.equal(quotaTooltip(w('2026-12-14T05:00:10Z'),null,now)[0], '5 hours: resets in less than a minute');
  assert.equal(quotaTooltip(w('2026-12-14T05:00:00Z'),null,now)[0], '5 hours: waiting for quota refresh');
});
test('only the quota tooltip uses a themed panel; status chips remain plain text', async () => {
  const {quotaPopupStyle, statusTextStyle} = await load();
  assert.deepEqual(statusTextStyle, {color:'var(--ui-text-secondary)'});
  assert.equal(quotaPopupStyle.backgroundColor, 'var(--ui-surface-background)');
  assert.equal(quotaPopupStyle.color, 'var(--ui-text-primary)');
  assert.equal(quotaPopupStyle.border, '1px solid var(--ui-stroke-primary)');
  assert.equal(quotaPopupStyle['--foreground'], quotaPopupStyle.backgroundColor);
});
