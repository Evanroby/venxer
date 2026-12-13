if (location.protocol === 'fluxer-app:') {
	const fs = require('node:fs');
	const path = require('node:path');
	const { ipcRenderer, webFrame } = require('electron');
	const run = (code, name) => webFrame.executeJavaScript(code).catch((error) => console.error(`[venxer] ${name} failed`, error));

	for (const file of ['renderer.js', 'settings.js']) run(fs.readFileSync(path.join(__dirname, file), 'utf8'), file);
	const dir = ipcRenderer.sendSync('venxer:plugins-dir');
	for (const file of (fs.existsSync(dir) ? fs.readdirSync(dir) : []).filter((name) => name.endsWith('.js')).sort()) {
		run(fs.readFileSync(path.join(dir, file), 'utf8'), file);
	}
}