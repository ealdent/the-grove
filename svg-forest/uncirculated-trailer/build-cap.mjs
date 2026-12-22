// The capture copy: the published game, with a few asserted patches, and the director and the film added inside its closure. node build-cap.mjs  ->  cap.html
import fs from 'node:fs'; import vm from 'node:vm';
const at = f => new URL(f, import.meta.url), rd = f => fs.readFileSync(at(f), 'utf8'), END = '\n})();\n</script>'; let html = rd('../opus-5.6-max-svg-forest.html');
const once = (a, b) => { const n = html.split(a).length - 1; if (n !== 1) throw new Error(`the game has this ${n} times, not once: ${a}`); html = html.replace(a, () => b); };
for (const [a, b] of JSON.parse(rd('patches.json'))) once(a, b);
once(END, '\n' + rd('director.js') + '\n' + rd('timeline.js') + END);
new vm.Script(html.slice(html.lastIndexOf('<script>') + 8, html.lastIndexOf('</script>')), { filename: 'cap.js' });      // stops here on a syntax error
fs.writeFileSync(at('cap.html'), html); console.log('cap.html', (html.length / 1024).toFixed(0) + ' KB');
