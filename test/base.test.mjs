import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import installer from '../install.cjs';
import setup from '../installer.cjs';

const require = createRequire(import.meta.url);
const { install, uninstall } = installer;

test('plugin registry rejects nameless and duplicate plugins', () => {
  const { definePlugin, plugins } = require('../src/renderer.js');
  definePlugin({ name: 'a' });
  assert.ok(plugins.has('a'));
  assert.throws(() => definePlugin({ name: 'a' }), /duplicate/);
  assert.throws(() => definePlugin({}), /name/);
});

test('plugin start runs once', () => {
  const { definePlugin } = require('../src/renderer.js');
  let starts = 0;
  definePlugin({ name: 'b', start: () => starts++ });
  assert.equal(starts, 1);
});

test('install and uninstall round trip', () => {
  const resources = mkdtempSync(path.join(os.tmpdir(), 'venxer-'));
  writeFileSync(path.join(resources, 'app.asar'), 'x');
  install(resources);
  assert.ok(existsSync(path.join(resources, '_app.asar')));
  assert.ok(existsSync(path.join(resources, 'app', 'src', 'patcher.cjs')));
  install(resources);
  assert.ok(existsSync(path.join(resources, '_app.asar')));
  assert.ok(!existsSync(path.join(resources, 'app.asar')));
  uninstall(resources);
  assert.ok(existsSync(path.join(resources, 'app.asar')));
  assert.ok(!existsSync(path.join(resources, 'app')));
});

test('shipped scripts parse', () => {
  for (const file of ['patcher.cjs', 'preload.cjs', 'renderer.js', 'settings.js', 'corePatches.cjs', 'sourcePatcher.cjs']) {
    execFileSync(process.execPath, ['--check', path.join(import.meta.dirname, '..', 'src', file)]);
  }
});

test('install replaces a stale backup left by a failed uninstall', () => {
  const resources = mkdtempSync(path.join(os.tmpdir(), 'venxer-'));
  writeFileSync(path.join(resources, 'app.asar'), 'new');
  writeFileSync(path.join(resources, '_app.asar'), 'stale');
  install(resources);
  assert.equal(readFileSync(path.join(resources, '_app.asar'), 'utf8'), 'new');
});

test('unpacked folder is linked while installed and left intact after uninstall', () => {
  const resources = mkdtempSync(path.join(os.tmpdir(), 'venxer-'));
  writeFileSync(path.join(resources, 'app.asar'), 'x');
  mkdirSync(path.join(resources, 'app.asar.unpacked'));
  writeFileSync(path.join(resources, 'app.asar.unpacked', 'n.node'), 'x');
  install(resources);
  assert.ok(existsSync(path.join(resources, '_app.asar.unpacked', 'n.node')));
  uninstall(resources);
  assert.ok(!existsSync(path.join(resources, '_app.asar.unpacked')));
  assert.ok(existsSync(path.join(resources, 'app.asar.unpacked', 'n.node')));
});

test('plugin css waits for the document when it does not exist yet', () => {
  const listeners = {};
  const appended = [];
  const doc = {
    documentElement: null,
    createElement: () => ({ dataset: {} }),
    addEventListener: (type, fn) => {
      listeners[type] = fn;
    },
  };
  globalThis.document = doc;
  const { definePlugin } = require('../src/renderer.js');
  definePlugin({ name: 'early', css: 'a{}' });
  assert.equal(appended.length, 0);
  doc.documentElement = { append: (style) => appended.push(style) };
  listeners.DOMContentLoaded();
  assert.equal(appended[0].textContent, 'a{}');
  assert.equal(appended[0].dataset.venxer, 'early');
  delete globalThis.document;
});

test('webpack helper finds modules by factory source', () => {
  const factories = {
    1: function store() {
      return 'handleIncomingMessage';
    }, 2: function other() { }
  };
  const required = [];
  const wreq = Object.assign((id) => {
    required.push(id);
    return { id };
  }, { m: factories });
  globalThis.window = { rspackChunkdemo: { push: ([, , runtime]) => runtime(wreq) } };
  const { webpack } = require('../src/renderer.js');
  assert.deepEqual(webpack.ids('handleIncomingMessage'), ['1']);
  assert.deepEqual(webpack.find(/handleIncoming/), [{ id: '1' }]);
  assert.deepEqual(required, ['1']);
  delete globalThis.window;
});

test('findByProps returns the export that has every method, skipping callers', () => {
  const store = { handleIncomingMessage() { } };
  const modules = {
    1: { default: { unrelated: 1 } },
    2: { default: store },
    3: { default: {} },
  };
  const factories = {
    1: 'calls handleIncomingMessage( here',
    2: 'handleIncomingMessage(action){}',
    3: 'nothing',
  };
  const wreq = Object.assign((id) => modules[id], { m: factories });
  globalThis.window = { rspackChunkdemo: { push: ([, , runtime]) => runtime(wreq) } };
  delete require.cache[require.resolve('../src/renderer.js')];
  const { webpack } = require('../src/renderer.js');
  assert.equal(webpack.findByProps('handleIncomingMessage'), store);
  assert.equal(webpack.findByProps('missing'), undefined);
  delete globalThis.window;
});

test('patch runs before and after, passes the result through, and can be undone', () => {
  const { patch } = require('../src/renderer.js');
  const calls = [];
  const target = {};
  Object.defineProperty(target, 'run', { value: (x) => x * 2, writable: false, configurable: true });
  const undo = patch(target, 'run', {
    before: (args) => calls.push(['before', ...args]),
    after: (args, result) => calls.push(['after', result]),
  });
  assert.equal(target.run(4), 8);
  assert.deepEqual(calls, [['before', 4], ['after', 8]]);
  undo();
  assert.equal(target.run(4), 8);
  assert.equal(calls.length, 2);
  assert.throws(() => patch(target, 'nope'), /not a function/);
});

test('waitFor resolves once the bundler and the module appear later', async () => {
  const store = { handleIncomingMessage() { } };
  const wreq = Object.assign(() => ({ default: store }), { m: { 1: 'handleIncomingMessage(){}' } });
  globalThis.window = {};
  delete require.cache[require.resolve('../src/renderer.js')];
  const { webpack } = require('../src/renderer.js');
  const pending = webpack.waitFor('handleIncomingMessage');
  setTimeout(() => {
    globalThis.window.rspackChunkdemo = { push: ([, , runtime]) => runtime(wreq) };
  }, 20);
  assert.equal(await pending, store);
  delete globalThis.window;
});

const { applyPatches, loadPatches, wrapHandler } = require('../src/sourcePatcher.cjs');

const messagePatch = {
  name: 'message-event',
  find: 'handleIncomingMessage(',
  match: /handleIncomingMessage\((\w+)\)\{/,
  replace: 'handleIncomingMessage($1){globalThis.venxer?.emit("message",$1);',
};

test('applyPatches rewrites matching source regardless of the mangled parameter name', () => {
  const source = 'class X{handleIncomingMessage(e){return e}}class Y{handleIncomingMessage({a:t}){}}x.handleIncomingMessage(r)';
  const result = applyPatches(source, [messagePatch]);
  assert.deepEqual(result.applied, ['message-event']);
  assert.equal(
    result.source,
    'class X{handleIncomingMessage(e){globalThis.venxer?.emit("message",e);return e}}class Y{handleIncomingMessage({a:t}){}}x.handleIncomingMessage(r)',
  );
});

test('applyPatches skips files without the find string and reports a failed match', () => {
  assert.deepEqual(applyPatches('nothing here', [messagePatch]), { source: 'nothing here', applied: [], failed: [] });
  const broken = applyPatches('x.handleIncomingMessage({a:1})', [messagePatch]);
  assert.deepEqual(broken.failed, ['message-event']);
  assert.equal(broken.source, 'x.handleIncomingMessage({a:1})');
});

test('loadPatches keeps valid patches, drops invalid ones and survives a broken file', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'venxer-patches-'));
  writeFileSync(path.join(dir, 'a.patch.cjs'), `module.exports = [${JSON.stringify({ find: 'x', match: 'x', replace: 'y' })}, {find: 1}]`);
  writeFileSync(path.join(dir, 'b.patch.cjs'), 'throw new Error("boom")');
  writeFileSync(path.join(dir, 'plugin.js'), 'ignored');
  const logs = [];
  const patches = loadPatches(dir, (...parts) => logs.push(parts.join(' ')));
  assert.deepEqual(patches.map((patch) => patch.name), ['a.patch.cjs']);
  assert.equal(logs.length, 2);
});

test('wrapHandler patches javascript responses and leaves everything else alone', async () => {
  const source = 'class X{handleIncomingMessage(e){}}';
  const handler = async (request) => {
    const type = request.url.endsWith('.js') ? 'text/javascript' : 'text/html';
    return new Response(source, { headers: { 'Content-Type': type, 'Content-Length': String(source.length) } });
  };
  const wrapped = wrapHandler(handler, [messagePatch], () => { });
  const js = await wrapped(new Request('fluxer-app://app/a.js'));
  const text = await js.text();
  assert.match(text, /emit\("message",e\)/);
  assert.equal(js.headers.get('content-length'), String(Buffer.byteLength(text)));
  assert.equal(js.headers.get('content-type'), 'text/javascript');
  assert.equal(await (await wrapped(new Request('fluxer-app://app/index.html'))).text(), source);
  assert.equal(await (await wrapped(new Request('fluxer-app://app/a.js', { method: 'HEAD' }))).text(), source);
});

test('on and emit deliver payloads, support unsubscribe, and isolate a failing listener', () => {
  const { on, emit } = require('../src/renderer.js');
  const seen = [];
  const off = on('message', (payload) => seen.push(payload));
  on('message', () => {
    throw new Error('bad listener');
  });
  const originalError = console.error;
  console.error = () => { };
  emit('message', 1);
  off();
  emit('message', 2);
  console.error = originalError;
  assert.deepEqual(seen, [1]);
});

test('dev install links src to the repo and uninstall never touches the repo files', () => {
  const resources = mkdtempSync(path.join(os.tmpdir(), 'venxer-'));
  const repoSrc = path.join(import.meta.dirname, '..', 'src');
  writeFileSync(path.join(resources, 'app.asar'), 'x');
  install(resources, { dev: true });
  assert.ok(existsSync(path.join(resources, 'app', 'src', 'patcher.cjs')));
  install(resources, { dev: true });
  uninstall(resources);
  assert.ok(existsSync(path.join(resources, 'app.asar')));
  assert.ok(!existsSync(path.join(resources, 'app')));
  assert.ok(existsSync(path.join(repoSrc, 'patcher.cjs')));
});

test('install throws when there is nothing to patch', () => {
  const resources = mkdtempSync(path.join(os.tmpdir(), 'venxer-'));
  assert.throws(() => install(resources), /no app\.asar/);
});

test('the example message patch emits once per gateway message and still calls both stores', () => {
  const gatewayHandler =
    'function s(e,t){e.guild_id&&e.member&&g.A.hydrateIfMissing(e.guild_id,{...e.member,user:e.author}),m.A.handleIncomingMessage({channelId:e.channel_id,message:e}),p.A.handleMessageCreate(e,!1),c.A.handleIncomingMessage({channelId:e.channel_id,message:e}),i.A.handleGenericUpdate(e.channel_id)}';
  const localSend = 'x.A.handleIncomingMessage({channelId:e,message:t.body})';
  const patches = require('../examples/log-messages.patch.cjs');
  const result = applyPatches(`${localSend};${gatewayHandler}`, patches);
  assert.deepEqual(result.applied, ['message-event']);
  assert.equal(result.source.split('emit("message"').length - 1, 1);
  assert.ok(result.source.startsWith(localSend));
  const calls = [];
  const stub = (name) => ({ A: new Proxy({}, { get: (_, method) => () => calls.push(`${name}.${method}`) }) });
  globalThis.venxer = { emit: (event, payload) => calls.push(`emit:${event}:${payload.message.id}:${payload.channelId}`) };
  const run = new Function('g', 'm', 'p', 'c', 'i', `${result.source.slice(localSend.length + 1)};return s`);
  run(stub('g'), stub('m'), stub('p'), stub('c'), stub('i'))({ id: 7, channel_id: 9 });
  delete globalThis.venxer;
  assert.deepEqual(calls, ['emit:message:7:9', 'm.handleIncomingMessage', 'p.handleMessageCreate', 'c.handleIncomingMessage', 'i.handleGenericUpdate']);
});

function freshRenderer(storage = {}) {
  globalThis.localStorage = {
    getItem: (key) => storage[key] ?? null,
    setItem: (key, value) => {
      storage[key] = value;
    },
  };
  const removed = [];
  globalThis.document = {
    documentElement: { append() { } },
    createElement: () => ({
      dataset: {}, remove() {
        removed.push(this.dataset.venxer);
      }
    }),
  };
  delete require.cache[require.resolve('../src/renderer.js')];
  return { venxer: require('../src/renderer.js'), storage, removed };
}

test('setEnabled stops and restarts a plugin, removes its css and persists the choice', () => {
  const { venxer, storage, removed } = freshRenderer();
  const calls = [];
  venxer.definePlugin({ name: 'p', css: 'a{}', start: () => calls.push('start'), stop: () => calls.push('stop') });
  const changes = [];
  venxer.on('plugins-changed', () => changes.push(1));
  venxer.setEnabled('p', false);
  venxer.setEnabled('p', false);
  assert.deepEqual(calls, ['start', 'stop']);
  assert.deepEqual(removed, ['p']);
  assert.equal(storage['venxer:disabled'], '["p"]');
  assert.equal(venxer.isEnabled('p'), false);
  venxer.setEnabled('p', true);
  assert.deepEqual(calls, ['start', 'stop', 'start']);
  assert.equal(storage['venxer:disabled'], '[]');
  assert.equal(changes.length, 2);
  venxer.setEnabled('missing', false);
  assert.equal(changes.length, 2);
});

test('a plugin disabled in storage is registered but not started, and a failing start does not break others', () => {
  const { venxer } = freshRenderer({ 'venxer:disabled': '["off"]' });
  const started = [];
  venxer.definePlugin({ name: 'off', start: () => started.push('off') });
  venxer.definePlugin({
    name: 'broken',
    start() {
      throw new Error('boom');
    },
  });
  const originalError = console.error;
  console.error = () => { };
  venxer.definePlugin({ name: 'ok', start: () => started.push('ok') });
  console.error = originalError;
  assert.deepEqual(started, ['ok']);
  assert.deepEqual([...venxer.plugins.keys()], ['off', 'broken', 'ok']);
  assert.equal(venxer.isEnabled('off'), false);
});

test('corrupt storage falls back to everything enabled', () => {
  const { venxer } = freshRenderer({ 'venxer:disabled': '{not json' });
  assert.equal(venxer.isEnabled('anything'), true);
});

const { default: corePatches } = { default: require('../src/corePatches.cjs') };
const byName = (name) => corePatches.filter((patch) => patch.name === name);

test('settings-tab patch appends plugin tabs to getSettingsTabs and survives a missing venxer', () => {
  const source =
    'const tabs=(i18n)=>ALL.filter((t)=>!HIDDEN.some((x)=>x===t.type)&&(t.isVisible?.()??!0)).map(t=>({type:t.type,category:t.category,label:(0,lab.X)(i18n,t.type),icon:t.icon,iconWeight:t.iconWeight}));return tabs';
  const result = applyPatches(source, byName('settings-tab'));
  assert.deepEqual(result.applied, ['settings-tab']);
  const build = () => new Function('ALL', 'HIDDEN', 'lab', result.source)([{ type: 'a', category: 'c', icon: 1 }], [], { X: (i18n, type) => `label-${type}` });
  assert.deepEqual(build()('i18n').map((tab) => tab.type), ['a']);
  globalThis.venxer = { settingsTabs: () => [{ type: 'venxer' }] };
  assert.deepEqual(build()('i18n').map((tab) => tab.type), ['a', 'venxer']);
  delete globalThis.venxer;
});

test('settings-page patch adds plugin pages to the tab component map', () => {
  const source = 'const M={my_profile:a,applications:b,component_gallery:c};return M';
  const result = applyPatches(source, byName('settings-page'));
  assert.deepEqual(result.applied, ['settings-page']);
  const build = () => new Function('a', 'b', 'c', result.source)(1, 2, 3);
  assert.deepEqual(Object.keys(build()), ['my_profile', 'applications', 'component_gallery']);
  globalThis.venxer = { settingsPages: { venxer: 9 } };
  assert.deepEqual(build(), { my_profile: 1, applications: 2, component_gallery: 3, venxer: 9 });
  delete globalThis.venxer;
  const realShape =
    'a.filter(e=>"embed_debugger"!==e.type&&"component_gallery"!==e.type);const M={applications:x.A,component_gallery:()=>{let{i18n:e,_:t}=(0,B.uB)(),[a,s]=(0,g.useState)(!0);return a}};const T={type:"component_gallery",category:"developer"};return M';
  const inlined = applyPatches(realShape, byName('settings-page'));
  assert.deepEqual(inlined.applied, ['settings-page']);
  assert.equal(inlined.source.split('settingsPages').length - 1, 1);
  const run = () => new Function('a', 'x', 'B', 'g', inlined.source)({ filter: () => [] }, { A: 1 }, { uB: () => ({}) }, { useState: (value) => [value, () => { }] });
  assert.deepEqual(Object.keys(run()), ['applications', 'component_gallery']);
  globalThis.venxer = { settingsPages: { venxer: 9 } };
  assert.deepEqual(Object.keys(run()), ['applications', 'venxer', 'component_gallery']);
  assert.equal(run().component_gallery(), true);
  delete globalThis.venxer;
});

test('settings page lists every plugin with a working checkbox and uses the app React', () => {
  const calls = [];
  const hooks = { states: [], effects: [] };
  const react = {
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
    useState: (initial) => [initial, () => hooks.states.push('set')],
    useEffect: (effect) => hooks.effects.push(effect),
  };
  let fakeSwitch;
  const plugins = new Map([
    ['one', { name: 'one', description: 'first' }],
    ['two', { name: 'two' }],
  ]);
  globalThis.venxer = {
    plugins,
    isEnabled: (name) => name === 'one',
    setEnabled: (name, enabled) => calls.push([name, enabled]),
    on: () => () => { },
    webpack: {
      findExport: (matches, accept) => {
        if (matches('x-switch-label')) return fakeSwitch;
        assert.equal(matches('createElement INTERNALS_DO_NOT_USE_OR_X'), true);
        assert.equal(matches('only createElement'), false);
        assert.equal(accept(react), true);
        assert.equal(accept({ createElement() { } }), false);
        return react;
      },
    },
  };
  delete require.cache[require.resolve('../src/settings.js')];
  require('../src/settings.js');
  const [tab] = globalThis.venxer.settingsTabs();
  assert.deepEqual({ type: tab.type, category: tab.category, label: tab.label }, { type: 'venxer', category: 'app_settings', label: 'Venxer' });
  assert.equal(globalThis.venxer.settingsTabs()[0], tab);
  assert.equal(tab.icon({ className: 'x' }).type, 'svg');
  const tree = globalThis.venxer.settingsPages.venxer();
  const inputs = [];
  const walk = (node) => {
    if (node?.type === 'input') inputs.push(node);
    node?.children?.forEach(walk);
  };
  walk(tree);
  assert.deepEqual(inputs.map((input) => [input.props['aria-label'], input.props.checked]), [['one', true], ['two', false]]);
  inputs[1].props.onChange({ target: { checked: true } });
  assert.deepEqual(calls, [['two', true]]);
  assert.equal(hooks.effects.length, 1);
  const Switch = { $$typeof: Symbol.for('react.memo') };
  fakeSwitch = Switch;
  delete require.cache[require.resolve('../src/settings.js')];
  require('../src/settings.js');
  const switches = [];
  const walkSwitch = (node) => {
    if (node?.type === Switch) switches.push(node.props);
    node?.children?.forEach(walkSwitch);
  };
  walkSwitch(globalThis.venxer.settingsPages.venxer());
  assert.deepEqual(switches.map((props) => [props.label, props.description, props.value]), [['one', 'first', true], ['two', undefined, false]]);
  switches[1].onChange(true);
  assert.deepEqual(calls.at(-1), ['two', true]);
  plugins.clear();
  const empty = globalThis.venxer.settingsPages.venxer();
  assert.match(JSON.stringify(empty), /No plugins installed/);
  delete globalThis.venxer;
});

test('keep-deleted patches hook both gateway delete handlers and fall through when the plugin is off', () => {
  const source = 'function h(e,t){a.A.handleMessageDelete({channelId:e.channel_id,id:e.id})}function k(e){m.A.handleMessageDeleteBulk({channelId:e.channel_id,ids:e.ids})}';
  const patches = require('../examples/keep-deleted.patch.cjs');
  const result = applyPatches(source, patches);
  assert.deepEqual(result.applied, ['delete-hook', 'delete-bulk-hook']);
  const calls = [];
  const stub = (name) => ({ A: new Proxy({}, { get: (_, method) => () => (calls.push(`${name}.${method}`), false) }) });
  const run = new Function('a', 'm', `${result.source};return [h,k]`)(stub('a'), stub('m'));
  delete globalThis.venxer;
  run[0]({ id: 1, channel_id: 2 });
  run[1]({ ids: [1], channel_id: 2 });
  assert.deepEqual(calls, ['a.handleMessageDelete', 'm.handleMessageDeleteBulk']);
  calls.length = 0;
  globalThis.venxer = { keepDeleted: (channel, ids) => (calls.push(`keep:${channel}:${ids}`), true) };
  run[0]({ id: 1, channel_id: 2 });
  run[1]({ ids: [3, 4], channel_id: 2 });
  delete globalThis.venxer;
  assert.deepEqual(calls, ['keep:2:1', 'keep:2:3,4']);
});

test('keep-deleted renders red text, hides the action bar and toggles per message through its menu', () => {
  const listeners = {};
  const appended = [];
  const makeEl = () => ({ style: {}, children: [], setAttribute() { }, append(child) { this.children.push(child); this.firstChild = this.children[0]; }, remove() { this.removed = true; }, focus() { }, get isConnected() { return appended.includes(this); } });
  const style = makeEl();
  const doc = {
    createElement: (tag) => (tag === 'style' ? style : makeEl()),
    head: { append: (el) => appended.push(el) },
    body: makeEl(),
    addEventListener: (type, fn) => (listeners[type] = fn),
    removeEventListener: () => { },
  };
  let plugin;
  const venxer = { definePlugin: (p) => (plugin = p) };
  new Function('venxer', 'document', readFileSync(new URL('../examples/keep-deleted.js', import.meta.url), 'utf8'))(venxer, doc);
  plugin.start();
  venxer.keepDeleted('c', [5]);
  assert.match(style.textContent, /\[data-message-id="5"\] \[class\*="markup"\]\{color:#f04747!important\}/);
  assert.match(style.textContent, /actionBarContainer"\]\{display:none!important\}/);
  let prevented = false;
  const target = { closest: () => ({ dataset: { messageId: '5' } }) };
  listeners.contextmenu({ target, clientX: 1, clientY: 2, preventDefault: () => (prevented = true), stopPropagation() { } });
  assert.ok(prevented);
  const [toggle, remove] = doc.body.children[0].children;
  toggle.onclick();
  assert.doesNotMatch(style.textContent, /color:#f04747/);
  remove.onclick();
  assert.match(style.textContent, /\[data-message-id="5"\]\{display:none!important\}/);
  prevented = false;
  listeners.contextmenu({ target: { closest: () => ({ dataset: { messageId: '9' } }) }, preventDefault: () => (prevented = true) });
  assert.equal(prevented, false);
  plugin.stop();
  assert.ok(style.removed);
});

test('installer closes Fluxer, installs, repairs and uninstalls, seeding default plugins only once', async () => {
  const resources = mkdtempSync(path.join(os.tmpdir(), 'venxer-setup-'));
  const pluginsDir = path.join(mkdtempSync(path.join(os.tmpdir(), 'venxer-appdata-')), 'plugins');
  writeFileSync(path.join(resources, 'app.asar'), 'asar');
  let kills = 0;
  const options = { kill: () => kills++, pluginsDir, settle: 0 };
  assert.equal(setup.isInstalled(resources), false);
  await setup.perform('install', resources, options);
  assert.equal(setup.isInstalled(resources), true);
  assert.ok(existsSync(path.join(resources, 'app', 'src', 'patcher.cjs')));
  assert.deepEqual(readdirSync(pluginsDir).sort(), ['keep-deleted.js', 'keep-deleted.patch.cjs']);
  rmSync(path.join(pluginsDir, 'keep-deleted.js'));
  rmSync(path.join(resources, 'app', 'src'), { recursive: true });
  await setup.perform('repair', resources, options);
  assert.ok(existsSync(path.join(resources, 'app', 'src', 'patcher.cjs')));
  assert.equal(existsSync(path.join(pluginsDir, 'keep-deleted.js')), false);
  await setup.perform('uninstall', resources, options);
  assert.equal(setup.isInstalled(resources), false);
  assert.equal(readFileSync(path.join(resources, 'app.asar'), 'utf8'), 'asar');
  assert.equal(kills, 3);
});