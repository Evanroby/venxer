const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const sea = require('node:sea');
const {install, uninstall} = require('./install.cjs');

const fluxerRoot = path.join(process.env.LOCALAPPDATA ?? '', 'fluxer_desktop');
const defaultResources = path.join(fluxerRoot, 'current', 'resources');
const defaultPlugins = ['keep-deleted.js', 'keep-deleted.patch.cjs'];

const isInstalled = (resources) => fs.existsSync(path.join(resources, '_app.asar')) && !fs.existsSync(path.join(resources, 'app.asar'));

function killFluxer() {
	execFileSync('powershell', ['-NoProfile', '-Command', "Get-Process | Where-Object { $_.Path -like ($env:VENXER_ROOT + '\\*') } | Stop-Process -Force"], {
		env: {...process.env, VENXER_ROOT: fluxerRoot},
	});
}

function extractAssets() {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'venxer-'));
	for (const key of JSON.parse(sea.getAsset('manifest.json', 'utf8'))) {
		const file = path.join(dir, key);
		fs.mkdirSync(path.dirname(file), {recursive: true});
		fs.writeFileSync(file, Buffer.from(sea.getAsset(key)));
	}
	return {src: path.join(dir, 'src'), plugins: path.join(dir, 'plugins'), dir};
}

function seedPlugins(pluginsDir, from) {
	if (fs.existsSync(pluginsDir)) return;
	fs.mkdirSync(pluginsDir, {recursive: true});
	for (const name of defaultPlugins) fs.copyFileSync(path.join(from, name), path.join(pluginsDir, name));
}

async function withRetry(action) {
	for (let attempt = 1; ; attempt++) {
		try {
			return action();
		} catch (error) {
			if (attempt === 6 || !['EBUSY', 'EPERM'].includes(error.code)) throw error;
			await new Promise((resolve) => setTimeout(resolve, 500));
		}
	}
}

async function perform(command, resources, {kill = killFluxer, assets = {src: path.join(__dirname, 'src'), plugins: path.join(__dirname, 'examples')}, pluginsDir, settle = 1000} = {}) {
	kill();
	await new Promise((resolve) => setTimeout(resolve, settle));
	if (command === 'uninstall') return withRetry(() => uninstall(resources));
	await withRetry(() => install(resources, {source: assets.src}));
	seedPlugins(pluginsDir, assets.plugins);
}

async function main() {
	const readline = require('node:readline/promises');
	const rl = readline.createInterface({input: process.stdin, output: process.stdout});
	const assets = sea.isSea() ? extractAssets() : undefined;
	try {
		let resources = defaultResources;
		if (!fs.existsSync(resources)) {
			resources = (await rl.question('Fluxer was not found. Path to its "resources" folder: ')).trim().replace(/^"|"$/g, '');
		}
		console.log(`\nVenxer installer\nFluxer: ${resources}\nStatus: ${isInstalled(resources) ? 'installed' : 'not installed'}\n`);
		console.log('1) Install\n2) Repair (after a Fluxer update)\n3) Uninstall\n');
		const command = {1: 'install', 2: 'repair', 3: 'uninstall'}[(await rl.question('Choose 1, 2 or 3: ')).trim()];
		if (!command) return console.log('Nothing done.');
		console.log('Closing Fluxer...');
		await perform(command, resources, {assets, pluginsDir: path.join(process.env.APPDATA, 'venxer', 'plugins')});
		console.log(`Done. ${command === 'uninstall' ? 'Fluxer is back to normal.' : 'Start Fluxer, Venxer is in Settings.'}`);
	} catch (error) {
		console.error(`Failed: ${error.message}`);
	} finally {
		if (assets) fs.rmSync(assets.dir, {recursive: true, force: true});
		await rl.question('\nPress Enter to close.');
		rl.close();
	}
}

module.exports = {isInstalled, perform};

if (sea.isSea() || require.main === module) main();
