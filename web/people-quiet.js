// On the thread apart there is no game going on, only its people being made. A game's file that comes along with
// its people may still speak to the game as it is read (on('draw', ...)): here that is heard by nobody, not an error,
// which some browsers take for the end of the thread.
const none = () => {}, empty = () => []
const quiet = {
  on: none, having: empty, changed: empty, gone: empty, near: empty, intersecting: empty, spawn: () => ({}), destroy: none, watch: none, worldPosition: () => null, __putIn: none,
  time: { now: 0, dt: 1 / 60, tick: 0 }, me: null, room: {}, canvas: { width: 1, height: 1 }, pointer: {}, pointers: [], detail: 1, game: { address: '', name: '' }, chat: {}, page: {}, files: {}, storage: {}, haptic: none, mainCamera: null,
}
for (const k in quiet) if (!(k in globalThis)) globalThis[k] = quiet[k]
