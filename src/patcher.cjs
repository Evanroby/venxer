const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { app, ipcMain } = require('electron');

const logFile = path.join(__dirname, 'fluxermod.log');
const log = (...parts) => fs.appendFileSync(logFile, `${new Date().toISOString()} ${parts.join(' ')}\n`);

process.on('uncaughtExceptionMonitor', (error) => log('uncaughtException', error?.stack ?? error));
process.on('unhandledRejection', (error) => log('unhandledRejection', error?.stack ?? error));
process.on('exit', (code) => log('exit', code));
log('patcher start', process.resourcesPath);

const asar = path.join(process.resourcesPath, '_app.asar');
const pkg = require(path.join(asar, 'package.json'));
const preload = path.join(__dirname, 'preload.cjs');

app.setAppPath(asar);
app.name = pkg.productName ?? pkg.name;
app.setVersion?.(pkg.version);
app.setPath('userData', path.join(app.getPath('appData'), app.name));
const pluginsDir = path.join(app.getPath('appData'), 'fluxermod', 'plugins');
fs.mkdirSync(pluginsDir, { recursive: true });
ipcMain.on('fluxermod:plugins-dir', (event) => {
	event.returnValue = pluginsDir;
});
app.on('session-created', (session) => {
	log('session-created');
	session.registerPreloadScript({ type: 'frame', filePath: preload });
});
log('app path set', app.getAppPath(), 'name', app.name, 'version', app.getVersion(), 'userData', app.getPath('userData'));

import(pathToFileURL(path.join(asar, pkg.main)).href).then(
	() => log('original main imported'),
	(error) => log('import failed', error?.stack ?? error),
);