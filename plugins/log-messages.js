fluxermod.definePlugin({
  name: 'log-messages',
  start() {
    fluxermod.on('message', ({ message }) => {
      if (message?.author) console.log('[log-messages]', message.author.username, message.content);
    });
  },
});