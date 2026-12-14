import {describe,it,expect} from 'vitest'
import {OpenAIAdapter} from '../../../src/services/llm/adapters/openai-adapter'
describe('optional usage metadata',()=>{
 it('preserves provider input, output and cached token accounting',async()=>{
 const result=await (new OpenAIAdapter() as any).parseCompletionResponse({choices:[{message:{content:'ok'},finish_reason:'stop'}],usage:{prompt_tokens:100,completion_tokens:20,total_tokens:120,prompt_cache_hit_tokens:80}},'test')
 expect(result.metadata.usage).toEqual({inputTokens:100,outputTokens:20,cachedInputTokens:80,totalTokens:120})
 })
 it('keeps missing usage unknown rather than free',async()=>{
 const result=await (new OpenAIAdapter() as any).parseCompletionResponse({choices:[{message:{content:'ok'}}]},'test')
 expect(result.metadata.usage).toEqual({inputTokens:null,outputTokens:null,cachedInputTokens:null,totalTokens:null})
 })
})
