(() => {
	const registry = new Map();
	const listeners = new Map();

	const mount = (style) => {
		if (document.documentElement) document.documentElement.append(style);
		else document.addEventListener('DOMContentLoaded', () => document.documentElement.append(style), { once: true });
	};

	let wreq;
	const getRequire = () => {
		if (wreq) return wreq;
		const key = Object.keys(window).find((name) => /^(webpack|rspack)Chunk/.test(name));
		if (key) {
			window[key].push([
				[Symbol('fluxermod')],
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
		findByProps(...props) {
			const require = getRequire();
			for (const id of webpack.ids((source) => props.every((prop) => source.includes(prop)))) {
				let exports;
				try {
					exports = require(id);
				} catch {
					continue;
				}
				const found = [exports, ...Object.values(exports)].find((value) => props.every((prop) => typeof value?.[prop] === 'function'));
				if (found) return found;
			}
		},
		waitFor(...props) {
			return new Promise((resolve, reject) => {
				const deadline = Date.now() + 30000;
				const poll = () => {
					const found = webpack.findByProps(...props);
					if (found) resolve(found);
					else if (Date.now() > deadline) reject(new Error(`fluxermod: ${props.join(', ')} not found after 30s`));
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

	const fluxermod = {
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
					console.error(`[fluxermod] ${event} listener failed`, error);
				}
			}
		},
		definePlugin(plugin) {
			if (!plugin?.name) throw new Error('plugin needs a name');
			if (registry.has(plugin.name)) throw new Error(`duplicate plugin ${plugin.name}`);
			registry.set(plugin.name, plugin);
			plugin.start?.();
			if (plugin.css) {
				const style = document.createElement('style');
				style.dataset.fluxermod = plugin.name;
				style.textContent = plugin.css;
				mount(style);
			}
		},
	};

	if (typeof window !== 'undefined') window.fluxermod = fluxermod;
	if (typeof module !== 'undefined') module.exports = fluxermod;
})();