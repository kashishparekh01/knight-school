// Serialised access to one Stockfish worker. A failed start can be retried.
export class Engine{
  constructor(url){this.url=url;this.worker=null;this.ready=null;this.queue=Promise.resolve();this.fail=null;this.running=false;this.yieldBackground=null}
  start(){
    if(this.ready)return this.ready;
    this.ready=new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>this.crash(Error('Stockfish did not start. Serve the app over HTTP, or use the standalone file.')),20000);
      this.fail=e=>{clearTimeout(timer);reject(e)};
      try{
        this.worker=new Worker(this.url);
        this.worker.onerror=e=>this.crash(Error(e.message||'Stockfish could not be loaded.'));
        this.worker.onmessage=e=>{if(String(e.data).includes('uciok')){clearTimeout(timer);this.fail=null;resolve()}};
        this.worker.postMessage('uci');
      }catch(e){this.crash(e)}
    });
    return this.ready;
  }
  crash(e){const fail=this.fail;this.worker?.terminate();this.worker=null;this.ready=null;this.fail=null;this.running=false;fail?.(e)}
  stop(){if(this.running)this.worker?.postMessage('stop')}
  // Resolves to {best, score:{t,v}|null, pv:[uci], aborted}; scores are from the side to move.
  // Any new run cuts short an unfinished background run, so the evaluation bar never delays the user.
  run(fen,{depth,nodes,movetime,skill=20,onInfo,signal,background=false}={}){
    const state={active:false,aborted:!!signal?.aborted},nothing={best:null,score:null,pv:[],aborted:true};
    const abort=()=>{state.aborted=true;if(state.active)this.worker?.postMessage('stop')};
    signal?.addEventListener('abort',abort,{once:true});
    this.yieldBackground?.();this.yieldBackground=background?abort:null;
    const job=this.queue.then(async()=>{
      if(state.aborted)return nothing;
      await this.start();
      if(state.aborted)return nothing;
      return new Promise((resolve,reject)=>{
        let score=null,pv=[];
        const watchdog=setTimeout(()=>this.crash(Error('Stockfish stopped responding.')),60000);
        this.fail=e=>{clearTimeout(watchdog);state.active=false;reject(e)};this.running=state.active=true;
        this.worker.onmessage=e=>{
          const s=String(e.data),m=s.match(/ score (cp|mate) (-?\d+) /);
          if(m&&!/ (lower|upper)bound /.test(s)){score={t:m[1],v:+m[2]};pv=s.match(/ pv (.+)$/)?.[1].trim().split(/\s+/)||pv;onInfo?.({score,pv,depth:+(s.match(/ depth (\d+)/)?.[1]||0)})}
          const b=s.match(/^bestmove (\S+)/);
          if(b){clearTimeout(watchdog);this.fail=null;this.running=state.active=false;resolve({best:/^[a-h][1-8]/.test(b[1])?b[1]:null,score,pv,aborted:state.aborted})}
        };
        for(const c of ['setoption name Skill Level value '+skill,'position fen '+fen,'go'+(depth?' depth '+depth:'')+(nodes?' nodes '+nodes:'')+(movetime?' movetime '+movetime:'')])this.worker.postMessage(c);
      });
    });
    this.queue=job.catch(()=>{});return job;
  }
}
