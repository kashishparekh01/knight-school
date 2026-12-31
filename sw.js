// Saves the whole app on the device so that it opens and plays offline.
// tools/build.py updates VERSION and FILES. A new version takes over once every open copy is closed,
// so one page never mixes files from two versions.
const VERSION='fcf0cc5c2140';
const FILES=["./", "app.js", "core.js", "demo.js", "engine.js", "github.js", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png", "index.html", "manifest.webmanifest", "openings.js", "store.js", "style.css", "sync.js", "vendor/chess-LICENSE.txt", "vendor/chess.js", "vendor/stockfish-19-lite-single.js", "vendor/stockfish-19-lite-single.wasm", "vendor/stockfish-LICENSE.txt"];
const PREFIX='knight-school-',CACHE=PREFIX+VERSION;

addEventListener('install',event=>{
  event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(FILES.map(file=>new Request(file,{cache:'reload'})))));
});
addEventListener('activate',event=>{
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith(PREFIX)&&key!==CACHE).map(key=>caches.delete(key)))));
});
addEventListener('fetch',event=>{
  const {request}=event;
  // GitHub sync and anything else outside the app goes straight to the network.
  if(request.method!=='GET'||!request.url.startsWith(registration.scope))return;
  event.respondWith(caches.open(CACHE).then(cache=>cache.match(request,{ignoreSearch:true})).then(saved=>saved||fetch(request)));
});
