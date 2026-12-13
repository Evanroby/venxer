import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {install, uninstall} from '../install.mjs';

const require = createRequire(import.meta.url);

test('plugin registry rejects nameless and duplicate plugins', () => {
	const {definePlugin, plugins} = require('../src/renderer.js');
	definePlugin({name: 'a'});
	assert.ok(plugins.has('a'));
	assert.throws(() => definePlugin({name: 'a'}), /duplicate/);
	assert.throws(() => definePlugin({}), /name/);
});

test('plugin start runs once', () => {
	const {definePlugin} = require('../src/renderer.js');
	let starts = 0;
	definePlugin({name: 'b', start: () => starts++});
	assert.equal(starts, 1);
});

test('install and uninstall round trip', () => {
	const resources = mkdtempSync(path.join(os.tmpdir(), 'fluxermod-'));
	writeFileSync(path.join(resources, 'app.asar'), 'x');
	install(resources);
	assert.ok(existsSync(path.join(resources, '_app.asar')));
	assert.ok(existsSync(path.join(resources, 'app', 'src', 'patcher.cjs')));
	install(resources);
	assert.ok(existsSync(path.join(resources, 'app', 'src', 'patcher.cjs')));
	uninstall(resources);
	assert.ok(existsSync(path.join(resources, 'app.asar')));
	assert.ok(!existsSync(path.join(resources, 'app')));
});

test('shipped scripts parse', () => {
	for (const file of ['patcher.cjs', 'preload.cjs', 'renderer.js']) {
		execFileSync(process.execPath, ['--check', path.join(import.meta.dirname, '..', 'src', file)]);
	}
});

test('install replaces a stale backup left by a failed uninstall', () => {
	const resources = mkdtempSync(path.join(os.tmpdir(), 'fluxermod-'));
	writeFileSync(path.join(resources, 'app.asar'), 'new');
	writeFileSync(path.join(resources, '_app.asar'), 'stale');
	install(resources);
	assert.equal(readFileSync(path.join(resources, '_app.asar'), 'utf8'), 'new');
});
