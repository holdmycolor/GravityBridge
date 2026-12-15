// Local Gemini Web bridge. No desktop process or Antigravity credentials.
import {createServer,request} from 'node:http';
import {chmodSync,lstatSync,mkdirSync,unlinkSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {relay} from './relay.mjs';

export const runtime=join(homedir(),'Library/Application Support/GravityBridge');
export const socket=join(runtime,'bridge.sock');
export const extension=fileURLToPath(new URL('./evidence/native-once/Chrome',import.meta.url));
export const models=['neon','hydrogen'];
export const levels=['low','medium','high'];

export function localCall(body={},signal,socketPath=socket){
  return new Promise((resolve,reject)=>{
    const req=request({socketPath,path:'/',method:'POST',agent:false,signal},res=>{
      let text='';
      res.setEncoding('utf8');
      res.on('data',part=>{text+=part});
      res.on('error',reject);
      res.on('end',()=>{try{resolve(JSON.parse(text))}catch(e){reject(e)}});
    });
    req.setTimeout(115000,()=>req.destroy(Error('bridge timeout')));
    req.on('error',reject);
    req.end(JSON.stringify(body));
  });
}

export async function start({socketPath=socket,directory=extension,resume=true}={}){
  const dir=join(socketPath,'..');
  mkdirSync(dir,{recursive:true,mode:0o700});
  const st=lstatSync(dir);
  if(!st.isDirectory()||st.uid!==process.getuid()||(st.mode&0o077))throw Error('需要私有运行目录');
  // Bind the extension port first. A second process must not unlink a live socket.
  const agent=await relay(directory,null,Infinity,()=>{},r=>r.prompt,false,false,resume,true);
  let busy=false;
  const server=createServer(async(req,res)=>{
    const send=obj=>{if(!res.destroyed)res.end(JSON.stringify(obj))};
    if(req.method!=='POST'||req.url!=='/'||req.headers.origin)return send({error:'请求被拒绝'});
    let data='';
    try{
      req.setEncoding('utf8');
      for await(const part of req){data+=part;if(data.length>70000)throw Error()}
      const body=JSON.parse(data);
      if(!Object.keys(body).length)return send({connected:agent.connected(),busy});
      const {model,level,prompt}=body;
      if(!models.includes(model)||!levels.includes(level)||typeof prompt!=='string'||!prompt.trim()||prompt.length>32000)
        return send({error:'模型、强度或问题无效，未发送'});
      if(busy||!agent.connected())return send({error:busy?'正在处理其他请求，未发送':'Chrome 扩展离线，未发送'});
      busy=true;
      const controller=new AbortController();
      res.once('close',()=>controller.abort());
      try{
        const result=await agent.respond({model:'gw-4-'+model,reasoning_effort:level,prompt},controller.signal);
        send({answer:result.content,model,level});
      }catch(e){
        send({error:e.uncertain?'网页提交状态不确定，请勿自动重发':'未发送，请检查网页连接和可选档位'});
      }finally{busy=false}
    }catch{send({error:'请求格式错误'})}
  });
  try{
    const existing=lstatSync(socketPath,{throwIfNoEntry:false});
    if(existing){
      if(!existing.isSocket()||existing.uid!==process.getuid())throw Error('拒绝替换其他文件');
      try{await localCall({},AbortSignal.timeout(1500),socketPath);throw Error('服务已运行')}
      catch(e){if(e.code!=='ECONNREFUSED')throw e}
      unlinkSync(socketPath);
    }
    server.listen(socketPath);
    await once(server,'listening');
    chmodSync(socketPath,0o600);
    return ()=>{server.close();server.closeAllConnections();agent.close()};
  }catch(e){if(server.listening)server.close();agent.close();throw e}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  if(process.argv[2]==='status')console.log(await localCall());
  else{
    const close=await start();
    process.once('SIGTERM',close);
    process.once('SIGINT',close);
  }
}
