import http from 'node:http';
import {randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';

// Test fixtures only. Never infer a user's entitlements from these names.
export const fixtures = [
  {id:'demo-a', name:'Demo A', levels:['low','medium','high']},
  {id:'demo-b', name:'Demo B', levels:['low','high']}
];

export function catalog(available, port) {
  const models = [];
  const ids = new Set();
  for (const {id,name,levels} of available) {
    if (!/^[a-z0-9-]+$/.test(id) || ids.has(id) || !levels.length ||
        new Set(levels).size !== levels.length) throw Error('Invalid model group');
    ids.add(id);
    for (const level of levels) {
      if (!['low','medium','high'].includes(level)) throw Error('Invalid effort');
      const label = level[0].toUpperCase()+level.slice(1);
      const group = 'gw-'+id;
      models.push({
        name:'models/'+group+'-'+level, displayName:'Gemini Web · '+name+' ('+label+')',
        effortGroup:{id:group,displayName:'Gemini Web · '+name,suffix:level,label},
        externalModelName:group, reasoningEffort:level, provider:'lmstudio',
        apiFormat:'openai', apiUrl:'http://127.0.0.1:'+port+'/v1', apiKey:'',
        enabled:true, maxRetries:0, timeout:120000, idleTimeout:120000
      });
    }
  }
  return {models};
}

export function probe(available=fixtures, respond, key, prefix='') {
  return http.createServer(async (req,res)=>{
    const address='127.0.0.1:'+req.socket.localPort;
    const reply=(status,obj)=>res.writeHead(status,{'Content-Type':'application/json'}).end(JSON.stringify(obj));
    if(req.headers.host!==address || req.headers.origin || (key && req.headers.authorization!=='Bearer '+key)) return reply(403,{error:'Local clients only'});
    if(req.url!==prefix+'/v1/chat/completions'||req.method!=='POST') return reply(404,{error:'Unknown endpoint'});
    const chunks=[];
    let bytes=0;
    try {
      for await(const chunk of req) {
        if((bytes+=chunk.length)>1048576) return reply(413,{error:'Too large'});
        chunks.push(chunk);
      }
      const request=JSON.parse(Buffer.concat(chunks).toString());
      const {model,reasoning_effort:level,stream}=request;
      if(!available.some(m=>'gw-'+m.id===model && m.levels.includes(level)))
        return reply(400,{error:{message:'Unsupported model or effort. No fallback.'}});
      const controller=new AbortController();
      res.once('close',()=>controller.abort());
      const message=respond ? await respond(request,controller.signal) :
        {role:'assistant',content:'[GravityBridge 本地模拟] '+model+' / '+level};
      const finish_reason=message.tool_calls?'tool_calls':'stop';
      const base={id:'chatcmpl-'+randomUUID(),created:Math.floor(Date.now()/1000),model};
      if(!stream) return reply(200,{...base,object:'chat.completion',choices:[
        {index:0,message,finish_reason}]});
      res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store'});
      const first=message.tool_calls ? {...message,tool_calls:message.tool_calls.map((call,index)=>({...call,index}))} : message;
      for(const delta of [first,{}])
        res.write('data: '+JSON.stringify({...base,object:'chat.completion.chunk',
          choices:[{index:0,delta,finish_reason:delta===first?null:finish_reason}]})+'\n\n');
      res.end('data: [DONE]\n\n');
    } catch {reply(400,{error:'Invalid request'});}
  });
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const server=probe();
  server.listen(0,'127.0.0.1',()=>console.log(JSON.stringify(catalog(fixtures,server.address().port),null,2)));
}
