import {Chess} from './vendor/chess.js';
import * as C from './core.js';
import {Engine} from './engine.js';
import {read,write,allPacks,savePack,deletePack,updateSync} from './store.js';
import {connectSync} from './sync.js';
import {githubExchange} from './github.js';
import {OPENINGS} from './openings.js';
import {DEMO} from './demo.js';

const $=id=>document.getElementById(id), $$=q=>[...document.querySelectorAll(q)];
const text=(id,v)=>{$(id).textContent=v};
const make=(tag,cls,txt)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(txt!=null)e.textContent=txt;return e};
const side=c=>c==='w'?'White':'Black';
const GLYPH={p:'♟',n:'♞',b:'♝',r:'♜',q:'♛',k:'♚'};
const pieceEl=(type,colour)=>make('span','piece '+(colour==='w'?'white':'black'),GLYPH[type]+'\uFE0E');
const CONCEPTS={
'Mate in one':'Look for checks that cover every escape square. A checkmate means the king has no legal escape, capture or block.',
'Mate in two':'Calculate a forcing first move and consider every defence before choosing the final mating move.',
'Mate in three':'Work backwards from the ideal mating position. Check all responses after each forcing move.',
'Mate in four':'Keep track of escape squares and forcing replies for a complete four-move calculation.',
'Missing piece':'Find the squares the king can still reach, then place the piece where it gives check and covers all of them.',
'Winning material':'Look for loose pieces and forcing moves. Compare what each side has captured at the end of the line.',
'Double attack':'One move threatens two targets. Look for a valuable piece and a king or mating threat.',
'Discovered attack':'Move a blocking piece to open a line of attack from another piece.',
'Discovered check':'Uncover a checking line by moving another piece, which may create an additional threat.',
'Double check':'Two pieces check the king simultaneously. The defender must move the king.',
'Pin':'A piece cannot move without exposing a more valuable piece behind it. An absolute pin involves the king.',
'Skewer':'Attack a valuable piece along a line so that moving it exposes a second target.',
'Deflection':'Force a defender away from the square or piece it protects.',
'Decoy sacrifice':'Lure a piece onto a vulnerable square, often through a sacrifice.',
'Promotion':'Calculate pawn advances and all four possible promotion pieces.',
'Drawing tactics':'Look for stalemate, perpetual check or other ways to save a seemingly lost position.',
'Curiosities':'Unusual positions: surprise wins, studies and missed chances. Think beyond the familiar patterns.',
'Mixed tactics · White':'Start with checks, captures and threats; identify the tactical pattern before calculating.',
'Mixed tactics · Black':'Calculate Black’s forcing moves from Black’s perspective.',
'Mate in five or more':'Every move must keep the king in the net. Look for checks first, then for quiet moves that leave no defence.',
'Best move':'Compare your candidate moves and ask what the opponent wants. The answer may be a quiet move, a defence or an endgame technique.'
};
const engine=new Engine(globalThis.KS_ENGINE_URL||'./vendor/stockfish-19-lite-single.js');
let view='train';

/* ---------- board ---------- */

const promotionChoice=colour=>new Promise(resolve=>{
  const d=$('promotion'),row=$('promoRow');let picked=null;row.replaceChildren();
  for(const t of 'qrbn'){const b=make('button');b.setAttribute('aria-label',C.NAMES[t]);b.append(pieceEl(t,colour));b.onclick=()=>{picked=t;d.close()};row.append(b)}
  $('promoCancel').onclick=()=>d.close();d.onclose=()=>resolve(picked);d.showModal();
});
async function pickMove(game,from,to){
  const ms=game.moves({square:from,verbose:true}).filter(m=>m.to===to);
  if(ms.length<2)return ms[0]||null;
  const p=await promotionChoice(game.turn());return ms.find(m=>m.promotion===p)||null;
}
let suppressClick=false;
function startDrag(e,el,sq,choose){
  if(e.button)return;
  const piece=e.currentTarget,x0=e.clientX,y0=e.clientY;let ghost=null;
  const move=ev=>{
    if(ev.pointerId!==e.pointerId)return;
    if(!ghost&&Math.hypot(ev.clientX-x0,ev.clientY-y0)>6){ghost=piece.cloneNode(true);ghost.classList.add('ghost');ghost.style.fontSize=getComputedStyle(piece).fontSize;document.body.append(ghost);piece.classList.add('dragging')}
    if(ghost){ghost.style.left=ev.clientX+'px';ghost.style.top=ev.clientY+'px'}
  };
  const end=ev=>{
    if(ev.pointerId!==e.pointerId)return;
    removeEventListener('pointermove',move);removeEventListener('pointerup',end);removeEventListener('pointercancel',end);
    if(!ghost)return;
    ghost.remove();piece.classList.remove('dragging');suppressClick=true;setTimeout(()=>{suppressClick=false},0);
    if(ev.type==='pointerup'){const t=document.elementFromPoint(ev.clientX,ev.clientY)?.closest('.sq');if(t&&el.contains(t)&&t.dataset.square!==sq)choose(t.dataset.square,sq)}
  };
  addEventListener('pointermove',move);addEventListener('pointerup',end);addEventListener('pointercancel',end);
}
function drawBoard(el,game,{selected=null,flip=false,last=null,hints=[],choose,active=true}){
  const focused=el.contains(document.activeElement)?document.activeElement.dataset.square:null;
  const legal=selected?game.moves({square:selected,verbose:true}).map(m=>m.to):[];
  const tab=focused||selected||(flip?'h8':'a1');
  el.replaceChildren();
  for(let r=0;r<8;r++)for(let c=0;c<8;c++){
    const f=flip?7-c:c,rank=flip?r+1:8-r,sq='abcdefgh'[f]+rank,p=game.get(sq);
    const b=make('button','sq '+((f+rank)%2?'dark':'light')+(selected===sq?' selected':'')+(legal.includes(sq)?' legal':'')+(p?' occupied':'')+(last?.includes(sq)?' last':'')+(hints.includes(sq)?' hint':''));
    b.dataset.square=sq;b.tabIndex=sq===tab?0:-1;
    b.setAttribute('aria-label',sq+(p?' '+side(p.color).toLowerCase()+' '+C.NAMES[p.type]:'')+(legal.includes(sq)?', legal move':''));
    if(p){const s=pieceEl(p.type,p.color);if(active&&p.color===game.turn())s.addEventListener('pointerdown',e=>startDrag(e,el,sq,choose));else s.classList.add('fixed');b.append(s)}
    b.onclick=()=>{if(!suppressClick)choose(sq)};
    if(c===0)b.append(make('span','coord rank',rank));
    if(r===7)b.append(make('span','coord file',sq[0]));
    el.append(b);
  }
  if(focused)el.querySelector('[data-square='+focused+']').focus();
}
for(const id of ['board','analysisBoard','openingBoard'])$(id).addEventListener('keydown',e=>{
  const d={ArrowLeft:-1,ArrowRight:1,ArrowUp:-8,ArrowDown:8}[e.key];if(!d||e.altKey||e.ctrlKey||e.metaKey)return;
  e.preventDefault();e.stopPropagation();
  const all=[...$(id).children],i=all.indexOf(document.activeElement),j=i+d;
  if(i<0||j<0||j>63||(Math.abs(d)===1&&(i>>3)!==(j>>3)))return;
  all[i].tabIndex=-1;all[j].tabIndex=0;all[j].focus();
});

/* ---------- evaluation bar ---------- */

// Follows the position on its board by itself. The last value stays until the engine has a new one, so the bar glides.
const evalCache=new Map();                   // fen -> finished score from White's side
let showEval=read('ks-eval',true);
class EvalBar{
  constructor(id,view){this.el=$(id);this.fill=this.el.querySelector('div');this.label=this.el.querySelector('span');this.view=view;this.fen=null;this.ctl=null}
  cancel(){const c=this.ctl;this.ctl=null;c?.abort()}
  clear(note='Engine evaluation'){this.cancel();this.fen=null;this.fill.style.height='50%';this.label.textContent='';this.describe(note)}
  describe(s){this.el.title=s;this.el.setAttribute('aria-label',s)}
  show(score){
    const {white,label,ahead}=C.evalView(score);
    this.fill.style.height=white+'%';this.label.textContent=label;this.el.classList.toggle('black-ahead',ahead==='b');
    this.describe(score.t==='end'?'Result: '+(label==='½'?'draw':label):score.t==='mate'?side(ahead)+' mates in '+Math.abs(score.v):'Evaluation: '+(score.v>0?'+':'')+(score.v/100).toFixed(2)+' (White’s view)');
  }
  update(game,flip){
    this.el.classList.toggle('flipped',flip);
    if(!showEval||view!==this.view)return;
    const fen=game.fen(),end=C.gameResult(game);
    if(end){this.cancel();this.fen=fen;this.show(end);return}
    if(fen===this.fen)return;
    this.cancel();
    if(!C.engineSafe(game)){this.clear('This position cannot be evaluated');this.fen=fen;return}
    this.fen=fen;
    if(evalCache.has(fen))this.show(evalCache.get(fen));else this.search(fen,game.turn()==='w'?1:-1);
  }
  async search(fen,sign){
    const ctl=this.ctl=new AbortController(),white=s=>({t:s.t,v:s.v*sign});
    try{
      const r=await engine.run(fen,{depth:18,movetime:2500,background:true,signal:ctl.signal,onInfo:({score,depth})=>{if(this.ctl===ctl&&(depth>=6||score.t==='mate'))this.show(white(score))}});
      if(this.ctl!==ctl)return;
      this.ctl=null;
      if(r.aborted){                         // another engine job took over: carry on after it, or when this board is next shown
        if(view===this.view&&showEval)this.search(fen,sign);else this.fen=null;
      }else if(r.score){if(evalCache.size>500)evalCache.clear();evalCache.set(fen,white(r.score));this.show(white(r.score))}
    }catch(e){if(this.ctl===ctl){this.clear('Engine unavailable: '+e.message);this.fen=fen}}
  }
}
const trainBar=new EvalBar('evalTrack','train'),analysisBar=new EvalBar('analysisEvalTrack','analysis');
function setEval(on){
  showEval=on;write('ks-eval',on);document.body.classList.toggle('no-eval',!on);
  for(const id of ['evalBtn','analysisEval'])$(id).setAttribute('aria-pressed',on);
  if(!on){trainBar.clear();analysisBar.clear()}else if(view==='train'&&puzzle)render();else if(view==='analysis')renderA();
}

/* ---------- library ---------- */

const packs=new Map();                       // title -> {pack, builtin}
let pack,progress=C.cleanRecords(read('ks-progress',{}));
let showFlagged=read('ks-flagged',false);
const key=p=>pack.title+'::'+p.id, record=p=>progress[key(p)]||{};
const usable=()=>showFlagged?pack.puzzles:pack.puzzles.filter(p=>p.quality!=='suspect');
const due=p=>{const r=record(p);return !!r.due&&r.due<=Date.now()};
const chapters=()=>[...new Set(usable().map(p=>p.chapter))];
const saveProgress=()=>{if(!write('ks-progress',progress))feedback('Browser storage is full or blocked. Export your progress to keep it.','bad')};

async function loadLibrary(){
  const add=(raw,builtin)=>{const p=C.normalisePack(raw);packs.set(p.title,{pack:p,builtin})};
  add(DEMO,true);
  const built=globalThis.KS_PRIVATE_PACKS||[];for(const p of built)add(p,true);
  const legacy=read('ks-pack',null);          // version 1 kept a single pack in localStorage
  try{
    if(legacy&&!packs.has(String(legacy.title)))await savePack(C.normalisePack(legacy));
    if(legacy)localStorage.removeItem('ks-pack');
    for(const p of await allPacks())if(!packs.get(p.title)?.builtin)try{add(p,false)}catch{}
  }catch{if(legacy&&!packs.has(String(legacy.title)))try{add(legacy,false)}catch{}}
  const want=read('ks-active',null),titles=[...packs.keys()];
  openPack(packs.has(want)?want:legacy&&packs.has(String(legacy.title))?String(legacy.title):built.length?titles[1]:titles[0]);
}
function openPack(title){
  closePuzzle();pack=packs.get(title).pack;write('ks-active',title);
  const lib=$('library');lib.replaceChildren(...[...packs.keys()].map(t=>new Option(t,t)));lib.value=title;
  $('removePack').hidden=packs.get(title).builtin;
  chapter=ALL;reviewMode=false;refreshSelectors();load(0);updateDashboard();
}

/* ---------- training ---------- */

const ALL='All chapters';
let chapter=ALL,list=[],idx=0,puzzle=null,g=null,selected=null,flipped=false,highlight=[],step=0,hintCount=0,mistakes=0,finished=false,revealed=false,busy=false,seconds=0,history=[],cursor=0,reviewMode=false,epoch=0;

function feedback(msg,kind=''){text('feedback',msg);$('feedback').className='feedback '+kind}
function refreshSelectors(){
  if(!chapters().includes(chapter))chapter=ALL;
  $('chapter').replaceChildren(...[ALL,...chapters()].map(c=>new Option(c,c)));$('chapter').value=chapter;
  const n=pack.puzzles.filter(p=>p.quality==='suspect').length;
  $('flaggedWrap').classList.toggle('hidden',!n);$('showFlagged').checked=showFlagged;text('flaggedLabel','Include '+n+' flagged');
  text('sourceLabel',usable().length+' exercises');refreshList();
}
function refreshList(){
  const base=usable().filter(p=>chapter===ALL||p.chapter===chapter);
  list=reviewMode?usable().filter(due):base;if(!list.length){reviewMode=false;list=base}
  $('puzzleNum').replaceChildren(...list.map(p=>new Option('#'+p.id+(record(p).solved?' ✓':''),p.id)));
}
function markSelectors(){for(const o of $('puzzleNum').options){const p=list.find(x=>x.id===o.value);o.textContent='#'+p.id+(record(p).solved?' ✓':'')}}
function saveResult(success){
  const result={success,clean:success&&!mistakes&&!revealed&&!hintCount,mistakes,seconds};
  const at=Date.now();
  progress[key(puzzle)]=C.nextRecord(record(puzzle),result,at);
  if(syncClient)syncClient.save({type:'progress',key:key(puzzle),at,...result});
  else saveProgress();
  markSelectors();updateDashboard();
}
// Leaving after a mistake or a hint counts as an unsuccessful attempt; just looking does not.
function closePuzzle(){if(puzzle&&!finished&&(mistakes||hintCount))saveResult(false);puzzle=null}
function load(i){
  closePuzzle();epoch++;idx=(i+list.length)%list.length;puzzle=list[idx];
  g=new Chess(puzzle.fen);step=0;selected=null;highlight=[];mistakes=0;hintCount=0;finished=false;revealed=false;busy=false;seconds=0;history=[];cursor=0;
  const placing=puzzle.type==='placement',mover=placing?puzzle.place[0]:g.turn();
  flipped=mover==='b';$('puzzleNum').value=puzzle.id;
  text('exerciseLabel','EXERCISE #'+puzzle.id+(puzzle.page?' · PDF PAGE '+puzzle.page:''));
  text('taskTitle',placing?'Place the missing piece':puzzle.mate?'Mate in '+(['','one','two','three','four'][puzzle.mate]||puzzle.mate):puzzle.task||'Find the tactical move');
  text('taskText',placing?(puzzle.goal==='win'?side(mover)+' must be winning':side(g.turn())+' must be in checkmate'):side(mover)+' to move · '+puzzle.chapter);
  $('placeRow').classList.toggle('hidden',!placing);
  if(placing){$('placePiece').replaceWith(Object.assign(pieceEl(puzzle.place[1],mover),{id:'placePiece'}));text('placeText','Tap the square for the '+side(mover).toLowerCase()+' '+C.NAMES[puzzle.place[1]]+'.')}
  text('sourceNote',puzzle.confidence||(packs.get(pack.title).builtin?'Original demo position':''));
  text('statusPill',puzzle.quality==='suspect'?'FLAGGED':'READY');$('hintBtn').disabled=$('solutionBtn').disabled=false;
  text('explanation',CONCEPTS[puzzle.chapter]||(/^Endgames/.test(puzzle.chapter)?'Activate your king, look for the opposition, and watch for stalemate and promotion tricks.':'Look at checks, captures and threats, then choose the strongest move.'));text('timer','00:00');
  feedback(placing?'Where does the '+C.NAMES[puzzle.place[1]]+(puzzle.goal==='win'?' win the game?':' give checkmate?'):'Select a piece to see its legal moves.');
  trainBar.clear();render();updateChapter();
}
function shownGame(){if(cursor===history.length)return g;const s=new Chess(puzzle.fen);for(const m of history.slice(0,cursor))C.play(s,m.uci);return s}
function render(){
  const shown=shownGame(),live=cursor===history.length,mv=cursor?history[cursor-1].uci:null;
  const mine=puzzle.type==='placement'?puzzle.place[0]:puzzle.fen.split(' ')[1],top=flipped?'w':'b';
  drawBoard($('board'),shown,{selected:live?selected:null,flip:flipped,last:mv?[mv.slice(0,2),mv.slice(2,4)]:null,hints:live?highlight:[],choose,active:live&&!finished&&!busy&&puzzle.type!=='placement'});
  text('topName',side(top));text('topRole',top===mine?'You':'Opponent');text('bottomName',side(top==='w'?'b':'w'));text('bottomRole',top===mine?'Opponent':'You');
  trainBar.update(shown,flipped);
  text('turn',shown.isCheckmate()?'Checkmate':shown.isStalemate()?'Stalemate':side(shown.turn())+' to move'+(shown.isCheck()?' · Check':''));
  text('moves',C.moveText(puzzle.fen,history.map(x=>x.san))||'No moves yet');
  $('firstMove').disabled=$('prevMove').disabled=cursor===0;$('nextMove').disabled=$('lastMove').disabled=live;
}
function apply(code){const mv=C.play(g,code);history.push({uci:C.uci(mv),san:mv.san});cursor=history.length;selected=null;highlight=[]}
async function choose(sq,drag){
  if(finished||busy||cursor!==history.length)return;
  if(puzzle.type==='placement')return place(sq);
  const from=drag||selected;
  if(from&&from!==sq){const token=epoch,m=await pickMove(g,from,sq);if(token!==epoch)return;if(m)return attempt(C.uci(m))}
  selected=g.get(sq)?.color===g.turn()&&sq!==selected?sq:null;render();
}
function place(sq){
  if(g.get(sq)){feedback('That square is occupied. Choose an empty square.');return}
  if(puzzle.solution.includes(sq)){putPiece(sq);finish(true);return}
  mistakes++;feedback('A '+C.NAMES[puzzle.place[1]]+' on '+sq+(puzzle.goal==='win'?' does not win. Look for a double attack or a pin.':' is not checkmate. Which escape squares are still free?'),'bad');
}
function putPiece(sq){g.put({type:puzzle.place[1],color:puzzle.place[0]},sq);highlight=[sq]}
function finish(success,note){
  finished=true;busy=false;selected=null;$('hintBtn').disabled=$('solutionBtn').disabled=true;
  text('statusPill',success?'SOLVED':'REVEALED');
  feedback(success?note||(g.isCheckmate()?'Checkmate! Nicely calculated.':puzzle.type==='placement'?'Correct! That is the winning square.':'Correct! You completed the training line.'):'Solution revealed. This exercise will come back for review.',success?'good':'');
  saveResult(success);showExplanation();render();
}
function showExplanation(){
  const box=$('explanation');box.replaceChildren();
  if(puzzle.type!=='placement')box.append(make('strong','','Solution: '+C.moveText(puzzle.fen,puzzle.san)));
  const ul=make('ul');for(const s of C.explain(puzzle))ul.append(make('li','',s));box.append(ul);
}
async function attempt(code){
  const token=epoch,expected=puzzle.line[step];
  if(code!==expected){
    const probe=new Chess(g.fen()),san=C.play(probe,code).san;
    const accept=note=>{apply(code);finish(true,note)};
    if(puzzle.mate&&probe.isCheckmate())return accept('Checkmate! Nicely calculated.');
    const book=puzzle.san[step];
    if(step===0&&puzzle.accepted.includes(code))return accept(san+' works too. The stored solution is '+book+'.');
    busy=true;selected=null;highlight=[];render();feedback('Checking '+san+' with Stockfish…');
    let same=false,failed=false;
    try{same=await isAsGood(probe,expected)}catch{failed=true}
    if(token!==epoch)return;
    busy=false;
    if(same)return accept(san+' is just as strong. The stored solution is '+book+'.');
    mistakes++;feedback(failed?san+' is not the stored solution. Stockfish is unavailable, so alternatives cannot be checked.':san+' is not strong enough here. Look for a more forcing move.','bad');render();return;
  }
  apply(code);step++;
  if(step>=puzzle.line.length||g.isGameOver())return finish(true);
  busy=true;feedback('Correct. Watch the reply.','good');render();
  setTimeout(()=>{if(token!==epoch)return;busy=false;apply(puzzle.line[step]);step++;if(step>=puzzle.line.length||g.isGameOver())finish(true);else{feedback('Your turn: continue the line.','good');render()}},380);
}
async function isAsGood(after,expected){
  const flip=s=>({t:s.t,v:-s.v}),movesLeft=puzzle.mate?puzzle.mate-step/2:0;
  const scoreOf=async game=>{
    if(game.isCheckmate())return {t:'cp',v:10000};
    if(game.isDraw())return {t:'cp',v:0};
    const r=await engine.run(game.fen(),{nodes:250000});if(!r.score)throw Error('No score');return flip(r.score);
  };
  const alt=await scoreOf(after);
  if(puzzle.mate)return C.gradeAlternative(alt,null,true,movesLeft);
  const b=new Chess(g.fen());C.play(b,expected);return C.gradeAlternative(alt,await scoreOf(b),false,0);
}
function hint(){
  if(finished||busy)return;cursor=history.length;hintCount++;const first=hintCount%2===1;
  if(puzzle.type==='placement'){
    const king=g.findPiece({type:'k',color:g.turn()})[0],s=puzzle.solution[0];
    highlight=first?[king]:[s];feedback(first?(puzzle.goal==='win'?'Look for a square that attacks or pins something near the king on '+king+'.':'Count the squares the king on '+king+' can still reach.'):'Try '+s+'.');
  }else{
    const m=puzzle.line[step];highlight=first?[m.slice(0,2)]:[m.slice(0,2),m.slice(2,4)];
    feedback(first?'Consider the '+C.NAMES[g.get(m.slice(0,2)).type]+' on '+m.slice(0,2)+'.':'Consider moving to '+m.slice(2,4)+'.');
  }
  render();
}
function reveal(){
  if(finished)return;epoch++;revealed=true;cursor=history.length;
  if(puzzle.type==='placement')putPiece(puzzle.solution[0]);else while(step<puzzle.line.length)apply(puzzle.line[step++]);
  finish(false);
}
function stepTo(to){cursor=Math.max(0,Math.min(history.length,to));render()}

/* ---------- dashboard ---------- */

function updateChapter(){const n=list.filter(p=>record(p).solved).length;text('chapterProgress',n+' / '+list.length+' completed');$('chapterBar').style.width=100*n/list.length+'%'}
function row(name,middle,right){const r=make('div','progress-row');r.append(make('strong','',name),middle,right);return r}
function updateDashboard(){
  const all=usable(),recs=all.map(record),sum=f=>recs.reduce((s,x)=>s+(x[f]||0),0),ds=all.filter(due),attempts=sum('attempts');
  text('dueBadge',ds.length?'('+ds.length+')':'');if(puzzle)updateChapter();
  $('stats').replaceChildren(...[[recs.filter(x=>x.solved).length+'/'+all.length,'Solved'],[attempts?Math.round(sum('first')/attempts*100)+'%':'—','Clean solves per attempt'],[ds.length,'Due for review'],[Math.round(sum('seconds')/60)+'m','Training time']].map(([v,l])=>{const d=make('div','stat');d.append(make('strong','',v),make('small','',l));return d}));
  $('progressRows').replaceChildren();$('lessonGrid').replaceChildren();
  for(const c of chapters()){
    const pp=all.filter(p=>p.chapter===c),n=pp.filter(p=>record(p).solved).length;
    const bar=make('div','bar'),fill=make('i');fill.style.width=100*n/pp.length+'%';bar.append(fill);
    $('progressRows').append(row(c,bar,make('span','',n+'/'+pp.length)));
    const card=make('article','lesson-card'),b=make('button','primary','Practise →');
    b.onclick=()=>{chapter=c;reviewMode=false;refreshSelectors();const i=list.findIndex(p=>!record(p).solved);load(Math.max(0,i));show('train')};
    card.append(make('h2','',c),make('p','',CONCEPTS[c]||'Practise this tactical theme.'),make('small','',n+' of '+pp.length+' solved'),b);$('lessonGrid').append(card);
  }
  text('reviewHeading',ds.length+' exercise'+(ds.length===1?'':'s')+' due for review');$('startReview').disabled=!ds.length;
  $('reviewRows').replaceChildren(...ds.map(p=>{const b=make('button','secondary','Review');b.onclick=()=>review(p.id);return row('#'+p.id+' '+p.chapter,make('span','','Due now'),b)}));
}
function review(id){closePuzzle();chapter=ALL;reviewMode=true;refreshSelectors();load(id?Math.max(0,list.findIndex(p=>p.id===id)):0);show('train')}
function show(v){
  view=v;$$('.view').forEach(e=>e.classList.toggle('hidden',e.id!==v+'View'));
  $$('.nav').forEach(e=>{e.classList.toggle('active',e.dataset.view===v);e.toggleAttribute('aria-current',e.dataset.view===v)});
  text('pageTitle',{train:'Tactical training',lessons:'Lessons',openings:'Opening trainer',review:'Spaced review',progress:'Your progress',analysis:'Analysis & play'}[v]);text('crumb','PRACTICE / '+v.toUpperCase());
  updateDashboard();if(v==='train'&&puzzle)render();if(v==='analysis')renderA();if(v==='openings')renderO();
}
function download(name,obj){const u=URL.createObjectURL(new Blob([JSON.stringify(obj,null,2)],{type:'application/json'})),l=make('a');l.href=u;l.download=name;l.click();setTimeout(()=>URL.revokeObjectURL(u),2000)}
async function copy(s,btn){const old=btn.textContent;try{await navigator.clipboard.writeText(s);btn.textContent='Copied';setTimeout(()=>{btn.textContent=old},1200)}catch{prompt('Copy this text:',s)}}

/* ---------- analysis ---------- */

let tree=C.newTree(),node=tree.root,a=new Chess(),aSelected=null,aFlipped=false,thinking=0,job=0,thinkCtl=null;
const LEVELS={beginner:{skill:0,depth:2},easy:{skill:4,depth:5},medium:{skill:10,depth:9},strong:{skill:20,depth:16}};
function goTo(n){node=n;a=C.gameAt(tree,node);aSelected=null;cancelEngine();renderA()}
function setTree(t,n=t.root){tree=t;goTo(n);text('engineResult','Ready to analyse.')}
function cancelEngine(){job++;thinkCtl?.abort();thinkCtl=null;thinking=0}
function over(){return a.isCheckmate()?'Checkmate. '+side(a.turn()==='w'?'b':'w')+' wins.':a.isStalemate()?'Stalemate. The game is drawn.':a.isDraw()?'Draw by repetition, fifty moves or insufficient material.':''}
function renderA(){
  drawBoard($('analysisBoard'),a,{selected:aSelected,flip:aFlipped,last:node.uci?[node.uci.slice(0,2),node.uci.slice(2,4)]:null,choose:chooseA});
  analysisBar.update(a,aFlipped);
  text('analysisTurn',over()||side(a.turn())+' to move'+(a.isCheck()?' · Check':''));
  const box=$('analysisHistory');box.replaceChildren();let depth=0;
  for(const t of C.treeTokens(tree)){
    if(t==='('){depth++;box.append(make('span','var',' ( '));continue}if(t===')'){depth--;box.append(make('span','var',') '));continue}
    const b=make('button',(depth?'var ':'')+(t.node===node?'current':''),(t.num?t.num+' ':'')+t.san);b.onclick=()=>goTo(t.node);box.append(b);
  }
  if(!box.childNodes.length)box.textContent='No moves yet. Play a different move from any point to start a variation.';
  const cur=box.querySelector('.current');if(cur)box.scrollTop=cur.offsetTop-box.offsetTop-60;
  $('analysisStart').disabled=$('analysisPrev').disabled=$('analysisDelete').disabled=!node.parent;$('analysisNext').disabled=$('analysisEnd').disabled=!node.children.length;
  $('stopBtn').disabled=!thinking;$('analyseBtn').disabled=$('engineMove').disabled=!!thinking||a.isGameOver();
}
async function chooseA(sq,drag){
  const from=drag||aSelected,at=node;
  if(from&&from!==sq){const m=await pickMove(a,from,sq);if(node!==at)return;if(m){goTo(C.addMove(node,m));if($('autoEngine').checked&&!a.isGameOver())think(true);return}}
  aSelected=a.get(sq)?.color===a.turn()&&sq!==aSelected?sq:null;renderA();
}
function scoreText(s,turn){const v=s.v*(turn==='w'?1:-1);return s.t==='mate'?side(v>0?'w':'b')+' mates in '+Math.abs(v):(v>0?'+':'')+(v/100).toFixed(2)}
async function think(move){
  if(a.isGameOver())return;
  if(!C.engineSafe(a)){text('engineResult','This position is not legal: '+side(a.turn())+' is to move and could capture the king.');return}
  cancelEngine();const signal=(thinkCtl=new AbortController()).signal;const mine=++job,at=node,fen=a.fen(),turn=a.turn();thinking=mine;renderA();
  text('engineResult','Stockfish is calculating…');
  const report=({score,pv,depth})=>{
    if(mine!==job||!score)return;const t=new Chess(fen),sans=[];try{for(const c of pv.slice(0,8))sans.push(C.play(t,c).san)}catch{}
    text('engineResult','Evaluation (White’s view): '+scoreText(score,turn)+(depth?' · depth '+depth:'')+'\nBest line: '+C.moveText(fen,sans));
  };
  try{
    const r=await engine.run(fen,{...(move?LEVELS[$('level').value]:{depth:18,onInfo:report}),signal});
    if(mine!==job)return;thinking=0;
    if(move&&r.best){const mv=C.play(new Chess(fen),r.best);goTo(C.addMove(at,mv));text('engineResult','Stockfish played '+mv.san+'.'+(over()?' '+over():''))}else renderA();
  }catch(e){if(mine===job){thinking=0;renderA();text('engineResult','Engine unavailable: '+e.message)}}
}
function loadText(){
  const v=$('fenInput').value.trim();if(!v){text('engineResult','Paste a FEN or PGN first.');return}
  let t;try{if(/^[pnbrqkPNBRQK1-8]+(\/[pnbrqkPNBRQK1-8]+){7}(\s|$)/.test(v)){const f=v.split(/\s+/);t=C.newTree(new Chess([f[0],f[1]||'w',f[2]||'-',f[3]||'-',f[4]||'0',f[5]||'1'].join(' ')).fen())}else t=C.parsePgn(v)}
  catch(e){text('engineResult','Could not load that. '+e.message);return}
  setTree(t);text('engineResult','Loaded.');
}

/* ---------- openings ---------- */

let custom=read('ks-repertoire',[]),openingLog=C.cleanRecords(read('ks-openings',{})),opening=null,oMoves=[],oFlip=false,oSel=null,target=null,oMiss=0,oToken=0;
const validCustom=o=>o&&typeof o.name==='string'&&(o.side==='w'||o.side==='b')&&Array.isArray(o.lines)&&o.lines.length&&o.lines.every(l=>{try{C.parseLine(l);return true}catch{return false}});
custom=Array.isArray(custom)?custom.filter(validCustom):[];
const openings=()=>[...OPENINGS,...custom.map(o=>({...o,custom:true}))];
const oid=o=>(o.custom?'my::':'')+o.name, lineKey=l=>oid(opening)+'::'+l.join(' ');
const lines=()=>opening.lines.map(C.parseLine);
const drilling=()=>$('openingMode').value==='drill';
function oGame(){const x=new Chess();for(const m of oMoves)x.move(m);return x}
function oFeedback(m,k=''){text('openingFeedback',m);$('openingFeedback').className='feedback '+k}
function openingOptions(){
  $('opening').replaceChildren(...openings().map(o=>new Option((o.eco?o.eco+' · ':'★ ')+o.name+' ('+side(o.side)+')',oid(o))));
}
function fillOpenings(pick){openingOptions();setOpening(pick||oid(OPENINGS[0]))}
function setOpening(id){opening=openings().find(o=>oid(o)===id)||OPENINGS[0];$('opening').value=oid(opening);oFlip=opening.side==='b';restartO()}
function restartO(){
  oToken++;oMoves=[];oSel=null;oMiss=0;
  if(drilling()){                              // due or never-practised lines come first
    const rank=l=>openingLog[lineKey(l)]?.due||0;target=lines().sort((x,y)=>rank(x)-rank(y)||Math.random()-.5)[0];
    oFeedback('Play '+side(opening.side)+'’s repertoire moves from memory.');replyO();
  }else oFeedback('Choose a continuation, or play it on the board.');
  renderO();
}
function nextMoves(){const seen=new Map();for(const l of lines())if(l.length>oMoves.length&&C.startsWith(l,oMoves))seen.set(l[oMoves.length],(seen.get(l[oMoves.length])||0)+1);return seen}
function replyO(){
  const token=oToken;
  if(oMoves.length>=target.length){finishO();return}
  if(oGame().turn()===opening.side)return;
  setTimeout(()=>{if(token!==oToken)return;oMoves.push(target[oMoves.length]);if(oMoves.length>=target.length)finishO();renderO()},380);
}
function finishO(){
  const id=lineKey(target),at=Date.now(),result={success:true,clean:!oMiss,mistakes:oMiss,seconds:0};
  openingLog[id]=C.nextRecord(openingLog[id]||{},result,at);
  if(syncClient)syncClient.save({type:'openings',key:id,at,...result});
  else write('ks-openings',openingLog);
  oFeedback(oMiss?'Line complete with '+oMiss+' miss'+(oMiss===1?'':'es')+'. It will come back soon.':'Line complete from memory. Press Restart for the next one.',oMiss?'':'good');
}
async function chooseO(sq,drag){
  const x=oGame(),from=drag||oSel,token=oToken,n=oMoves.length;
  if(drilling()&&(x.turn()!==opening.side||n>=target.length))return;
  if(from&&from!==sq){const m=await pickMove(x,from,sq);if(token!==oToken||n!==oMoves.length)return;if(m){oSel=null;playO(m.san);return}}
  oSel=x.get(sq)?.color===x.turn()&&sq!==oSel?sq:null;renderO();
}
function playO(san){
  const known=nextMoves();
  if(!drilling()){
    if(known.has(san)){oMoves.push(san);oFeedback(nextMoves().size?'In your tree. Choose the next move.':'End of this line.','good')}else oFeedback(san+' is not in this opening’s lines. Use Analysis to explore it.','bad');
  }else if(known.has(san)){
    oMoves.push(san);if(!C.startsWith(target,oMoves))target=lines().find(l=>C.startsWith(l,oMoves));
    oFeedback('Correct.','good');replyO();
  }else{oMiss++;oFeedback(san+' is not the repertoire move here. The line continues '+target[oMoves.length]+'.','bad')}
  renderO();
}
function renderO(){
  const x=oGame(),v=x.history({verbose:true}).at(-1);
  drawBoard($('openingBoard'),x,{selected:oSel,flip:oFlip,last:v?[v.from,v.to]:null,choose:chooseO});
  text('openingTitle',opening.name);text('openingIdea',opening.idea||'Your own repertoire line.');text('openingMoves',C.moveText(new Chess().fen(),oMoves)||'No moves yet');
  const box=$('continuations');box.replaceChildren();$('contLabel').classList.toggle('hidden',drilling());box.classList.toggle('hidden',drilling());
  if(!drilling()){for(const [m,n] of nextMoves()){const b=make('button','secondary',m+(n>1?' · '+n+' lines':''));b.onclick=()=>{oSel=null;playO(m)};box.append(b)}if(!box.childNodes.length)box.textContent='End of this line.'}
  const ls=lines();text('openingStats',ls.filter(l=>openingLog[lineKey(l)]?.streak).length+'/'+ls.length+' lines known');
  $('openingBack').disabled=drilling()||!oMoves.length;$('customDelete').disabled=!opening.custom;
}
function saveCustom(){
  try{
    const name=$('customName').value.trim();if(!name)throw Error('Give the opening a name.');
    const line=C.parseLine($('customLine').value).join(' '),s=$('customSide').value;
    let o=custom.find(c=>c.name===name);
    if(o&&o.side!==s)throw Error('You already have an opening with that name for the other side.');
    if(!o)custom.push(o={name,side:s,lines:[]});if(!o.lines.includes(line))o.lines.push(line);
    if(syncClient)syncClient.save({type:'opening',entry:{name,side:s,lines:[line]}});
    else if(!write('ks-repertoire',custom))throw Error('Browser storage is full.');
    $('customLine').value='';fillOpenings('my::'+name);oFeedback('Line saved to '+name+'.','good');
  }catch(e){oFeedback(e.message,'bad')}
}

const on=(id,fn)=>{$(id).onclick=fn};

/* ---------- cross-device progress ---------- */

let syncClient,repository;
function syncStatus(message){
  text('syncStatus',message);
  text('syncBadge',message);
}
function showSnapshot(state){
  progress=state.progress;
  openingLog=state.openings;
  const changed=JSON.stringify(custom)!==JSON.stringify(state.repertoire);
  custom=state.repertoire;
  if(pack){markSelectors();updateDashboard()}
  if(changed&&opening){
    const id=oid(opening);
    if(!opening.custom||custom.some(c=>c.name===opening.name&&c.side===opening.side)){
      openingOptions();
      $('opening').value=id;
      opening=openings().find(o=>oid(o)===id);
      renderO();
    }else fillOpenings();
  }else if(opening&&view==='openings')renderO();
}
async function startSync(repo,token){
  const exchange=githubExchange(repo,token);
  const initial=Object.keys(progress).length||Object.keys(openingLog).length||custom.length
    ?{type:'restore',progress,openings:openingLog,repertoire:custom}:null;
  syncClient=await connectSync(repo,exchange,showSnapshot,syncStatus,initial);
  repository=repo;
  $('syncNow').hidden=false;
  text('connectSync','GitHub settings');
  $('syncRepo').readOnly=true;
  $('forgetToken').hidden=false;
}
on('connectSync',()=>{
  $('syncRepo').value=repository||$('syncRepo').defaultValue;
  $('syncToken').value='';
  text('syncError','');
  $('syncDialog').showModal();
});
on('cancelSync',()=>$('syncDialog').close());
on('syncNow',()=>syncClient.sync());
on('forgetToken',async()=>{
  await updateSync('settings',()=>({repo:repository}));
  syncClient.setExchange(githubExchange(repository,''));
  $('syncDialog').close();
});
$('syncForm').onsubmit=async event=>{
  event.preventDefault();
  const repo=$('syncRepo').value.trim().toLowerCase(),token=$('syncToken').value.trim();
  $('syncSubmit').disabled=true;
  try{
    const exchange=githubExchange(repo,token);
    await exchange({revision:0,device:crypto.randomUUID(),pending:[]});
    if(syncClient)syncClient.setExchange(exchange);
    else await startSync(repo,token);
    await updateSync('settings',()=>({repo,token:$('rememberToken').checked?token:undefined}));
    $('syncToken').value='';
    $('syncDialog').close();
  }catch(error){text('syncError',error.message)}
  finally{$('syncSubmit').disabled=false}
};

/* ---------- wiring ---------- */

$$('.nav').forEach(e=>{e.onclick=()=>show(e.dataset.view)});
$('library').onchange=e=>{openPack(e.target.value);show('train')};
$('chapter').onchange=e=>{chapter=e.target.value;closePuzzle();reviewMode=false;refreshList();load(0)};
$('puzzleNum').onchange=e=>load(list.findIndex(p=>p.id===e.target.value));
$('showFlagged').onchange=e=>{const id=puzzle.id;closePuzzle();showFlagged=e.target.checked;write('ks-flagged',showFlagged);refreshSelectors();load(Math.max(0,list.findIndex(p=>p.id===id)));updateDashboard()};
on('randomBtn',()=>load(list.length<2?0:(idx+1+Math.floor(Math.random()*(list.length-1)))%list.length));
on('prevPuzzle',()=>load(idx-1));on('nextPuzzle',()=>load(idx+1));on('flipBtn',()=>{flipped=!flipped;render()});on('resetBtn',()=>load(idx));
on('fenCopy',()=>copy(shownGame().fen(),$('fenCopy')));on('hintBtn',hint);on('solutionBtn',reveal);on('evalBtn',()=>setEval(!showEval));on('analysisEval',()=>setEval(!showEval));
on('firstMove',()=>stepTo(0));on('prevMove',()=>stepTo(cursor-1));on('nextMove',()=>stepTo(cursor+1));on('lastMove',()=>stepTo(history.length));
on('importBtn',()=>$('packInput').click());
$('packInput').onchange=async e=>{
  const f=e.target.files[0];if(!f)return;
  try{
    const p=C.normalisePack(JSON.parse(await f.text()));
    if(packs.get(p.title)?.builtin)throw Error('"'+p.title+'" is already built in to this edition.');
    if(packs.has(p.title)&&!confirm('Replace the existing pack "'+p.title+'"? Your progress is kept.'))return;
    let kept=true;try{await savePack(p)}catch{kept=false}
    packs.set(p.title,{pack:p,builtin:false});openPack(p.title);show('train');
    const notes=[];if(p.skipped)notes.push(p.skipped+' invalid exercise'+(p.skipped===1?' was':'s were')+' skipped.');if(!kept)notes.push('Browser storage failed, so this pack will be gone after you close the page.');
    if(notes.length)alert(notes.join('\n'));
  }catch(err){alert('Could not import this file. '+err.message)}finally{e.target.value=''}
};
on('removePack',async()=>{const t=pack.title;if(!confirm('Remove "'+t+'" from this browser? Your progress is kept.'))return;try{await deletePack(t)}catch(e){alert('Could not remove the pack. '+e.message);return}packs.delete(t);openPack([...packs.keys()].at(-1))});
on('exportProgress',()=>download('knight-school-progress.json',{format:'knight-school-backup',version:2,progress,openings:openingLog,repertoire:custom}));
on('importProgress',()=>$('progressInput').click());
$('progressInput').onchange=async e=>{
  const f=e.target.files[0];if(!f)return;
  try{
    const o=JSON.parse(await f.text()),v2=o?.format==='knight-school-backup',recs=C.cleanRecords(v2?o.progress:o),op=C.cleanRecords(v2?o.openings:{}),rep=(v2&&Array.isArray(o.repertoire)?o.repertoire:[]).filter(validCustom);
    const n=Object.keys(recs).length;if(!n&&!Object.keys(op).length&&!rep.length)throw Error('It contains no Knight School progress.');
    progress={...progress,...recs};openingLog={...openingLog,...op};for(const r of rep){const i=custom.findIndex(c=>c.name===r.name);if(i<0)custom.push(r);else custom[i]=r}
    if(syncClient)syncClient.save({type:'restore',progress:recs,openings:op,repertoire:rep});
    else{saveProgress();write('ks-openings',openingLog);write('ks-repertoire',custom)}
    markSelectors();updateDashboard();fillOpenings();alert('Restored '+n+' exercise record'+(n===1?'':'s')+'.');
  }catch(err){alert('Could not restore this file. '+err.message)}finally{e.target.value=''}
};
on('resetProgress',()=>{
  const message=syncClient?'Clear progress across all synced devices?':'Clear saved progress for every pack and opening?';
  if(!confirm(message+' Your packs and repertoire lines are kept.'))return;
  progress={};openingLog={};
  if(syncClient)syncClient.save({type:'reset'});
  else{saveProgress();write('ks-openings',openingLog)}
  markSelectors();updateDashboard();
});
on('startReview',()=>review());on('helpBtn',()=>$('help').showModal());on('closeHelp',()=>$('help').close());
on('analysisFlip',()=>{aFlipped=!aFlipped;renderA()});on('analysisStart',()=>goTo(tree.root));on('analysisPrev',()=>node.parent&&goTo(node.parent));on('analysisNext',()=>node.children[0]&&goTo(node.children[0]));on('analysisEnd',()=>goTo(C.lastOf(node)));
on('analysisDelete',()=>{const p=node.parent;if(p){p.children=p.children.filter(c=>c!==node);goTo(p)}});on('analysisReset',()=>setTree(C.newTree()));
on('loadCurrent',()=>{aFlipped=flipped;setTree(C.newTree(shownGame().fen()))});on('loadPosition',loadText);on('analyseBtn',()=>think(false));on('engineMove',()=>think(true));on('stopBtn',()=>engine.stop());on('exportPGN',()=>copy(C.toPgn(tree),$('exportPGN')));
$('opening').onchange=e=>setOpening(e.target.value);$('openingMode').onchange=restartO;on('openingRestart',restartO);on('openingBack',()=>{oMoves.pop();oSel=null;renderO()});on('openingFlip',()=>{oFlip=!oFlip;renderO()});
on('openingAnalyse',()=>{const t=oMoves.length?C.parsePgn(oMoves.join(' ')):C.newTree();aFlipped=oFlip;setTree(t,C.lastOf(t.root));show('analysis')});
on('customSave',saveCustom);on('customDelete',()=>{
  if(!opening.custom||!confirm('Delete "'+opening.name+'" and its lines?'))return;
  custom=custom.filter(c=>c.name!==opening.name);
  if(syncClient)syncClient.save({type:'deleteOpening',name:opening.name});
  else write('ks-repertoire',custom);
  fillOpenings();
});
addEventListener('keydown',e=>{
  if(!['ArrowLeft','ArrowRight'].includes(e.key)||e.altKey||e.ctrlKey||e.metaKey||e.target.closest('input,select,textarea,dialog'))return;const d=e.key==='ArrowLeft'?-1:1;
  if(view==='train')stepTo(cursor+d);else if(view==='analysis'){const n=d<0?node.parent:node.children[0];if(n)goTo(n)}
});
setInterval(()=>{if(view==='train'&&puzzle&&!finished&&!document.hidden){seconds++;text('timer',String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0'))}},1000);
function theme(dark){document.body.classList.toggle('dark-mode',dark);text('themeBtn',dark?'☀':'☾')}
on('themeBtn',()=>{const d=!document.body.classList.contains('dark-mode');theme(d);write('ks-dark',d)});theme(read('ks-dark',false));
try{
  const settings=await updateSync('settings',saved=>saved||{});
  if(settings.repo){
    $('rememberToken').checked=!!settings.token;
    await startSync(settings.repo,settings.token);
  }
}catch{syncStatus('Browser storage unavailable')}
fillOpenings();setEval(showEval);await loadLibrary();show('train');document.body.dataset.ready='1';
// Offline copy. The standalone file already has everything inside it.
if('serviceWorker' in navigator&&!globalThis.KS_PRIVATE_PACKS){
  navigator.serviceWorker.register('./sw.js').catch(error=>console.warn('Offline play is unavailable.',error));
  if(matchMedia('(display-mode: standalone)').matches)navigator.storage?.persist?.().catch(()=>{});
}
