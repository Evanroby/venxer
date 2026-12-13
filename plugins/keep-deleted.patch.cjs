module.exports = [
  {
    name: 'delete-hook',
    find: '.handleMessageDelete({channelId:',
    match: /(\w+)\.(\w+)\.handleMessageDelete\(\{channelId:(\w+)\.channel_id,id:\3\.id\}\)/,
    replace: '(globalThis.venxer?.keepDeleted?.($3.channel_id,[$3.id])||$1.$2.handleMessageDelete({channelId:$3.channel_id,id:$3.id}))',
  },
  {
    name: 'delete-bulk-hook',
    find: '.handleMessageDeleteBulk({channelId:',
    match: /(\w+)\.(\w+)\.handleMessageDeleteBulk\(\{channelId:(\w+)\.channel_id,ids:\3\.ids\}\)/,
    replace: '(globalThis.venxer?.keepDeleted?.($3.channel_id,$3.ids)||$1.$2.handleMessageDeleteBulk({channelId:$3.channel_id,ids:$3.ids}))',
  },
];