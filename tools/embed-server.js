// Copies rift-server.js into web/rift-arena.html so Offline mode runs it on the phone. Run after every server edit: node tools/embed-server.js
const fs = require('fs'), path = require('path'), root = path.join(__dirname, '..');
const page = path.join(root, 'web/rift-arena.html'), src = fs.readFileSync(path.join(root, 'rift-server.js'), 'utf8');
if (/<\/script|<!--/i.test(src)) throw new Error('rift-server.js must not contain "</script" or "<!--"');
const html = fs.readFileSync(page, 'utf8'), re = /(<script type="text\/rift-server" id="riftServer">)[\s\S]*?(<\/script>)/;
if (!re.test(html)) throw new Error('embed marker missing in rift-arena.html');
fs.writeFileSync(page, html.replace(re, (m, a, b) => a + '\n' + src + b));
console.log('Embedded server:', (src.length / 1024 | 0) + ' KB');
