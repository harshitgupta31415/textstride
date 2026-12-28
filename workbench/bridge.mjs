export function processData(api,{catalog,queries,cutoff=2}){
  if(![catalog,queries].every(a=>Array.isArray(a)&&a.every(v=>typeof v==='string'&&v.trim()&&v.length<=512))||
    !catalog.length||catalog.length*queries.length>250000||!Number.isInteger(cutoff)||cutoff<0||cutoff>8)
    throw RangeError('Check labels, cutoff and comparison budget')
  const normalize=s=>s.normalize('NFC').trim().replace(/\s+/gu,' ').toLowerCase()
  const labels=catalog.map(normalize)
  return queries.map(query=>{
    const matches=api.rank(normalize(query),labels,cutoff)
    const best=matches[0]?.distance??null
    const tied=matches.filter(m=>m.distance===best)
    return {query,status:best===null?'unmatched':tied.length>1?'ambiguous':best===0?'exact':'suggestion',
      distance:best,candidates:tied.map(m=>({index:m.index,label:catalog[m.index]}))}
  })
}
