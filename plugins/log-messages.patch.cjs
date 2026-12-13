module.exports = [
  {
    name: 'message-event',
    find: '.handleIncomingMessage({channelId:',
    match: /(\w+)\.(\w+)\.handleIncomingMessage\(\{channelId:(\w+)\.channel_id,message:\3\}\)/,
    replace:
      '(globalThis.fluxermod?.emit("message",{channelId:$3.channel_id,message:$3}),$1.$2.handleIncomingMessage({channelId:$3.channel_id,message:$3}))',
  },
];