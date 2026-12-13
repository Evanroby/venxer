venxer.definePlugin({
  name: 'log-messages',
  description: 'Logs every incoming message to the console.',
  start() {
    this.off = venxer.on('message', ({ message }) => {
      if (message?.author) console.log('[log-messages]', message.author.username, message.content);
    });
  },
  stop() {
    this.off();
  },
});