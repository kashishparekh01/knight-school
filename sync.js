import {cleanRecords,nextRecord,parseLine} from './core.js';
import {updateSync} from './store.js';

export function emptyProgress(){
  return {progress:{},openings:{},repertoire:[],generation:0,devices:{}};
}

// Imported backups can overlap with existing results. Preserve the higher totals
// and the review schedule from the record with the most attempts.
function mergeRecords(records,backup){
  for(const [key,incoming] of Object.entries(cleanRecords(backup))){
    const current=records[key];
    if(!current||incoming.attempts>current.attempts)records[key]=incoming;
    if(!current)continue;
    const merged=records[key];
    merged.solved=current.solved||incoming.solved;
    for(const field of ['first','success','mistakes','seconds']){
      merged[field]=Math.max(current[field]||0,incoming[field]||0);
    }
  }
}

function addOpening(repertoire,entry){
  if(!entry||typeof entry.name!=='string'||!['w','b'].includes(entry.side)||!Array.isArray(entry.lines))throw Error('Invalid opening');
  const lines=entry.lines.map(line=>parseLine(line).join(' '));
  if(!lines.length)throw Error('Empty opening');
  const existing=repertoire.find(o=>o.name===entry.name);
  if(!existing)repertoire.push({name:entry.name,side:entry.side,lines});
  else if(existing.side===entry.side)existing.lines=[...new Set([...existing.lines,...lines])];
}

export function applyChange(state,change){
  const {type,key,at,success,clean,mistakes,seconds}=change;
  if(type==='opening'){
    addOpening(state.repertoire,change.entry);
    return;
  }
  if(type==='deleteOpening'){
    state.repertoire=state.repertoire.filter(o=>o.name!==change.name);
    return;
  }
  if(change.generation!==state.generation)return;
  if(type==='reset'){
    state.progress={};
    state.openings={};
    state.generation++;
  }else if(type==='restore'){
    mergeRecords(state.progress,change.progress);
    mergeRecords(state.openings,change.openings);
    for(const entry of change.repertoire)addOpening(state.repertoire,entry);
  }else if(type==='progress'||type==='openings'){
    if(typeof key!=='string'||!key.includes('::')||!Number.isSafeInteger(at)||at<0||
       !Number.isSafeInteger(mistakes)||mistakes<0||!Number.isSafeInteger(seconds)||seconds<0||
       typeof success!=='boolean'||typeof clean!=='boolean')throw Error('Invalid result');
    const records=state[type];
    records[key]=nextRecord(records[key]||{},{success,clean,mistakes,seconds},at);
  }else throw Error('Unknown change');
}

// Replaying a batch after a lost response must never count a result twice.
export function applyBatch(state,device,changes){
  if(!/^[a-f0-9-]{36}$/.test(device)||!Array.isArray(changes))throw Error('Invalid device');
  let sequence=state.devices[device]||0;
  for(const change of changes){
    if(change.sequence<=sequence)continue;
    if(change.sequence!==sequence+1)throw Error('Missing change');
    applyChange(state,change);
    sequence++;
  }
  if(sequence)state.devices[device]=sequence;
  return state;
}

export function queueChange(cache,change){
  const item={...change,generation:cache.state.generation,sequence:cache.next++};
  applyChange(cache.state,item);
  cache.pending.push(item);
  return cache;
}

export function acceptSnapshot(cache,snapshot){
  if(snapshot.revision<cache.revision)return cache;
  const ack=snapshot.state.devices[cache.device]||0;
  cache.pending=cache.pending.filter(item=>item.sequence>ack);
  cache.revision=snapshot.revision;
  cache.state=structuredClone(snapshot.state);
  for(const item of cache.pending)applyChange(cache.state,item);
  return cache;
}

export async function connectSync(account,exchange,render,status,initial){
  const update=change=>updateSync(account,change);
  const cache=await update(saved=>{
    if(saved)return saved;
    const fresh={device:crypto.randomUUID(),next:1,revision:0,state:emptyProgress(),pending:[]};
    return initial?queueChange(fresh,initial):fresh;
  });
  render(cache.state);
  let busy=false,again=false,failed=false,delay;
  async function sync(){
    if(failed)return;
    if(busy){again=true;return}
    busy=true;
    clearTimeout(delay);
    try{
      const current=await update(saved=>saved);
      status('Syncing…');
      const response=await exchange(current);
      const latest=await update(saved=>acceptSnapshot(saved,response));
      render(latest.state);
      if(latest.pending.length)again=true;
      else if(!failed)status('Synced');
    }catch(error){
      status(error instanceof TypeError||error.name==='TimeoutError'?'Offline · saved here':error.message);
      again=false;
    }finally{
      busy=false;
      if(again){again=false;delay=setTimeout(sync,1000)}
      else delay=setTimeout(sync,60000);
    }
  }
  addEventListener('online',sync);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync()});
  sync();
  return {
    sync,
    setExchange(next){exchange=next;sync()},
    save(change){
      status('Saving…');
      update(saved=>queueChange(saved,change)).then(()=>{
        if(failed)return;
        clearTimeout(delay);
        delay=setTimeout(sync,1500);
      }).catch(()=>{failed=true;status('Save failed · export progress')});
    }
  };
}
