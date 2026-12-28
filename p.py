import re
p='web/rift-arena.html';s=open(p,encoding='utf-8',newline='').read()
def rep(a,b):
    global s
    assert s.count(a)==1,(a[:60],s.count(a));s=s.replace(a,b)
rep('<script src="https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js">','<script src="three.min.js">')
rep('<div class="row"><input id="srv"','<div class="row"><button class="btn" id="mOff" type="button">📱 OFFLINE</button><button class="btn" id="mOn" type="button">🌐 ONLINE</button></div>\n  <div class="row"><input id="srv"')
rep("location.host:'wss://blockland-rift.onrender.com');","location.host:'');")
rep("// ---------- network ----------\n",open('offline.js').read()+"// ---------- network ----------\n")
rep("function connect(){\n  $('mstat').textContent='Connecting… (free servers may take ~30 s to wake up)';","function connect(){\n  if(!offline&&!$('srv').value.trim()){$('mstat').textContent='Type your server address first.';return}\n  if(ws&&ws.readyState<2)return;\n  $('mstat').textContent=offline?'Starting offline match…':'Connecting… (free servers may take ~30 s to wake up)';")
rep("let w;try{w=new WebSocket(wsUrl())}catch(e){$('mstat')","let w;try{w=offline?localSocket():new WebSocket(wsUrl())}catch(e){$('mstat')")
s=s.replace("location.href='blockland-multiplayer.html'","location.href='index.html'")
# the embedded server goes before the first game script so it exists when the menu runs
rep('<script src="three.min.js">','<script type="text/rift-server" id="riftServer"></script>\n<script src="three.min.js">')
open(p,'w',encoding='utf-8',newline='').write(s)
w='.github/workflows/android.yml';y=open(w).read();a="      - name: Create the Android project\n";assert a in y
open(w,'w').write(y.replace(a,"      - name: Embed the offline server\n        run: node tools/embed-server.js\n\n"+a))
c='src-tauri/tauri.conf.json';t=open(c).read().replace('"1.0.2"','"1.1.0"');open(c,'w').write(t)
open('README.md','a').write("\n## Rift Arena offline and online\nOffline (default) runs the server on the phone, no address needed. Online asks for your server address.\nAfter editing `rift-server.js`, run `node tools/embed-server.js` (the APK build does it for you; run it yourself before redeploying the website).\n")
