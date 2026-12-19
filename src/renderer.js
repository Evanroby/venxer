(() => {
	const registry = new Map();
	const listeners = new Map();
	const styles = new Map();
	const storageKey = 'venxer:disabled';

	const readDisabled = () => {
		try {
			return new Set(JSON.parse(localStorage.getItem(storageKey) ?? '[]'));
		} catch {
			return new Set();
		}
	};
	const disabled = readDisabled();
	const saveDisabled = () => {
		try {
			localStorage.setItem(storageKey, JSON.stringify([...disabled]));
		} catch { }
	};

	const mount = (name, style) => {
		const append = () => styles.get(name) === style && document.documentElement.append(style);
		if (document.documentElement) append();
		else document.addEventListener('DOMContentLoaded', append, { once: true });
	};

	let wreq;
	const getRequire = () => {
		if (wreq) return wreq;
		const key = Object.keys(window).find((name) => /^(webpack|rspack)Chunk/.test(name));
		if (key) {
			window[key].push([
				[Symbol('venxer')],
				{},
				(require) => {
					wreq = require;
				},
			]);
		}
		return wreq;
	};

	const webpack = {
		require: getRequire,
		ids(pattern) {
			const factories = getRequire()?.m ?? {};
			const matches = typeof pattern === 'function' ? pattern : pattern instanceof RegExp ? (source) => pattern.test(source) : (source) => source.includes(pattern);
			return Object.keys(factories).filter((id) => matches(String(factories[id])));
		},
		find(pattern) {
			const require = getRequire();
			return webpack.ids(pattern).map((id) => require(id));
		},
		findExport(matches, accept) {
			const require = getRequire();
			for (const id of webpack.ids(matches)) {
				let exports;
				try {
					exports = require(id);
				} catch {
					continue;
				}
				const found = [exports, ...Object.values(exports)].find(accept);
				if (found) return found;
			}
		},
		findByProps(...props) {
			return webpack.findExport(
				(source) => props.every((prop) => source.includes(prop)),
				(value) => props.every((prop) => typeof value?.[prop] === 'function'),
			);
		},
		waitFor(...props) {
			return new Promise((resolve, reject) => {
				const deadline = Date.now() + 30000;
				const poll = () => {
					const found = webpack.findByProps(...props);
					if (found) resolve(found);
					else if (Date.now() > deadline) reject(new Error(`venxer: ${props.join(', ')} not found after 30s`));
					else setTimeout(poll, 250);
				};
				poll();
			});
		},
	};

	const patch = (target, method, { before, after } = {}) => {
		const original = target[method];
		if (typeof original !== 'function') throw new Error(`${method} is not a function`);
		const define = (value) => Object.defineProperty(target, method, { configurable: true, writable: true, value });
		define(function (...args) {
			before?.call(this, args);
			const result = original.apply(this, args);
			after?.call(this, args, result);
			return result;
		});
		return () => define(original);
	};

	const activate = (plugin) => {
		try {
			plugin.start?.();
		} catch (error) {
			console.error(`[venxer] ${plugin.name} failed to start`, error);
		}
		if (plugin.css) {
			const style = document.createElement('style');
			style.dataset.venxer = plugin.name;
			style.textContent = plugin.css;
			styles.set(plugin.name, style);
			mount(plugin.name, style);
		}
	};

	const deactivate = (plugin) => {
		try {
			plugin.stop?.();
		} catch (error) {
			console.error(`[venxer] ${plugin.name} failed to stop`, error);
		}
		styles.get(plugin.name)?.remove();
		styles.delete(plugin.name);
	};

	const venxer = {
		plugins: registry,
		webpack,
		patch,
		on(event, listener) {
			if (!listeners.has(event)) listeners.set(event, new Set());
			listeners.get(event).add(listener);
			return () => listeners.get(event).delete(listener);
		},
		emit(event, payload) {
			for (const listener of listeners.get(event) ?? []) {
				try {
					listener(payload);
				} catch (error) {
					console.error(`[venxer] ${event} listener failed`, error);
				}
			}
		},
		isEnabled: (name) => !disabled.has(name),
		setEnabled(name, enabled) {
			const plugin = registry.get(name);
			if (!plugin || enabled === !disabled.has(name)) return;
			if (enabled) disabled.delete(name);
			else disabled.add(name);
			saveDisabled();
			if (enabled) activate(plugin);
			else deactivate(plugin);
			venxer.emit('plugins-changed');
		},
		definePlugin(plugin) {
			if (!plugin?.name) throw new Error('plugin needs a name');
			if (registry.has(plugin.name)) throw new Error(`duplicate plugin ${plugin.name}`);
			registry.set(plugin.name, plugin);
			if (!disabled.has(plugin.name)) activate(plugin);
			venxer.emit('plugins-changed');
		},
	};

	if (typeof window !== 'undefined') window.venxer = venxer;
	if (typeof module !== 'undefined') module.exports = venxer;
})();
