// the note's own capitals, cut by the game's own code, as SVG for the split-screen page. node glyphs.mjs  ->  glyphs.js
import { openPage, file } from '../uncirculated-trailer/cdp.mjs'; import fs from 'node:fs';
const p = await openPage({ w: 1280, h: 720 }); await p.goto(file('end.html') + '?test&manual&bg&q=0', 300);
const G = JSON.parse(await p.eval(`JSON.stringify(Object.fromEntries([...'0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ.'].map(c => [c, D.symbol(c)])))`)), space = await p.eval(`D.ev("GL[' '].w")`); await p.close();
fs.writeFileSync('glyphs.js', `const GLYPH = ${JSON.stringify(G)}, GSPACE = ${space};\n`); console.log(Object.keys(G).length, 'letters', (fs.statSync('glyphs.js').size / 1024).toFixed(0) + ' KB');
