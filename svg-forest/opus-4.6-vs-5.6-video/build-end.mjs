// The capture copy for the ending: the published game, the first film's patches and director, and end.js. node build-end.mjs  ->  end.html
import fs from 'node:fs'; import vm from 'node:vm';
const T = '../uncirculated-trailer/', rd = f => fs.readFileSync(new URL(f, import.meta.url), 'utf8'), END = '\n})();\n</script>'; let html = rd(T + '../opus-5.6-max-svg-forest.html');
const once = (a, b) => { const n = html.split(a).length - 1; if (n !== 1) throw new Error(`the game has this ${n} times, not once: ${a}`); html = html.replace(a, () => b); };
for (const [a, b] of JSON.parse(rd(T + 'patches.json'))) once(a, b); once(END, '\n' + rd(T + 'director.js') + '\n' + rd('end.js') + END);
new vm.Script(html.slice(html.lastIndexOf('<script>') + 8, html.lastIndexOf('</script>')), { filename: 'end.html' }); fs.writeFileSync(new URL('end.html', import.meta.url), html); console.log('end.html', (html.length / 1024).toFixed(0) + ' KB');
