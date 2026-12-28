import {createTextstride} from '../textstride.mjs'
import {processData} from './bridge.mjs'
async function load(url){
  const response=await fetch(url)
  if(!response.ok)throw Error('Cannot load the library')
  return response.arrayBuffer()
}

export async function execute(input,read=load){
  const bytes=await read(new URL('../textstride.wasm',import.meta.url))
  const api=await createTextstride(bytes)
  const lines=x=>x.split(/\r?\n/).filter(y=>y.trim())
  const queries=lines(input.queries)
  if(!queries.length)throw Error('Enter at least one incoming label.')
  const result=processData(api,{catalog:lines(input.catalog),queries,cutoff:input.cutoff})
  const report=result.filter(r=>input.review==='all'||(input.review==='queue'?r.status!=='exact':r.status==='ambiguous'))
  const rows=report.map(r=>({input:r.query,status:r.status,edits:r.distance,candidates:r.candidates.map(c=>c.label).join(' / ')}))
  return {rows,report,stats:{Labels:result.length,Exact:result.filter(x=>x.status==='exact').length,Exported:rows.length},
    message:'Suggestions are unconfirmed. JSON retains original spellings and catalog indexes.'}
}
