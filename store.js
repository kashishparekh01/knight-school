// Puzzle packs live in IndexedDB (localStorage is too small for several books); small settings stay in localStorage.
export function read(key,fallback){try{return JSON.parse(localStorage.getItem(key)||'null')??fallback}catch{return fallback}}
export function write(key,v){try{localStorage.setItem(key,JSON.stringify(v));return true}catch{return false}}
let db;
const open=()=>db??=new Promise((res,rej)=>{
  const r=indexedDB.open('knight-school',2);
  r.onupgradeneeded=()=>{
    if(!r.result.objectStoreNames.contains('packs'))r.result.createObjectStore('packs',{keyPath:'title'});
    r.result.createObjectStore('sync');
  };
  r.onsuccess=()=>{r.result.onversionchange=()=>{r.result.close();db=null};res(r.result)};
  r.onerror=()=>{db=null;rej(r.error)};
  r.onblocked=()=>rej(Error('Storage is blocked by another tab.'));
});
async function tx(mode,fn){const d=await open();return new Promise((res,rej)=>{const t=d.transaction('packs',mode),q=fn(t.objectStore('packs'));t.oncomplete=()=>res(q.result);t.onerror=t.onabort=()=>rej(t.error||Error('Storage failed.'))})}
export const allPacks=()=>tx('readonly',s=>s.getAll());
export const savePack=p=>tx('readwrite',s=>s.put(p));
export const deletePack=title=>tx('readwrite',s=>s.delete(title));

// One transaction keeps the visible progress, pending changes and acknowledgement together.
export async function updateSync(account,change){
  const d=await open();
  return new Promise((resolve,reject)=>{
    const t=d.transaction('sync','readwrite'),s=t.objectStore('sync');
    const get=s.get(account);
    let result;
    get.onsuccess=()=>{
      try{
        result=change(get.result);
        s.put(result,account);
      }catch(error){t.abort();reject(error)}
    };
    t.oncomplete=()=>resolve(result);
    t.onabort=()=>reject(t.error||Error('Could not save progress.'));
  });
}
