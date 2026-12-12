if (location.protocol === 'fluxer-app:') {
	const fs = require('node:fs');
	const path = require('node:path');
	const { ipcRenderer, webFrame } = require('electron');
	const run = (code, name) => webFrame.executeJavaScript(code).catch((error) => console.error(`[fluxermod] ${name} failed`, error));

	run(fs.readFileSync(path.join(__dirname, 'renderer.js'), 'utf8'), 'renderer');
	const dir = ipcRenderer.sendSync('fluxermod:plugins-dir');
	for (const file of fs.readdirSync(dir).filter((name) => name.endsWith('.js')).sort()) {
		run(fs.readFileSync(path.join(dir, file), 'utf8'), file);
	}
}