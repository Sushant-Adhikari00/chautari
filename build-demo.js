// Builds ./demo-dist: a static copy of the site for Netlify (no admin, no server).
const fs = require('fs'), path = require('path');
const out = path.join(__dirname, 'demo-dist');
fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(path.join(__dirname, 'public'), out, { recursive: true, filter: s => !/admin\.html$|[\/]uploads([\/]|$)/.test(s) && !/logo-card\.png$/.test(s) });
fs.copyFileSync(path.join(__dirname, 'data', 'menu.json'), path.join(out, 'menu.json'));
fs.writeFileSync(path.join(out, '_redirects'), '/api/menu /menu.json 200\n');
fs.writeFileSync(path.join(out, '_headers'), '/*\n  X-Robots-Tag: noindex, nofollow\n  X-Content-Type-Options: nosniff\n/dishes/*\n  Cache-Control: public, max-age=86400\n');
console.log('built', fs.readdirSync(out).join(', '));
