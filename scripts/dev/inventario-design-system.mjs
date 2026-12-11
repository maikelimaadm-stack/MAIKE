/** Inventário reproduzível, só leitura do código; saída explícita no argumento (sem segredos/env). */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import postcss from 'postcss';
import { agruparRegras } from './css-repetido-lib.mjs';
const files = execFileSync('git', ['ls-files'], {encoding:'utf8'}).trim().split('\n');
const extras = execFileSync('git', ['ls-files','--others','--exclude-standard'], {encoding:'utf8'}).trim().split('\n').filter(Boolean);
const all = [...new Set([...files,...extras])];
const styles = [], components = [], native = [], motion = [], tokenDefinitions = [], keyframes = [], inlineStyles = [], tokenReferences = [];
for (const file of all) {
  if (!existsSync(file)) throw new Error(`Checkout incompleto: ${file}`);
  if (!/^(src\/|ios\/|android\/)/.test(file) || !/\.(css|jsx?|swift|java|kt)$/.test(file)) continue;
  const text = readFileSync(file,'utf8');
  if (file.endsWith('.css')) {
    const root = postcss.parse(text, {from:file});
    root.walkAtRules('keyframes',r=>keyframes.push({name:r.params,file,line:r.source.start.line}));
    let declarations=0, important=0;
    root.walkDecls(d=>{declarations++;if(d.important)important++;if(d.prop.startsWith('--')) tokenDefinitions.push({token:d.prop,value:d.value,file,line:d.source.start.line,context:d.parent.selector||d.parent.name});});
    styles.push({file,lines:text.split('\n').length,declarations,important});
  }
  if (/^src\/components\/.*\.jsx$/.test(file)) components.push({file,exports:[...text.matchAll(/export\s+(?:default\s+)?(?:function|const|class)\s+(\w+)/g)].map(m=>m[1])});
  if (/^(ios|android)\//.test(file)) native.push({file,types:[...text.matchAll(/(?:class|struct|enum|func|fun)\s+(\w+)/g)].map(m=>m[1])});
  const inline=text.split('\n').flatMap((s,i)=>/style=|cssText|style\.setProperty|styled\(|createStyles/.test(s)?[i+1]:[]);
  if(inline.length) inlineStyles.push({file,lines:inline});
  const refs=[...new Set([...text.matchAll(/var\((--[\w-]+)/g)].map(m=>m[1]))];
  if(refs.length) tokenReferences.push({file,tokens:refs});
  const lines=text.split('\n').flatMap((s,i)=>/animation|transition|animate\(|withDuration|animated:|Gesture|PanResponder|pointercancel|touchmove/.test(s)?[i+1]:[]);
  if(lines.length) motion.push({file,lines});
}
const cssFiles=all.filter(f=>/^src\/.*\.css$/.test(f)&&existsSync(f));
const grupos=agruparRegras(cssFiles);
const fmt=m=>[...m.values()].filter(g=>g.length>1).map(g=>g.map(o=>({file:o.file,line:o.line,selector:o.selector,context:o.ctx})));
const result={schema:1,trackedFiles:files.length,missingTrackedFiles:0,styles,components,native,motion,tokenDefinitions,keyframes,inlineStyles,tokenReferences,nativeDependencies:Object.entries(JSON.parse(readFileSync('package.json','utf8')).dependencies).filter(([n])=>/^@capacitor|^@capgo/.test(n)),styleImportOrder:readFileSync('src/index.css','utf8').split('\n').filter(l=>l.startsWith('@import')),exactRepeatedRules:fmt(grupos.comContexto),exactRepeatedRulesSemContexto:fmt(grupos.semContexto).length};
const out=process.argv[2];
if(out)writeFileSync(out,JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify({tracked:files.length,styles:styles.length,components:components.length,native:native.length,motionFiles:motion.length,tokenDefinitions:tokenDefinitions.length,uniqueTokens:new Set(tokenDefinitions.map(t=>t.token)).size,exactRepeatedRules:result.exactRepeatedRules.length,exactRepeatedRulesSemContexto:result.exactRepeatedRulesSemContexto,output:out||null},null,2));
