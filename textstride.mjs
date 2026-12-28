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

  function index(labels) {
    if(!Array.isArray(labels)||labels.length>1000000)throw RangeError('Expected up to one million labels')
    const catalog=Array.from(labels),ends=new Uint32Array(catalog.length)
    let size=0
    for(const [i,label] of catalog.entries()){
      if(typeof label!=='string'||label.length>8192)throw TypeError('Invalid label at '+i)
      size+=bytes(label).length
      if(size>24*1024*1024)throw RangeError('Catalog exceeds 24 MiB')
      ends[i]=size
    }
    const offset=Math.ceil(size/4)*4,n=ends.length,capacity=offset+8*n+4
    const p=e.blood_alloc(capacity,16)
    if(!p)throw RangeError('Cannot allocate index')
    const buckets=new Map()
    try{
      new Uint8Array(e.memory.buffer,p,size).set(bytes(catalog.join('')))
      new Uint32Array(e.memory.buffer,p+offset,n).set(ends)
      const target=p+offset+4*n
      if(e.ts_lengths(p,size,p+offset,n,target,n)!==n)throw RangeError('Invalid catalog length')
      const lengths=new Uint32Array(e.memory.buffer,target,n)
      for(let i=0;i<n;i++){
        const key=lengths[i]
        if(!buckets.has(key))buckets.set(key,[])
        buckets.get(key).push(i)
      }
    }finally{e.blood_free(p,capacity)}
    function search(query,{cutoff=3,limit=10}={}){
      if(typeof query!=='string'||query.length>8192||!query.isWellFormed()||
        !Number.isInteger(cutoff)||cutoff<0||cutoff>4096||!Number.isSafeInteger(limit)||limit<1)
        throw TypeError('Invalid search options')
      const width=Array.from(query).length
      if(width>4096)throw RangeError('Query exceeds 4096 scalars')
      let evaluated=0
      const hits=[]
      for(const [length,ids] of buckets){
        if(Math.abs(length-width)>cutoff)continue
        for(const index of ids){
          const label=catalog[index],score=distance(query,label,cutoff)
          evaluated++
          if(score<=cutoff)hits.push({label,index,distance:score})
        }
      }
      hits.sort((a,b)=>a.distance-b.distance||a.index-b.index)
      return {matches:hits.slice(0,limit),evaluated,skipped:n-evaluated}
    }
    const packed=bytes(catalog.join(''))
    function top(query,{cutoff=3,limit=10}={}){
      if(!Number.isInteger(cutoff)||cutoff<0||cutoff>4096||!Number.isInteger(limit)||
        limit<1||limit>1024||typeof query!=='string'||query.length>8192)throw RangeError('Invalid query options')
      const needle=bytes(query),dest=offset+4*n,total=dest+8*limit+needle.length
      const base=e.blood_alloc(total,16)
      if(!base)throw RangeError('Cannot allocate rank buffer')
      try{
        new Uint8Array(e.memory.buffer,base,size).set(packed)
        new Uint32Array(e.memory.buffer,base+offset,n).set(ends)
        const q=base+dest+8*limit
        new Uint8Array(e.memory.buffer,q,needle.length).set(needle)
        const count=e.ts_top(q,needle.length,base,size,base+offset,n,cutoff,limit,base+dest,limit*2)
        if(count<0)throw RangeError('Invalid catalog or query')
        const pairs=new Uint32Array(e.memory.buffer,base+dest,count*2)
        return Array.from({length:count},(_,i)=>{
          const index=pairs[2*i]
          return {index,label:catalog[index],distance:pairs[2*i+1]}
        })
      }finally{e.blood_free(base,total)}
    }
    return {search,top,size:n}
  }
  return {distance,rank,index}
}
