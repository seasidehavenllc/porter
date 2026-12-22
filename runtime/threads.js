// A game's file that runs on a thread of its own (new Worker("mill.js"), audioWorklet.addModule("voice.js")):
// it is no part of the page's program, so it is not loaded with the others but served by its name.
const THREAD = /^[ \t]*(?:self\.|globalThis\.)?onmessage\s*=|\bregisterProcessor\s*\(|^[ \t]*(?:self|globalThis)\.addEventListener\s*\(\s*['"]message['"]|^[ \t]*addEventListener\s*\(\s*['"]message['"]/m
export const isThread = (src) => THREAD.test(src) && !/^export\s+const\s+schema\b/m.test(src)
