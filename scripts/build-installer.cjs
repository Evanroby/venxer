const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

if (process.platform !== 'win32') throw new Error('Venxer-Setup.exe is built on Windows, with the .NET Framework compiler that ships with it');

const root = path.join(__dirname, '..');
const out = path.join(root, 'dist');
const exe = path.join(out, 'Venxer-Setup.exe');
const csc = path.join(process.env.WINDIR ?? 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
if (!fs.existsSync(csc)) throw new Error(`C# compiler not found: ${csc}`);

// Everything the app installs is compiled into the exe as an embedded resource.
const assets = {};
for (const name of fs.readdirSync(path.join(root, 'src'))) {
	if (name.endsWith('.js') || name.endsWith('.cjs')) assets[`src/${name}`] = path.join(root, 'src', name);
}
for (const name of ['keep-deleted.js', 'keep-deleted.patch.cjs']) assets[`plugins/${name}`] = path.join(root, 'examples', name);
assets['ui/logo.png'] = path.join(root, 'setup', 'logo.png');
assets['ui/venxer.ico'] = path.join(root, 'setup', 'venxer.ico');

fs.mkdirSync(out, { recursive: true });
try {
	fs.rmSync(exe, { force: true });
} catch {
	console.error(`Cannot replace ${exe}: it is still running or being scanned. Close Venxer-Setup (Task Manager, or Get-Process Venxer-Setup | Stop-Process -Force), wait a few seconds and build again.`);
	process.exit(1);
}
const options = [
	'/nologo',
	'/target:winexe',
	'/platform:x64',
	'/optimize+',
	`/out:${exe}`,
	`/win32manifest:${path.join(root, 'setup', 'app.manifest')}`,
	`/win32icon:${path.join(root, 'setup', 'venxer.ico')}`,
	'/reference:System.Windows.Forms.dll',
	'/reference:System.Drawing.dll',
	...Object.entries(assets).map(([name, file]) => `/resource:${file},${name}`),
	path.join(root, 'setup', 'Setup.cs'),
];
// A response file avoids quoting trouble with spaces in the folder names.
const response = path.join(out, 'csc.rsp');
fs.writeFileSync(response, options.map((option) => `"${option}"`).join('\r\n'));
try {
	execFileSync(csc, [`@${response}`], { stdio: 'inherit' });
} catch {
	process.exit(1);
}
console.log(`built ${exe}`);
