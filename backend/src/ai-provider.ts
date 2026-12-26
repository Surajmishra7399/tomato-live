export type ToolSpec={name:string;description:string;parameters:Record<string,unknown>};
export type ChatMessage={role:'system'|'user'|'assistant'|'tool';content:string|null;tool_call_id?:string;
  tool_calls?:{id:string;type:'function';function:{name:string;arguments:string}}[]};
export interface AiProvider {
  name:string;
  complete(messages:ChatMessage[],tools:ToolSpec[]):Promise<ChatMessage>;
}
export function configuredProvider():AiProvider|null {
  const provider=process.env.AI_PROVIDER,model=process.env.AI_MODEL,key=process.env.AI_API_KEY;
  if (!provider || !model || !['openai','openai-compatible'].includes(provider)) return null;
  if (provider==='openai'&&!key) return null;
  const base=(process.env.AI_BASE_URL || (provider==='openai'?'https://api.openai.com/v1':'')).replace(/\/$/,'');
  if (!base) return null;
  return {name:provider,async complete(messages,tools) {
    const response=await fetch(base+'/chat/completions',{method:'POST',
      headers:{'Content-Type':'application/json',...(key?{Authorization:'Bearer '+key}:{})},
      body:JSON.stringify({model,messages,tools:tools.map(t=>({type:'function',function:t})),temperature:0.2}),
      signal:AbortSignal.timeout(20000)});
    if (!response.ok) throw new Error('AI provider is unavailable');
    const payload:any=await response.json();
    const message=payload.choices?.[0]?.message;
    if (!message || (message.content!=null && typeof message.content!=='string')) throw new Error('Invalid AI response');
    return {role:'assistant',content:message.content??null,...(Array.isArray(message.tool_calls)?{tool_calls:message.tool_calls}:{})};
  }};
}
