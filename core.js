// Pure chess-training logic: no DOM, no storage. Covered by tests/core.test.mjs.
import {Chess} from './vendor/chess.js';

export const NAMES={p:'pawn',n:'knight',b:'bishop',r:'rook',q:'queen',k:'king'};
export const VALUES={p:1,n:3,b:3,r:5,q:9,k:100};
const SQUARES=[...'87654321'].flatMap(r=>[...'abcdefgh'].map(f=>f+r));
const DAY=86400000, INTERVALS=[1,3,7,15,30];
const side=c=>c==='w'?'White':'Black';

export const uci=m=>m.from+m.to+(m.promotion||'');
export const play=(g,m)=>g.move({from:m.slice(0,2),to:m.slice(2,4),...(m.length===5?{promotion:m[4]}:{})});

/* ---------- puzzle packs ---------- */

// Every square on which the missing piece gives checkmate.
export function placementSquares(fen,piece){
  const colour=piece[0], type=piece[1].toLowerCase(), base=new Chess(fen), found=[];
  if(base.turn()===colour||type==='k')return found;
  for(const sq of SQUARES){
    if(base.get(sq)||(type==='p'&&'18'.includes(sq[1])))continue;
    const g=new Chess(fen);
    if(g.put({type,color:colour},sq)&&g.isCheckmate())found.push(sq);
  }
  return found;
}

export function normalisePack(pack){
  if(!pack||!Array.isArray(pack.puzzles))throw Error('This file is not a puzzle pack: it has no "puzzles" list.');
  const puzzles=[],seen=new Set();let skipped=0;
  for(const p of pack.puzzles){
    try{
      const id=String(p.id);
      if(p.id==null||seen.has(id))throw Error('missing or duplicate id');
      const common={...p,id,chapter:String(p.chapter||'Other')};
      if(p.type==='placement'){
        if(!/^[wb][pnbrq]$/i.test(p.place))throw Error('bad piece');
        const place=p.place.toLowerCase(),g=new Chess(p.fen);
        // "win" exercises cannot be computed, so the pack states the square; mates are always worked out.
        const solution=p.goal==='win'?[p.solution].flat().filter(sq=>SQUARES.includes(sq)&&!g.get(sq)):placementSquares(p.fen,place);
        if(!solution.length)throw Error('no solution');
        puzzles.push({...common,place,solution,line:[],san:[],accepted:[]});
      }else{
        const g=new Chess(p.fen);
        if(!Array.isArray(p.line)||!p.line.length)throw Error('no line');
        const san=p.line.map(m=>play(g,m).san);
        if(p.mate&&!g.isCheckmate())throw Error('line does not end in mate');
        const accepted=Array.isArray(p.accepted)?p.accepted.map(String):[];
        puzzles.push({...common,san,accepted:[...new Set([p.line[0],...accepted])]});
      }
      seen.add(id);
    }catch{skipped++}
  }
  if(!puzzles.length)throw Error('No playable positions in this pack.');
  return {title:String(pack.title||'Private puzzle pack'),puzzles,skipped};
}

/* ---------- spaced repetition ---------- */

export function nextRecord(r,{success,clean,mistakes=0,seconds=0},now=Date.now()){
  const early=clean&&r.streak>0&&r.due>now;      // repeating early must not stretch the interval
  const streak=clean?(early?r.streak:(r.streak||0)+1):0;
  const due=early?r.due:clean?now+INTERVALS[Math.min(4,streak-1)]*DAY:now+15*60000;
  return {...r,attempts:(r.attempts||0)+1,first:(r.first||0)+(clean?1:0),success:(r.success||0)+(success?1:0),
    solved:!!(r.solved||success),mistakes:(r.mistakes||0)+mistakes,seconds:(r.seconds||0)+seconds,streak,due};
}

export function cleanRecords(obj){
  const out={};
  if(!obj||typeof obj!=='object'||Array.isArray(obj))return out;
  for(const [k,r] of Object.entries(obj)){
    if(!r||typeof r!=='object'||Array.isArray(r))continue;
    const c={solved:!!r.solved};
    for(const f of ['attempts','first','success','mistakes','seconds','streak','due'])if(Number.isFinite(r[f])&&r[f]>=0)c[f]=r[f];
    if(c.attempts)out[k]=c;
  }
  return out;
}

/* ---------- grading alternatives ---------- */

// Engine score {t:'cp'|'mate',v} to one comparable number, from the same point of view.
export const toCp=s=>s.t==='cp'?s.v:s.v>0?10000-s.v:-10000-s.v;
// Both scores are from the solver's side, taken after the move. movesLeft counts solver moves including this one.
export function gradeAlternative(alt,book,mate,movesLeft){
  if(mate)return alt.t==='mate'&&alt.v>0&&alt.v<=movesLeft-1;
  const a=toCp(alt),b=toCp(book);
  if(b>=150)return a>=150&&a>=Math.min(b,900)-60;
  return a>=b-30;
}

/* ---------- evaluation bar ---------- */

// The result of a finished game as a score from White's side, or null while it goes on.
export const gameResult=g=>g.isCheckmate()?{t:'end',v:g.turn()==='w'?-1:1}:g.isDraw()?{t:'end',v:0}:null;
// Stockfish may crash on an illegal position in which the side to move could take the king.
export const engineSafe=g=>{const us=g.turn(),king=g.findPiece({type:'k',color:us==='w'?'b':'w'})[0];return !!king&&!g.isAttacked(king,us)};
// Score from White's side -> {white: % of the bar that is white, label, ahead:'w'|'b'}. Only a forced mate or a finished game fills the bar.
export function evalView({t,v}){
  const ahead=v<0?'b':'w';
  if(t==='end')return {white:50+50*v,label:v>0?'1-0':v<0?'0-1':'½',ahead};
  if(t==='mate')return {white:v>0?100:0,label:'M'+Math.abs(v),ahead};
  const white=100/(1+Math.exp(-0.00368208*v)),pawns=Math.abs(v)/100;   // centipawns to winning chances
  return {white:Math.max(4,Math.min(96,white)),label:pawns>=9.95?String(Math.round(pawns)):pawns.toFixed(1),ahead};
}

/* ---------- move list ---------- */

export function moveText(fen,sans){
  const parts=fen.split(' ');let n=+parts[5]||1,white=parts[1]==='w';
  return sans.map((s,i)=>{const t=white?n+'. '+s:(i===0?n+'... '+s:s);if(!white)n++;white=!white;return t}).join(' ');
}

/* ---------- explanations ---------- */

const DIRS={b:[[1,1],[1,-1],[-1,1],[-1,-1]],r:[[1,0],[-1,0],[0,1],[0,-1]]};DIRS.q=[...DIRS.b,...DIRS.r];
function lineTargets(g,from,type,us){
  const out=[],f0=from.charCodeAt(0)-97,r0=+from[1];
  for(const [df,dr] of DIRS[type]||[]){
    const hit=[];let f=f0+df,r=r0+dr;
    while(f>=0&&f<8&&r>0&&r<9&&hit.length<2){const sq='abcdefgh'[f]+r,p=g.get(sq);if(p)hit.push({...p,sq});f+=df;r+=dr}
    if(hit.length===2&&hit.every(p=>p.color!==us))out.push(hit);
  }
  return out;
}
const list=a=>a.length<2?a.join(''):a.slice(0,-1).join(', ')+' and '+a.at(-1);
const at=p=>NAMES[p.type]+' on '+p.sq;

export function explain(p){
  if(p.type==='placement'){
    const who=side(p.place[0]==='w'?'b':'w');
    if(p.goal==='win')return ['The '+NAMES[p.place[1]]+' on '+list(p.solution)+' gives '+side(p.place[0])+' a winning position. Try it in Analysis to see why.'];
    return ['With the '+NAMES[p.place[1]]+' on '+list(p.solution)+', '+who+'’s king is in check and has no legal reply.'];
  }
  const g=new Chess(p.fen),us=g.turn(),them=us==='w'?'b':'w',out=[];
  const material=()=>g.board().flat().reduce((s,x)=>x&&x.type!=='k'?s+(x.color===us?1:-1)*VALUES[x.type]:s,0);
  const start=material();
  p.line.forEach((code,i)=>{
    const mv=play(g,code);if(i%2)return;
    const bits=[],type=mv.promotion||mv.piece,king=g.findPiece({type:'k',color:them})[0];
    if(mv.promotion)bits.push((mv.promotion==='q'?'promotes to a queen':'underpromotes to a '+NAMES[mv.promotion]));
    const reply=p.line[i+1];
    if(mv.captured)bits.push('captures the '+NAMES[mv.captured]);
    if(reply&&reply.slice(2,4)===mv.to&&VALUES[mv.piece]>VALUES[mv.captured||'p'])bits.push('offers the '+NAMES[type]+' as a sacrifice');
    if(g.isCheckmate())bits.push('is checkmate: the king on '+king+' has no safe square, block or capture');
    else if(g.isStalemate())bits.push('leaves '+side(them)+' in stalemate');
    else{
      if(g.isCheck()){
        const by=g.attackers(king,us);
        bits.push(by.length>1?'gives double check, so the king must move':by[0]!==mv.to?'uncovers check from the '+NAMES[g.get(by[0]).type]+' on '+by[0]:'gives check');
      }
      const hits=[],taken=reply&&reply.slice(2,4)===mv.to;   // a piece that is captured next threatens nothing
      if(!taken)for(const sq of SQUARES){const t=g.get(sq);if(t?.color===them&&g.attackers(sq,us).includes(mv.to)&&(VALUES[t.type]>VALUES[type]||!g.attackers(sq,them).length)&&t.type!=='p')hits.push({...t,sq})}
      if(hits.length>1)bits.push('attacks the '+list(hits.map(at))+' at once');
      else if(!taken)for(const [a,b] of lineTargets(g,mv.to,type,us)){
        if(b.type==='p'||a.type==='p')continue;
        if(VALUES[a.type]<VALUES[b.type]){bits.push('pins the '+at(a)+' to the '+at(b));break}
        if(VALUES[a.type]>VALUES[b.type]&&VALUES[a.type]>VALUES[type]){bits.push('skewers the '+at(a)+' against the '+at(b));break}
      }
    }
    out.push(mv.san+' '+(bits.length?list(bits):'improves the '+NAMES[mv.piece]+' and keeps the threats alive')+'.');
  });
  if(!g.isGameOver()){
    const gain=material()-start;
    if(gain>0)out.push(side(us)+' comes out '+gain+' point'+(gain===1?'':'s')+' of material better over this line.');
  }
  return out;
}

/* ---------- variation tree and PGN ---------- */

export function newTree(fen=new Chess().fen()){return {root:{fen,san:null,uci:null,parent:null,children:[]},headers:{}}}
export function addMove(node,mv){
  const code=uci(mv),old=node.children.find(c=>c.uci===code);if(old)return old;
  const child={fen:mv.after,san:mv.san,uci:code,parent:node,children:[]};node.children.push(child);return child;
}
export function pathTo(node){const path=[];for(let n=node;n.parent;n=n.parent)path.unshift(n);return path}
// Replay from the root so that repetition is detected.
export function gameAt(tree,node){const g=new Chess(tree.root.fen);for(const n of pathTo(node))play(g,n.uci);return g}
export const lastOf=node=>{while(node.children.length)node=node.children[0];return node};

export function parsePgn(text){
  const headers={};
  const body=text.replace(/^\s*\[(\w+)\s+"((?:[^"\\]|\\.)*)"\]\s*$/gm,(_,k,v)=>{headers[k]=v.replace(/\\(.)/g,'$1');return ''});
  const tree=newTree(headers.FEN?new Chess(headers.FEN).fen():undefined);tree.headers=headers;
  const tokens=body.match(/\{[^}]*\}|;[^\n]*|\(|\)|[^\s(){};]+/g)||[];
  let node=tree.root,moves=0;const stack=[];
  for(let t of tokens){
    if(t[0]==='{'||t[0]===';'||t[0]==='$')continue;
    if(t==='('){if(!node.parent)throw Error('Variation before the first move.');stack.push(node);node=node.parent;continue}
    if(t===')'){if(!stack.length)throw Error('Unbalanced brackets in PGN.');node=stack.pop();continue}
    if(/^(1-0|0-1|1\/2-1\/2|\*)$/.test(t)){if(stack.length)continue;break}
    t=t.replace(/^\d+\.*/,'').replace(/^\.+/,'').replace(/[!?]+$/,'');if(!t)continue;
    let mv;try{mv=new Chess(node.fen).move(t.replace(/^0-0-0/,'O-O-O').replace(/^0-0/,'O-O'))}catch{throw Error('Cannot play "'+t+'" after '+(node.san||'the starting position')+'.')}
    node=addMove(node,mv);moves++;
  }
  if(stack.length)throw Error('Unbalanced brackets in PGN.');
  if(!moves&&!Object.keys(headers).length)throw Error('No moves found.');
  return tree;
}

// Flat token list for display and export: {san,node,num} | '(' | ')'
export function treeTokens(tree){
  const out=[];
  const emit=(n,force)=>{const [, turn,,,,num]=n.parent.fen.split(' ');out.push({node:n,san:n.san,num:turn==='w'?num+'.':force?num+'...':''})};
  const walk=(node,force)=>{
    while(node.children.length){
      const [main,...alts]=node.children;emit(main,force);force=false;
      for(const v of alts){out.push('(');emit(v,true);walk(v,false);out.push(')');force=true}
      node=main;
    }
  };
  walk(tree.root,true);return out;
}
export function toPgn(tree){
  const start=new Chess().fen(),h={...tree.headers};const tag=h.Result;for(const k of ['SetUp','FEN','Result'])delete h[k];
  if(tree.root.fen!==start){h.SetUp='1';h.FEN=tree.root.fen}
  const g=gameAt(tree,lastOf(tree.root));
  const result=g.isCheckmate()?(g.turn()==='w'?'0-1':'1-0'):g.isDraw()?'1/2-1/2':tag||'*';h.Result=result;
  const head=Object.entries(h).map(([k,v])=>'['+k+' "'+String(v).replace(/(["\\])/g,'\\$1')+'"]').join('\n');
  const moves=treeTokens(tree).map(t=>typeof t==='string'?t:(t.num?t.num+' ':'')+t.san).join(' ').replace(/\( /g,'(').replace(/ \)/g,')');
  return head+'\n\n'+(moves?moves+' ':'')+result;
}

/* ---------- openings ---------- */

export function parseLine(text){
  const tree=parsePgn(text),out=[];let n=tree.root;
  while(n.children.length){n=n.children[0];out.push(n.san)}
  if(!out.length)throw Error('Enter at least one move.');
  if(tree.root.fen!==new Chess().fen())throw Error('Repertoire lines must begin from the normal starting position.');
  return out;
}
export const startsWith=(line,prefix)=>prefix.every((m,i)=>line[i]===m);
