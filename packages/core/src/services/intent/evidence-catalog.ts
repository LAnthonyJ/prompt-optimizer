import type { TrustedBoundary } from './trusted-state'

export interface EvidenceEntry { id:string; sourceId:string; start:number; end:number; text:string }

/** A location index, never a rule compiler. Every entry is one exact source slice. */
export function evidenceCatalog(source:string,answers:readonly {answer:string}[],boundary:TrustedBoundary):EvidenceEntry[]{
 const entries:EvidenceEntry[]=[]
 function add(sourceId:string,text:string,start:number,end:number){
  const slice=text.slice(start,end)
  for(const m of slice.matchAll(/[^。！？；\n]+[。！？；\n]?/gu)){
   let a=start+m.index!,limit=a+m[0].length
   while(a<limit){
    let b=Math.min(a+1000,limit)
    if(b<limit&&/[\uD800-\uDBFF]/.test(text[b-1]))b--
    if(text.slice(a,b).trim())entries.push({id:`ev-${sourceId}-${a}-${b}`,sourceId,start:a,end:b,text:text.slice(a,b)})
    a=b
   }
  }
 }
 function addInstructions(start:number,end:number){
  // Keep the user's selected correction ranges intact across later re-extraction.
  // No evidence span may merge an authorized field with an unrelated requirement.
  const cuts=new Set([start,end])
  for(const id of boundary.questionBindings.flatMap(q=>q.targetRequirementIds)){
   const m=/^req-source-(\d+)-(\d+)$/.exec(id)
   if(m)for(const n of [Number(m[1]),Number(m[2])])if(n>start&&n<end)cuts.add(n)
  }
  const ordered=[...cuts].sort((a,b)=>a-b)
  for(let i=1;i<ordered.length;i++)add('source',source,ordered[i-1],ordered[i])
 }
 let offset=0
 for(const s of boundary.inputSlots.filter(s=>s.range).sort((a,b)=>a.range!.start-b.range!.start)){
  addInstructions(offset,s.range!.start);offset=s.range!.end
 }
 addInstructions(offset,source.length)
 answers.forEach((a,i)=>add(`answer-${i}`,a.answer,0,a.answer.length))
 return entries
}
