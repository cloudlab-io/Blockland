// ---------- offline: the real server runs in a background thread on this device ----------
function riftShim(){   // stands in for Node's http / ws inside the worker
  const bus=()=>{const h={};return{on(k,f){(h[k]=h[k]||[]).push(f)},emit(k,...a){(h[k]||[]).forEach(f=>f(...a))}}};
  let wss,ws,paused=false;const every=self.setInterval.bind(self);
  self.setInterval=(f,ms)=>every(()=>{if(!paused)f()},ms);
  self.process={env:{PRE_S:'8',SPEC_PRE_S:'3',AFK_S:'1000000000'}};
  self.require=n=>n==='http'?{createServer:()=>({listen:(p,f)=>f&&f()})}:{WebSocketServer:function(){wss=bus();wss.clients=new Set();return wss}};
  self.onmessage=e=>{const m=e.data;
    if(m.open){ws=Object.assign(bus(),{readyState:1,bufferedAmount:0,send:d=>self.postMessage({d}),ping(){ws.emit('pong')},
      close(){if(ws.readyState!==1)return;ws.readyState=3;wss.clients.delete(ws);ws.emit('close');self.postMessage({closed:1})},terminate(){ws.close()}});
      wss.clients.add(ws);wss.emit('connection',ws,{url:m.open});self.postMessage({ready:1})}
    else if(m.d!==undefined)ws&&ws.emit('message',m.d);
    else if(m.pause!==undefined)paused=m.pause;
    else if(m.close)ws&&ws.close()};
}
let localW=null;
function localSocket(){
  if(localW)localW.terminate();
  const code='('+riftShim+')();\n'+$('riftServer').textContent,url=URL.createObjectURL(new Blob([code],{type:'text/javascript'})),w=localW=new Worker(url);
  const s={readyState:0,bufferedAmount:0,send:d=>w.postMessage({d}),close(){w.postMessage({close:1})}};
  w.onmessage=e=>{const m=e.data;if(m.ready){URL.revokeObjectURL(url);s.readyState=1;s.onopen&&s.onopen()}else if(m.d!==undefined)s.onmessage&&s.onmessage({data:m.d});else if(m.closed){s.readyState=3;s.onclose&&s.onclose()}};
  w.onerror=e=>{$('mstat').textContent='Offline game failed: '+(e.message||'unknown error')};
  w.postMessage({open:'/?sid='+SID});return s;
}
let offline=(()=>{try{const v=localStorage.getItem('riftmode');if(v)return v!=='online'}catch(e){}return true})();
if(qs.get('ws'))offline=false;
function paintMode(){$('mOff').style.opacity=offline?1:.45;$('mOn').style.opacity=offline?.45:1;$('srv').parentElement.style.display=offline?'none':''}
$('mOff').onclick=()=>{offline=true;try{localStorage.setItem('riftmode','offline')}catch(e){}paintMode()};
$('mOn').onclick=()=>{offline=false;try{localStorage.setItem('riftmode','online')}catch(e){}paintMode()};
paintMode();
document.addEventListener('visibilitychange',()=>{if(localW)localW.postMessage({pause:document.hidden})});   // no battery use or lost game while the app is in the background
