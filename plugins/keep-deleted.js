venxer.definePlugin({
  name: 'keep-deleted',
  description: 'Deleted messages stay visible with red text. Right-click one to toggle the color or remove it. Needs keep-deleted.patch.cjs.',
  start() {
    const deleted = new Set();
    const plain = new Set();
    const hidden = new Set();
    const style = document.createElement('style');
    const article = (id) => `[role="article"][data-message-id="${id}"]`;
    const rule = (ids, selector, body) => (ids.size ? `${[...ids].map(selector).join(',')}{${body}}` : '');
    const render = () => {
      if (!style.isConnected) document.head.append(style);
      style.textContent = [
        rule(new Set([...deleted].filter((id) => !plain.has(id))), (id) => `${article(id)} [class*="markup"]`, 'color:#f04747!important'),
        rule(deleted, (id) => `${article(id)} [class*="actionBarContainer"]`, 'display:none!important'),
        rule(hidden, (id) => `[data-message-id="${id}"]`, 'display:none!important'),
      ].join('');
    };
    let menu;
    const closeMenu = () => {
      menu?.remove();
      menu = undefined;
    };
    const openMenu = (id, x, y) => {
      closeMenu();
      menu = document.createElement('div');
      menu.setAttribute('role', 'menu');
      menu.style.cssText = `position:fixed;left:${x}px;top:${y}px;z-index:99999;padding:6px;border-radius:6px;background:#111214;box-shadow:0 8px 16px rgba(0,0,0,.4);display:flex;flex-direction:column;min-width:180px`;
      const item = (label, action, color = '#dbdee1') => {
        const button = document.createElement('button');
        button.setAttribute('role', 'menuitem');
        button.textContent = label;
        button.style.cssText = `all:unset;cursor:pointer;padding:6px 8px;border-radius:4px;color:${color};font-size:14px`;
        button.onmouseenter = button.onfocus = () => (button.style.background = '#35373c');
        button.onmouseleave = button.onblur = () => (button.style.background = '');
        button.onclick = () => {
          action();
          render();
          closeMenu();
        };
        menu.append(button);
      };
      item(plain.has(id) ? 'Highlight in red' : 'Remove highlight', () => (plain.has(id) ? plain.delete(id) : plain.add(id)));
      item('Remove message', () => hidden.add(id), '#f04747');
      document.body.append(menu);
      menu.firstChild.focus();
    };
    const onContextMenu = (event) => {
      const id = event.target.closest?.('[role="article"][data-message-id]')?.dataset.messageId;
      if (!deleted.has(id)) return closeMenu();
      event.preventDefault();
      event.stopPropagation();
      openMenu(id, event.clientX, event.clientY);
    };
    const onDismiss = (event) => {
      if (event.type === 'keydown' ? event.key === 'Escape' : !menu?.contains(event.target)) closeMenu();
    };
    document.addEventListener('contextmenu', onContextMenu, true);
    document.addEventListener('mousedown', onDismiss, true);
    document.addEventListener('keydown', onDismiss, true);
    venxer.keepDeleted = (channelId, ids) => {
      for (const id of ids) deleted.add(String(id));
      render();
      return true;
    };
    this.cleanup = () => {
      delete venxer.keepDeleted;
      document.removeEventListener('contextmenu', onContextMenu, true);
      document.removeEventListener('mousedown', onDismiss, true);
      document.removeEventListener('keydown', onDismiss, true);
      closeMenu();
      style.remove();
    };
  },
  stop() {
    this.cleanup();
  },
});