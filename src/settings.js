(() => {
  const iconPath =
    'M128 24a104 104 0 1 0 104 104A104.11 104.11 0 0 0 128 24Zm40 112h-32v32a8 8 0 0 1-16 0v-32H88a8 8 0 0 1 0-16h32V88a8 8 0 0 1 16 0v32h32a8 8 0 0 1 0 16Z';
  const rowStyle = {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
    padding: '12px 0',
    borderBottom: '1px solid rgba(128, 128, 128, 0.25)',
  };

  let react;
  const getReact = () =>
  (react ??= venxer.webpack.findExport(
    (source) => source.includes('createElement') && source.includes('INTERNALS_DO_NOT_USE_OR'),
    (value) => typeof value?.createElement === 'function' && typeof value?.useState === 'function',
  ));

  let fluxerSwitch;
  const getSwitch = () =>
  (fluxerSwitch ??= venxer.webpack.findExport(
    (source) => source.includes('-switch-label'),
    (value) => value?.$$typeof,
  ) ?? null);

  const Icon = ({ className, size = 20 }) => {
    const h = getReact().createElement;
    return h('svg', { className, width: size, height: size, viewBox: '0 0 256 256', fill: 'currentColor' }, h('path', { d: iconPath }));
  };

  const PluginsPage = () => {
    const { createElement: h, useEffect, useState } = getReact();
    const [, rerender] = useState(0);
    useEffect(() => venxer.on('plugins-changed', () => rerender((count) => count + 1)), []);
    const Switch = getSwitch();
    const rows = [...venxer.plugins.values()].map((plugin) => {
      const toggle = (value) => venxer.setEnabled(plugin.name, value);
      const value = venxer.isEnabled(plugin.name);
      if (Switch) {
        return h('div', { key: plugin.name, style: { padding: '12px 0', borderBottom: rowStyle.borderBottom } }, h(Switch, { label: plugin.name, description: plugin.description, value, onChange: toggle }));
      }
      return h(
        'label',
        { key: plugin.name, style: rowStyle },
        h(
          'div',
          null,
          h('div', { style: { fontWeight: 600 } }, plugin.name),
          plugin.description && h('div', { style: { opacity: 0.7, fontSize: '0.9em' } }, plugin.description),
        ),
        h('input', { type: 'checkbox', 'aria-label': plugin.name, checked: value, onChange: (event) => toggle(event.target.checked) }),
      );
    });
    return h('div', null, rows.length > 0 ? rows : h('div', { style: { opacity: 0.7 } }, 'No plugins installed. Add them to the plugins folder and restart Fluxer.'));
  };

  const tab = { type: 'venxer', category: 'app_settings', label: 'Venxer', icon: Icon };
  venxer.settingsTabs = () => [tab];
  venxer.settingsPages = { venxer: PluginsPage };
})();