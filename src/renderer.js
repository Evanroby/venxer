(() => {
	const registry = new Map();

	const mount = (style) => {
		if (document.documentElement) document.documentElement.append(style);
		else document.addEventListener('DOMContentLoaded', () => document.documentElement.append(style), { once: true });
	};

	const fluxermod = {
		plugins: registry,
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