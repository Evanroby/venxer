const { execFileSync, spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const sea = require('node:sea');
const { install, uninstall } = require('./install.cjs');

const fluxerRoot = path.join(process.env.LOCALAPPDATA ?? '', 'fluxer_desktop');
const defaultResources = path.join(fluxerRoot, 'current', 'resources');
const defaultPlugins = ['keep-deleted.js', 'keep-deleted.patch.cjs'];

const isInstalled = (resources) => fs.existsSync(path.join(resources, '_app.asar')) && !fs.existsSync(path.join(resources, 'app.asar'));

function killFluxer() {
	execFileSync('powershell', ['-NoProfile', '-Command', "Get-Process | Where-Object { $_.Path -like ($env:VENXER_ROOT + '\\*') } | Stop-Process -Force"], {
		env: { ...process.env, VENXER_ROOT: fluxerRoot },
		windowsHide: true,
	});
}

function extractAssets() {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'venxer-'));
	for (const key of JSON.parse(sea.getAsset('manifest.json', 'utf8'))) {
		const file = path.join(dir, key);
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, Buffer.from(sea.getAsset(key)));
	}
	return { src: path.join(dir, 'src'), plugins: path.join(dir, 'plugins'), dir };
}

function seedPlugins(pluginsDir, from) {
	if (fs.existsSync(pluginsDir)) return;
	fs.mkdirSync(pluginsDir, { recursive: true });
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

async function perform(command, resources, { kill = killFluxer, assets = { src: path.join(__dirname, 'src'), plugins: path.join(__dirname, 'examples') }, pluginsDir, settle = 1000 } = {}) {
	kill();
	await new Promise((resolve) => setTimeout(resolve, settle));
	if (command === 'uninstall') return withRetry(() => uninstall(resources));
	await withRetry(() => install(resources, { source: assets.src }));
	seedPlugins(pluginsDir, assets.plugins);
}

const say = (text) => process.stdout.write(`${text}\n`);

// Runs one action without any prompt and reports progress on stdout. The window launches this.
async function cli(command, resources) {
	const assets = sea.isSea() ? extractAssets() : undefined;
	try {
		if (!['install', 'repair', 'uninstall'].includes(command)) throw new Error(`unknown command "${command}"`);
		if (!resources || !fs.existsSync(resources)) throw new Error('Fluxer resources folder not found');
		say('Closing Fluxer...');
		await perform(command, resources, { assets, pluginsDir: path.join(process.env.APPDATA, 'venxer', 'plugins') });
		say(command === 'uninstall' ? 'Fluxer is back to normal.' : 'Venxer installed.');
	} catch (error) {
		process.stderr.write(`Failed: ${error.message}\n`);
		process.exitCode = 1;
	} finally {
		if (assets) fs.rmSync(assets.dir, { recursive: true, force: true });
	}
}

// Opens the installer window (a PowerShell WinForms script) and waits until it is closed.
function openWindow() {
	const script = sea.isSea() ? sea.getAsset('ui/installer.ps1', 'utf8') : fs.readFileSync(path.join(__dirname, 'ui', 'installer.ps1'), 'utf8');
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'venxer-ui-'));
	const file = path.join(dir, 'installer.ps1');
	fs.writeFileSync(file, script);
	const prefix = sea.isSea() ? '' : `"${__filename}"`;
	const child = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-STA', '-File', file, '-Exe', process.execPath, '-Prefix', prefix, '-Resources', defaultResources], {
		windowsHide: true,
		stdio: ['ignore', 'ignore', 'pipe'],
	});
	let errors = '';
	child.stderr.on('data', (chunk) => (errors += chunk));
	child.on('error', (error) => (errors += error.message));
	child.on('close', () => {
		fs.rmSync(dir, { recursive: true, force: true });
		if (errors.trim()) fs.writeFileSync(path.join(os.tmpdir(), 'venxer-setup-error.log'), errors);
	});
}

function main() {
	const at = process.argv.indexOf('--cli');
	if (at === -1) return openWindow();
	return cli(process.argv[at + 1], process.argv[at + 2]);
}

module.exports = { isInstalled, perform };

if (sea.isSea() || require.main === module) main();
