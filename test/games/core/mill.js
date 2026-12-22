import { turned } from './turned.js'
onmessage = (e) => postMessage(turned(e.data))
