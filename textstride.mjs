// Typed-array adapter for the same Blood exports used by native callers.
export async function createTextstride(source = new URL('./textstride.wasm', import.meta.url)) {
  if (source instanceof URL || typeof source === 'string') {
    const response = await fetch(source)
    if (!response.ok) throw Error('Failed to load Textstride: ' + response.status)
    source = await response.arrayBuffer()
  }
  const wasm = await WebAssembly.instantiate(source)
  const e = (wasm.instance ?? wasm).exports
  e.__wasm_call_ctors?.()

  const encoder = new TextEncoder()
  const decoder = new TextDecoder('utf-8',{fatal:true})
  function bytes(text) {
    if (typeof text !== 'string' || !text.isWellFormed()) throw TypeError('Expected valid text')
    return encoder.encode(text)
  }
  function invoke(parts, capacity, evaluate) {
    const size = parts.reduce((n,p)=>n+p.length+1,capacity+1)
    if(size>32*1024*1024) throw RangeError('Input is too large')
    const base=e.blood_alloc(size,16)
    if(!base) throw RangeError('WebAssembly memory unavailable')
    try {
      const args=[]
      let cursor=base
      for(const p of parts) {
        new Uint8Array(e.memory.buffer,cursor,p.length).set(p)
        args.push(cursor,p.length)
        cursor+=p.length+1
      }
      const n=evaluate(args,cursor,capacity)
      if(n<0) throw RangeError('Invalid input or limit exceeded (code '+n+')')
      if(capacity===0) return n
      if(n>capacity) throw RangeError('Invalid output size')
      return decoder.decode(new Uint8Array(e.memory.buffer,cursor,n))
    } finally {e.blood_free(base,size)}
  }
  function distance(left,right,cutoff=4096) {
    if(!Number.isInteger(cutoff)||cutoff<0||cutoff>4096)throw RangeError('Expected a cutoff between 0 and 4096')
    return invoke([bytes(left),bytes(right)],0,args=>e.ts_distance(...args,cutoff))
  }
  function rank(query,labels,cutoff=3) {
    if(!Array.isArray(labels))throw TypeError('Expected a label array')
    return labels.map((label,index)=>({label,index,distance:distance(query,label,cutoff)}))
      .filter(item=>item.distance<=cutoff).sort((a,b)=>a.distance-b.distance||a.index-b.index)
  }
  return {distance,rank}
}
