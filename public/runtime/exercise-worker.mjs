import { executePython } from './python-host.mjs'

async function unpack(name) {
  const response = await fetch(new URL(name, import.meta.url))
  if (!response.ok || !response.body) throw new Error('Could not read the bundled Python runtime.')
  const inflated = response.body.pipeThrough(new DecompressionStream('gzip'))
  return new Uint8Array(await new Response(inflated).arrayBuffer())
}
self.onmessage = async ({data}) => {
  let output = ''
  try {
    const [wasm, library] = await Promise.all([unpack('python.wasm.gz'), unpack('stdlib.zip.gz')])
    self.postMessage({state: 'running'})
    const code = await executePython(wasm, library, data.source, text => {
      if (output.length < 32000) output += text.slice(0, 32000 - output.length)
    })
    self.postMessage({state: 'done', code, output: output.trimEnd()})
  } catch (error) {
    self.postMessage({state: 'error', output: output + '\n' + String(error)})
  }
}
