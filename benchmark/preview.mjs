import {cpSync,existsSync,readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const escape = s => s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
export function applyPrompt(page,prompt) {
  const slot = '<pre data-guide-prompt><!-- original-prompt --></pre>';
  if(page.split(slot).length !== 2 || page.split('<!-- original-prompt -->').length !== 2 ||
     !/<a\s[^>]*\bhref=["']prompt\.txt["']/i.test(page)) throw Error('Missing on-page prompt or direct link');
  return page.replace('<!-- original-prompt -->',()=>escape(prompt));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const slug=process.argv[2];
  const design=existsSync('CITIES.json'),review=existsSync('prompts');
  const cities=design ? JSON.parse(readFileSync('CITIES.json','utf8')) : {};
  if((design||review) && (!/^[a-z-]+$/.test(slug||'') || (design&&!Object.hasOwn(cities,slug))))
    throw Error('Pass a city slug to preview');
  const src=review?'submission/'+slug:'submission';
  const prompt=design ? readFileSync('BRIEF.md','utf8').replaceAll('[CITY]',cities[slug])
    : readFileSync(review?'prompts/'+slug+'.txt':'TASK.txt','utf8');
  const name=prompt.match(/do in (.+?)\*\*/)[1];
  const mock = '<div class="guide-identity"><select aria-label="City"><option>'+escape(name)+' 100</option><option>Sample City</option></select> <select class="guide-credit" aria-label="Edition"><option>Sample · High effort</option><option>Alternate edition</option></select></div>';
  const page=applyPrompt(readFileSync(src+'/index.html','utf8'),prompt);
  const out=review||design ? 'demo/'+slug : 'demo';
  cpSync(src,out,{recursive:true});
  writeFileSync(out+'/index.html',page.replace('<!-- guide-nav -->',()=>mock));
  writeFileSync(out+'/prompt.txt',prompt);
}
