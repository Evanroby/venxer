const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const out = path.join(root, 'dist');
const exe = path.join(out, process.platform === 'win32' ? 'Venxer-Setup.exe' : 'Venxer-Setup');
const assets = {};
for (const name of fs.readdirSync(path.join(root, 'src'))) {
	if (name.endsWith('.js') || name.endsWith('.cjs')) assets[`src/${name}`] = path.join(root, 'src', name);
}
for (const name of ['keep-deleted.js', 'keep-deleted.patch.cjs']) assets[`plugins/${name}`] = path.join(root, 'examples', name);
fs.mkdirSync(out, { recursive: true });
const manifest = path.join(out, 'manifest.json');
fs.writeFileSync(manifest, JSON.stringify(Object.keys(assets)));
const bundle = path.join(out, 'installer.cjs');
require('esbuild').buildSync({ entryPoints: [path.join(root, 'installer.cjs')], bundle: true, platform: 'node', outfile: bundle, logLevel: 'warning' });
const config = path.join(out, 'sea-config.json');
fs.writeFileSync(config, JSON.stringify({ main: bundle, output: path.join(out, 'sea.blob'), disableExperimentalSEAWarning: true, assets: { 'manifest.json': manifest, ...assets } }));
execFileSync(process.execPath, ['--experimental-sea-config', config], { stdio: 'inherit' });
fs.copyFileSync(process.execPath, exe);
require('postject')
	.inject(exe, 'NODE_SEA_BLOB', fs.readFileSync(path.join(out, 'sea.blob')), {
		sentinelFuse: 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2',
		machoSegmentName: process.platform === 'darwin' ? 'NODE_SEA' : undefined,
	})
	.then(() => console.log(`built ${exe}`));