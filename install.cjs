const { cpSync, existsSync, lstatSync, mkdirSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } = require('node:fs');
const path = require('node:path');

const defaultSource = path.join(__dirname, 'src');

function dropLink(file) {
	if (lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink()) unlinkSync(file);
}

function install(resources, { dev = false, source = defaultSource } = {}) {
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
	writeFileSync(path.join(app, 'package.json'), JSON.stringify({ name: 'venxer', main: 'src/patcher.cjs' }));
}

function uninstall(resources) {
	const backup = path.join(resources, '_app.asar');
	const app = path.join(resources, 'app');
	if (!existsSync(backup)) throw new Error('not installed');
	renameSync(backup, path.join(resources, 'app.asar'));
	dropLink(`${backup}.unpacked`);
	dropLink(path.join(app, 'src'));
	rmSync(app, { recursive: true, force: true });
}

module.exports = { install, uninstall };

if (require.main === module) {
	const [command, resources, flag] = process.argv.slice(2);
	const action = { install, uninstall }[command];
	if (action) action(resources, { dev: flag === '--dev' });
	else console.error('usage: node install.cjs <install|uninstall> <resources dir> [--dev]');
}
