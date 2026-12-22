// The room's chat, as a game draws it: chat.say(text, channel) sends this player's line, on("chat") hears each.
// With a room server the lines go to everyone in the room; alone, a player hears their own.
export function createChat(engine) {
  let n = 0
  const hear = (l) => engine.emit('chat', { id: l.id ?? ++n, by: l.by ?? null, name: l.name || '', text: String(l.text ?? ''), time: l.time || Date.now(), channel: l.channel || '', now: true })
  const said = [] // when, of late: a line a second or so
  const api = {
    channels: {},
    async say(text, channel = '') {
      const line = String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, 500)
      if (!line) return 'empty'
      const c = api.channels[channel]
      if (channel && (c === false || c?.post === false)) return 'reads only'
      const now = Date.now(), slow = (c?.slow || 0) * 1000
      while (said.length && now - said[0] > 10000) said.shift()
      if (said.length >= 10 || (slow && now - (said.at(-1) || 0) < slow)) return 'slow down'
      said.push(now)
      const l = { by: engine.me, name: engine.me.name, text: line, channel }
      hear(l)
      engine.net?.say?.({ text: line, channel })
      return null
    },
  }
  return { api, hear }
}
