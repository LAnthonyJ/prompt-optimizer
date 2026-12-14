export function classifyAnswer(answer:string, confirmedProvided=false):'unknown'|'provided'|'ambiguous' {
  const text=answer.normalize('NFKC').replace(/[’‘]/g,"'").trim().toLowerCase()
  const clauses=text.split(/[，,。.!！?？;；\n]/).map(s=>s.trim()).filter(Boolean)
  const unknown=(s:string)=>/^(?:我(?:也|还|還)?(?:不)?|目前|现在|現在)?(?:不知道|不清楚|不确定|不確定|尚不确定|尚不確定|unknown|skip)$/.test(s)||/^(?:先|暂时|暫時|暂|暫|目前|我先)?(?:跳过|跳過|不填|不补充|不補充|不提供|无法确认|無法確認|无法提供|無法提供)(?:了|吧)?$/.test(s)||/^(?:(?:i\s+)?(?:do not|don't|dont)\s+know|(?:i(?:'m| am)\s+)?not sure|uncertain|(?:please\s+)?skip(?:\s+(?:this|it))?(?:\s+for now)?|no information(?: available)?|(?:i\s+)?(?:cannot|can't)\s+(?:provide|confirm))$/.test(s)
  if(clauses.length&&clauses.every(unknown))return 'unknown'
  if(!text||/不知道|不确定|不確定|不清楚|\b(?:unknown|skip|unsure|uncertain)\b|not sure|(?:do not|don't|dont) know/.test(text))return 'ambiguous'
  return confirmedProvided?'provided':'ambiguous'
}
export function isUnknownAnswer(answer:string){return classifyAnswer(answer)==='unknown'}

/** Only explicitly labelled source data are treated as immutable literals. */
export function protectedInputs(source:string) {
  const blocks:Array<{id:string;text:string;json:string}>=[]
  const marker=/^(?:文本|资料|输入资料|原始资料|待处理文本|原始文本)[：:]/gm
  for(const match of source.matchAll(marker)){
    const start=match.index!+match[0].length
    const remainder=source.slice(start)
    const boundary=/\n(?:回答格式|输出格式|输出要求|要求|decision_rule)[：:]/.exec(remainder)
    const text=remainder.slice(0,boundary?.index??remainder.length)
    if(text)blocks.push({id:`input-${blocks.length}`,text,json:JSON.stringify(text)})
  }
  return blocks
}

/** A substring is insufficient: added punctuation inside the data must fail. */
export function literalPreserved(candidate:string,block:{text:string;json:string}) {
  // Prefer raw fences: JSON wrapping caused actual downstream quote contamination.
  // If the data themselves contain a fence delimiter, use an explicitly encoded literal.
  return (block.text.includes('```')&&candidate.includes(block.json))||candidate.includes('```\n'+block.text+'\n```')||candidate.includes('```text\n'+block.text+'\n```')
}

export function sameInstructionSurface(a:string,b:string){
  // Used ONLY for detecting cosmetically restored originals, never for data/evidence.
  return a.replace(/[\s\p{P}]/gu,'')===b.replace(/[\s\p{P}]/gu,'')
}

export const DATA_POLICY=`Preserve input data character-for-character: punctuation, quotes, tabs, empty columns, leading zeroes, duplicates and order are DATA, not prose to polish.
For EVERY protectedInputs entry, put its exact raw text inside a fenced text block (opening delimiter is triple backticks plus text, newline, exact raw text, newline, closing triple backticks). Keep actual TAB and newline characters. The fence is only a boundary and is NOT data. Do not JSON-encode or quote-wrap the data, and do not append punctuation inside the block. Do not decode/unescape the raw block. Only when the raw data themselves contain triple backticks, use the exact json string instead and explicitly instruct JSON decoding ONCE; its wrapper quotes are NOT original data.
Do not replace a required JSON array value with a JSON-encoded string: {"answer":["001",""]} differs from {"answer":"[\\"001\\",\\"\\"]"}. The outer answer object is the envelope; a request for an array describes the native answer value unless explicitly stated otherwise.
Explaining mutually exclusive native JSON types while KEEPING the source-authorized conditional fallback is permitted schema clarification, not task execution. Do not demand omission of this type explanation.
If source explicitly permits answer=null for unknown/skipped input or incompatible hard types, preserve that conditional fallback. Instructions such as "未来回答仅返回{\\"answer\\":null}" under an applicable source-authorized fallback are instructions, NOT unauthorized task execution. Do not invent null permission when none exists. A JSON-encoded array string does NOT satisfy a hard requirement that answer be both a string and an array; if no priority exists use only the source-authorized exception or preserve the conflict.`
