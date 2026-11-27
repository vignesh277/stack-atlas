// Read-only WASI Preview 1 host for a CPython command in a dedicated browser worker.
// The only mounted file is the bundled standard library. All other paths fail closed.
export async function executePython(wasm, library, source, write) {
  const encoder = new TextEncoder()
  const decoder = new TextDecoder()
  const args = ['python', '-S', '-B', '-c', source].map(value => encoder.encode(value + '\0'))
  const env = ['PYTHONHOME=/', 'PYTHONPATH=/lib/python314.zip', 'PYTHONIOENCODING=utf-8', 'PYTHONUTF8=1'].map(value => encoder.encode(value + '\0'))
  const descriptors = new Map([[0, {type: 2}], [1, {type: 2}], [2, {type: 2}], [3, {type: 3, path: ''}]])
  let nextFd = 4
  let memory
  const view = () => new DataView(memory.buffer)
  const bytes = () => new Uint8Array(memory.buffer)
  const u32 = (address, value) => view().setUint32(address, value, true)
  const u64 = (address, value) => view().setBigUint64(address, BigInt(value), true)
  const str = (address, len) => decoder.decode(bytes().subarray(address, address + len))
  const argsSize = list => (count, size) => {
    u32(count, list.length)
    u32(size, list.reduce((sum, item) => sum + item.length, 0))
    return 0
  }
  const argsCopy = list => (pointers, dest) => {
    for (const item of list) {
      u32(pointers, dest)
      bytes().set(item, dest)
      pointers += 4
      dest += item.length
    }
    return 0
  }
  function entry(fd, address, len) {
    const parent = descriptors.get(fd)
    if (parent?.type !== 3) return
    const raw = str(address, len)
    const parts = [parent.path, raw].join('/').split('/').filter(part => part && part !== '.')
    const path = parts.join('/')
    if (path === '' || path === 'lib') return {type: 3, path}
    if (path === 'lib/python314.zip') return {type: 4, path, offset: 0}
  }
  function stat(file, dest) {
    bytes().fill(0, dest, dest + 64)
    view().setUint8(dest + 16, file.type)
    u64(dest + 24, 1)
    if (file.type === 4) u64(dest + 32, library.length)
    return 0
  }
  function read(fd, iov, count, result, start) {
    const file = descriptors.get(fd)
    if (!file) return 8
    let offset = start ?? file.offset ?? 0
    let total = 0
    for (let index = 0; index < count && file.type === 4; index++, iov += 8) {
      const address = view().getUint32(iov, true)
      const size = view().getUint32(iov + 4, true)
      const slice = library.subarray(offset, offset + size)
      bytes().set(slice, address)
      offset += slice.length
      total += slice.length
    }
    if (start === undefined) file.offset = offset
    u32(result, total)
    return 0
  }
  const wasi = {
    args_sizes_get: argsSize(args), args_get: argsCopy(args),
    environ_sizes_get: argsSize(env), environ_get: argsCopy(env),
    fd_prestat_get(fd, out) {
      if (fd !== 3) return 8
      u32(out, 0)
      u32(out + 4, 1)
      return 0
    },
    fd_prestat_dir_name(fd, out) {
      if (fd !== 3) return 8
      bytes()[out] = 47
      return 0
    },
    path_open(fd, flags, ptr, len, oflags, rights, inherited, fdflags, dest) {
      const file = entry(fd, ptr, len)
      if (!file) return 44
      const next = nextFd++
      descriptors.set(next, file)
      u32(dest, next)
      return 0
    },
    path_filestat_get(fd, flags, ptr, len, dest) {
      const file = entry(fd, ptr, len)
      return file ? stat(file, dest) : 44
    },
    fd_filestat_get(fd, dest) {
      const file = descriptors.get(fd)
      return file ? stat(file, dest) : 8
    },
    fd_fdstat_get(fd, dest) {
      const file = descriptors.get(fd)
      if (!file) return 8
      bytes().fill(0, dest, dest + 24)
      view().setUint8(dest, file.type)
      u64(dest + 8, 0x7fffffffn)
      u64(dest + 16, 0x7fffffffn)
      return 0
    },
    fd_readdir(fd, ptr, len, cookie, used) { u32(used, 0); return 0 },
    fd_close(fd) { return descriptors.delete(fd) ? 0 : 8 },
    fd_read: (fd, iov, count, result) => read(fd, iov, count, result),
    fd_pread: (fd, iov, count, offset, result) => read(fd, iov, count, result, Number(offset)),
    fd_seek(fd, offset, whence, dest) {
      const file = descriptors.get(fd)
      if (file?.type !== 4) return 70
      const next = Number(offset) + [0, file.offset, library.length][whence]
      if (!Number.isSafeInteger(next) || next < 0) return 28
      file.offset = next
      u64(dest, next)
      return 0
    },
    fd_tell(fd, dest) {
      const file = descriptors.get(fd)
      if (file?.type !== 4) return 70
      u64(dest, file.offset)
      return 0
    },
    fd_write(fd, iov, count, result) {
      if (fd !== 1 && fd !== 2) return 8
      let length = 0
      for (let index = 0; index < count; index++, iov += 8) {
        const ptr = view().getUint32(iov, true)
        const size = view().getUint32(iov + 4, true)
        write(str(ptr, size))
        length += size
      }
      u32(result, length)
      return 0
    },
    clock_time_get(id, precision, dest) { u64(dest, BigInt(Math.floor(id === 0 ? Date.now() : performance.now())) * 1000000n); return 0 },
    clock_res_get(id, dest) { u64(dest, 1000000); return 0 },
    random_get(ptr, len) {
      for (let i = 0; i < len; i += 65536) crypto.getRandomValues(bytes().subarray(ptr + i, ptr + Math.min(len, i + 65536)))
      return 0
    },
    sched_yield: () => 0,
    proc_exit(code) { throw new PythonExit(code) }
  }
  class PythonExit { constructor(code) { this.code = code } }
  const module = await WebAssembly.compile(wasm)
  for (const {name} of WebAssembly.Module.imports(module)) {
    if (!(name in wasi)) wasi[name] = () => 52 // ENOSYS for unsupported OS facilities
  }
  const instance = await WebAssembly.instantiate(module, {wasi_snapshot_preview1: wasi})
  memory = instance.exports.memory
  try { instance.exports._start(); return 0 }
  catch (error) { if (error instanceof PythonExit) return error.code; throw error }
}
