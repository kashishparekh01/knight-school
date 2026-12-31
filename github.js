import {applyBatch,emptyProgress} from './sync.js';

const encode=value=>btoa(Array.from(new TextEncoder().encode(JSON.stringify(value)),byte=>String.fromCharCode(byte)).join(''));
const decode=value=>JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(value),c=>c.charCodeAt(0))));

export function githubExchange(repository,token){
  if(!/^[\w-]+\/[\w.-]+$/.test(repository)||repository.endsWith('/..')||repository.endsWith('/.'))throw Error('Enter owner/repository.');
  const root='https://api.github.com/repos/'+repository;
  async function request(path,body){
    const response=await fetch(root+path,{
      method:body?'PUT':'GET',body:body?JSON.stringify(body):undefined,
      cache:'no-store',redirect:'error',credentials:'omit',signal:AbortSignal.timeout(15000),
      headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','Content-Type':'application/json'}
    });
    if(response.status===401||response.status===403)throw Error('Check GitHub access');
    return response;
  }
  return async cache=>{
    if(!token)throw Error('Reconnect GitHub');
    const info=await request('');
    if(!info.ok)throw Error('Check repository and access');
    const repo=await info.json();
    if(!repo.private||repo.visibility!=='private')throw Error('Choose a private repository');
    const path='/contents/knight-school-progress.json';
    for(let attempt=0;attempt<3;attempt++){
      const response=await request(path);
      if(!response.ok&&response.status!==404)throw Error('Could not read progress');
      const file=response.ok?await response.json():null;
      const snapshot=file?decode(file.content):{revision:0,state:emptyProgress()};
      if(!Number.isSafeInteger(snapshot.revision)||snapshot.revision<cache.revision||!snapshot.state?.devices)throw Error('Check the progress file');
      const ack=snapshot.state.devices[cache.device]||0;
      if(!cache.pending.some(item=>item.sequence>ack))return snapshot;
      applyBatch(snapshot.state,cache.device,cache.pending);
      snapshot.revision++;
      const saved=await request(path,{
        message:'Sync Knight School progress',content:encode(snapshot),sha:file?.sha
      });
      if(saved.ok)return snapshot;
      if(saved.status!==409&&saved.status!==422)throw Error('Could not save to GitHub');
    }
    throw Error('Sync pending · retrying');
  };
}
