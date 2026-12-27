import {createTextstride} from './textstride.mjs'
const el=id=>document.getElementById(id)
const input=el('input'),output=el('preview'),status=el('status')
const initial=input.value,extra=el('extra'),initialExtra=extra.value
const lib=await createTextstride()
let sequence=0
async function render(){
 const id=++sequence
 output.replaceChildren()
 status.textContent='Working…'
 try{
  const labels=input.value.split(/\r?\n/)
  if(labels.length>500)throw Error('Use at most 500 labels in the demo')
  const value=lib.rank(extra.value,labels,3)
  const summary=value.length+' matches within three edits'
  if(sequence!==id)return
  output.textContent=typeof value==='string'?value:JSON.stringify(value,null,2)
  status.textContent=summary
 }catch(e){if(sequence===id)status.textContent=e.message}
}
el('run').disabled=false
el('run').onclick=render
el('reset').onclick=()=>{
 sequence++
 input.value=initial
 extra.value=initialExtra
 output.replaceChildren()
 status.textContent='Ready'
 render()
}
render()
