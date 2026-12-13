module.exports = [
  {
    name: 'settings-tab',
    find: '.category,label:',
    match: /(\.map\((\w+)=>\(\{type:\2\.type,category:\2\.category,label:[^]*?,icon:\2\.icon,iconWeight:\2\.iconWeight\}\)\))/,
    replace: '$1.concat(globalThis.venxer?.settingsTabs?.()??[])',
  },
  {
    name: 'settings-page',
    find: ',component_gallery:',
    match: /,component_gallery:/,
    replace: ',...(globalThis.venxer?.settingsPages??{}),component_gallery:',
  },
];