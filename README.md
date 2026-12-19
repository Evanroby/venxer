<h1 align="center"><img src="assets/banner.png" alt="Venxer" width="520"></h1>

Unofficial mod for the Fluxer desktop app. It loads custom JS and CSS plugins and can patch Fluxer's client code, in the spirit of Vencord. Windows only for now.

Not affiliated with Fluxer. Plugins run with full access to your Fluxer session, so only install plugins you trust.

## Install

1. Download `Venxer-Setup.exe` from the [releases](../../releases). Windows SmartScreen may warn because the exe is unsigned: More info, Run anyway.
2. Run it. A window opens, click Install. It closes Fluxer for you.
3. Start Fluxer. Plugins are listed in Settings, in the Venxer tab.

Fluxer updates replace its files and remove Venxer. Run the setup again and click Install.

If Fluxer is not in the usual place, click Browse in the window and pick its `resources` folder.

To remove Venxer, run the setup and click Uninstall. Fluxer is restored exactly as it was.

## Plugins

Drop files in `%APPDATA%\venxer\plugins` and restart Fluxer.

- `*.js` runs in the Fluxer window.
- `*.patch.cjs` rewrites Fluxer's source before it loads and runs in the main process with full system access, so treat it like an installed program.

Included by default: `keep-deleted`, which keeps deleted messages visible with red text. Right-click one to toggle the color or remove it.

```js
venxer.definePlugin({
	name: 'hello',
	description: 'Says hello.',
	css: 'body { outline: 1px solid red; }',
	start() {
		this.off = venxer.on('message', ({message}) => console.log(message.content));
	},
	stop() {
		this.off();
	},
});
```

Available in the window: `venxer.webpack.find / findByProps / waitFor / findExport`, `venxer.patch(target, method, {before, after})`, `venxer.on / emit`, `venxer.plugins`, `venxer.isEnabled / setEnabled`.

A patch file exports a list of `{name, find, match, replace}`. `find` is a cheap string check, `match` a string or RegExp, `replace` a string or function. Failures are logged in `venxer.log` next to the installed scripts. See `examples/`.

## Development

```
npm install
npm test
node install.cjs install "%LOCALAPPDATA%\fluxer_desktop\current\resources" --dev
```

`--dev` links Fluxer to the repo's `src` so edits apply on the next Fluxer start.

`npm run build` produces `dist/Venxer-Setup.exe`. It is a small native Windows app written in C# (`setup/Setup.cs`) and compiled with the .NET Framework compiler that ships with Windows, so it needs no Node, no PowerShell and opens no terminal. `src/` and the default plugins are embedded in the exe. For scripting, `Venxer-Setup.exe --cli <install|repair|uninstall> <resources folder>` runs without a window. Pushing a `v*` tag builds and publishes the exe through GitHub Actions.

## Branding

`assets/logo.png` is the app logo (also embedded as the exe icon, the setup window icon and the Venxer tab icon in Fluxer), `assets/banner.png` is the banner. `assets/social-preview.png` is sized for GitHub: upload it in the repository Settings, under Social preview. The copies used by the setup (`setup/logo.png`, `setup/venxer.ico`) and by the Fluxer settings page (embedded in `src/settings.js`) are generated from these two images.

## License

MIT
