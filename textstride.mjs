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

  function reconcile(labels,queries,{cutoff=2,margin=1,maxPairs=1000000}={}){
    const valid=v=>typeof v==='string'&&v.length<=1024&&v.isWellFormed()&&v.trim().length>0
    if(!Array.isArray(labels)||!Array.isArray(queries)||!labels.length||
       labels.length>100000||queries.length>100000||!Number.isSafeInteger(maxPairs)||maxPairs<1||
       labels.length*queries.length>maxPairs||!Array.from(labels).every(valid)||!Array.from(queries).every(valid)||
       !Number.isInteger(cutoff)||cutoff<0||cutoff>100||!Number.isInteger(margin)||margin<1||margin>100)
      throw RangeError('Check labels and reconciliation budget')
    const normalize=s=>s.trim().replace(/\s+/gu,' ').normalize('NFC').toLowerCase()
    const lookup=index(labels.map(normalize))
    return queries.map((query,row)=>{
      const ranked=lookup.top(normalize(query),{cutoff:cutoff+margin-1,limit:2})
      const candidates=ranked.map(({index,distance})=>({index,label:labels[index],distance}))
      const [best,next]=candidates
      if(!best||best.distance>cutoff)return {row,query,status:'unmatched',index:null,candidates:[]}
      const gap=next?next.distance-best.distance:null
      const ambiguous=gap!==null&&gap<margin
      return {row,query,status:ambiguous?'review':'matched',index:ambiguous?null:best.index,candidates}
    })
  }

  function duplicateGroups(labels,{cutoff=1,maxPairs=250000}={}){
    if(!Array.isArray(labels)||labels.length>100000||!Number.isInteger(cutoff)||cutoff<0||cutoff>16||
       !Number.isSafeInteger(maxPairs)||maxPairs<0)throw RangeError('Invalid grouping budget')
    const parent=Uint32Array.from(labels.keys())
    const find=i=>{
      while(i!==parent[i]){parent[i]=parent[parent[i]];i=parent[i]}
      return i
    }
    const bins=new Map(),exact=new Map()
    let comparisons=0
    for(const [i,label] of labels.entries()){
      if(typeof label!=='string'||!label.trim()||!label.isWellFormed()||label.length>1024)
        throw TypeError('Invalid label at row '+i)
      const key=label.trim().replace(/\s+/gu,' ').normalize('NFC').toLowerCase()
      if(exact.has(key)){parent[i]=find(exact.get(key));continue}
      const size=Array.from(key).length
      if(cutoff)for(let n=size-cutoff;n<=size+cutoff;n++){
        for(const [other,j] of bins.get(n)??[]){
          if(++comparisons>maxPairs)throw RangeError('Comparison budget exceeded')
          if(distance(key,other,cutoff)<=cutoff){
            const a=find(i),b=find(j)
            parent[Math.max(a,b)]=Math.min(a,b)
          }
        }
      }
      if(!bins.has(size))bins.set(size,[])
      bins.get(size).push([key,i])
      exact.set(key,i)
    }
    const groups=new Map()
    for(let i=0;i<labels.length;i++){
      const root=find(i)
      if(!groups.has(root))groups.set(root,[])
      groups.get(root).push(i)
    }
    return {comparisons,groups:[...groups.values()]}
  }

  function linkRecords(left,right,{field,block,cutoff=2,margin=1,maxPairs=1000000}={}){
    if(!Array.isArray(left)||!Array.isArray(right)||left.length>100000||right.length>100000||
       typeof field!=='string'||!field||block!==undefined&&typeof block!=='string'||
       !Number.isSafeInteger(maxPairs)||maxPairs<1||!Number.isInteger(cutoff)||cutoff<0||cutoff>100||
       !Number.isInteger(margin)||margin<1||margin>100)throw TypeError('Invalid linkage options')
    const buckets=new Map()
    function assign(records,side){
      for(const [row,record] of records.entries()){
        if(!record||!Object.hasOwn(record,field)||typeof record[field]!=='string'||
           !record[field].trim()||record[field].length>1024||!record[field].isWellFormed()||
           block!==undefined&&(!Object.hasOwn(record,block)||typeof record[block]!=='string'))
          throw TypeError('Invalid '+side+' record '+row)
        const key=block===undefined?'':record[block]
        if(!buckets.has(key))buckets.set(key,{left:[],right:[]})
        buckets.get(key)[side].push(row)
      }
    }
    assign(left,'left');assign(right,'right')
    let comparisons=0
    const rows=left.map((_,index)=>({index,status:'unmatched',right:null}))
    const used=new Set()
    for(const ids of buckets.values()){
      if(!ids.left.length||!ids.right.length)continue
      comparisons+=2*ids.left.length*ids.right.length
      if(comparisons>maxPairs)throw RangeError('Pair budget exceeded')
      const a=ids.left.map(i=>left[i][field]),b=ids.right.map(i=>right[i][field])
      const forward=reconcile(b,a,{cutoff,margin,maxPairs}),reverse=reconcile(a,b,{cutoff,margin,maxPairs})
      for(const [i,hit] of forward.entries()){
        if(hit.status==='unmatched')continue
        const item=rows[ids.left[i]]
        item.candidates=hit.candidates.map(c=>({index:ids.right[c.index],distance:c.distance}))
        if(hit.index===null||reverse[hit.index].index!==i){item.status='review';continue}
        item.status='matched';item.right=ids.right[hit.index]
        used.add(item.right)
      }
    }
    return {rows,unmatchedRight:[...right.keys()].filter(i=>!used.has(i)),comparisons}
  }
  function aliases(records){
    if(!Array.isArray(records)||!records.length||records.length>50000)
      throw RangeError('Expected 1 to 50000 entities')
    const ids=new Set(),labels=[],owners=[]
    const clean=value=>{
      if(typeof value!=='string'||value.length>1024||!value.trim()||!value.isWellFormed())
        throw TypeError('Invalid label')
      return value.trim().replace(/\s+/gu,' ').normalize('NFC').toLowerCase()
    }
    let widest=1,units=0
    for(const {id,label,aliases=[]} of records){
      if(typeof id!=='string'||!id.trim()||ids.has(id)||!Array.isArray(aliases)||aliases.length>15)
        throw TypeError('Use distinct string IDs and up to 15 aliases')
      ids.add(id)
      const seen=new Set()
      for(const term of [label,...aliases]){
        const key=clean(term)
        if(seen.has(key))continue
        seen.add(key)
        units+=key.length
        if(units>8000000)throw RangeError('Alias catalog is too large')
        labels.push(key)
        owners.push({id,label,term})
      }
      widest=Math.max(widest,seen.size)
    }
    const catalog=index(labels)
    return Object.freeze({
      size:ids.size,
      resolve(query,{cutoff=2,margin=1,limit=5}={}){
        if(!Number.isInteger(cutoff)||cutoff<0||cutoff>100||!Number.isInteger(margin)||
           margin<1||margin>100||!Number.isInteger(limit)||limit<2||limit>64)
          throw RangeError('Invalid resolution options')
        // At most widest aliases can belong to any one candidate.
        const hits=catalog.top(clean(query),{cutoff:cutoff+margin-1,limit:widest*limit})
        const picked=new Set(),candidates=[]
        for(const hit of hits){
          const owner=owners[hit.index]
          if(picked.has(owner.id))continue
          picked.add(owner.id)
          candidates.push({...owner,distance:hit.distance})
          if(candidates.length===limit)break
        }
        const [best,next]=candidates
        if(!best||best.distance>cutoff)return {status:'unmatched',id:null,candidates:[]}
        const review=next&&next.distance-best.distance<margin
        return {status:review?'review':'matched',id:review?null:best.id,candidates}
      }
    })
  }
  return {distance,rank,index,reconcile,duplicateGroups,linkRecords,aliases}
}
