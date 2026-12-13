import { cpSync, existsSync, lstatSync, mkdirSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const source = path.join(path.dirname(fileURLToPath(import.meta.url)), 'src');

function dropLink(file) {
	if (lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink()) unlinkSync(file);
}

export function install(resources, { dev = false } = {}) {
	const asar = path.join(resources, 'app.asar');
	const backup = path.join(resources, '_app.asar');
	const app = path.join(resources, 'app');
	const installed = existsSync(backup) && !existsSync(asar);
	if (!installed) {
		if (!existsSync(asar)) throw new Error(`no app.asar in ${resources}`);
		rmSync(backup, { force: true });
		dropLink(`${backup}.unpacked`);
		renameSync(asar, backup);
		if (existsSync(`${asar}.unpacked`)) symlinkSync(`${asar}.unpacked`, `${backup}.unpacked`, 'junction');
	}
	dropLink(path.join(app, 'src'));
	rmSync(app, { recursive: true, force: true });
	mkdirSync(app);
	if (dev) symlinkSync(source, path.join(app, 'src'), 'junction');
	else cpSync(source, path.join(app, 'src'), { recursive: true });
	writeFileSync(path.join(app, 'package.json'), JSON.stringify({ name: 'fluxermod', main: 'src/patcher.cjs' }));
}

export function uninstall(resources) {
	const backup = path.join(resources, '_app.asar');
	const app = path.join(resources, 'app');
	if (!existsSync(backup)) throw new Error('not installed');
	renameSync(backup, path.join(resources, 'app.asar'));
	dropLink(`${backup}.unpacked`);
	dropLink(path.join(app, 'src'));
	rmSync(app, { recursive: true, force: true });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const [command, resources, flag] = process.argv.slice(2);
	const action = { install, uninstall }[command];
	if (action) action(resources, { dev: flag === '--dev' });
	else console.error('usage: node install.mjs <install|uninstall> <resources dir> [--dev]');
}