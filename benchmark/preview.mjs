// This module travels with workers. Keep it independent of the runner and other briefs.
import {cpSync,existsSync,readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

const escape = s => s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const disclosure = 'AI chose the places, wrote the guide and built the website.';
const notice = '<!-- guide-disclosure -->';
const nav = '<!-- guide-nav -->';
const original = '<!-- original-prompt -->';

export function checkTemplate(page) {
  const visibleMarkup = page.replace(/<(script|style|template|textarea|title)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,'');
  const body = visibleMarkup.match(/<body\b[^>]*>([\s\S]*)<\/body\s*>/i)?.[1];
  if (!body || visibleMarkup.split('<head>').length!==2 || !visibleMarkup.includes('</head>') || /<base\b/i.test(visibleMarkup))
    throw Error('Expected a literal head, explicit body and no base element');
  if (/<meta\b[^>]*\bog:(title|description)\b/i.test(visibleMarkup))
    throw Error('The host supplies the Open Graph title and description');
  for(const slot of [nav,notice,original]) {
    if(page.split(slot).length!==2 || !body.includes(slot)) throw Error('Expected one body slot '+slot);
  }
  if(!body.includes('<pre data-guide-prompt>'+original+'</pre>') ||
     !/<a\b[^>]*\shref=["']prompt\.txt["']/i.test(body))
    throw Error('Missing on-page prompt or direct link');
}

// Only the host supplies navigation HTML. The public prompt and city are plain text.
export function renderGuide(page,{city,prompt,navigation}) {
  checkTemplate(page);
  const social = '<meta property="og:title" content="'+escape(city)+' 100">\n'+
    '<meta property="og:description" content="'+disclosure+'">';
  return page.replace('</head>',()=>social+'\n</head>')
    .replace(notice,()=>'<span data-guide-disclosure>'+disclosure+'</span>')
    .replace(nav,()=>navigation)
    .replace(original,()=>escape(prompt));
}

export function renderPreview(page,city,prompt) {
  const navigation = '<div class="guide-identity"><select aria-label="City"><option>'+escape(city)+' 100</option><option>Sample City</option></select> <select class="guide-credit" aria-label="Edition"><option>Sample · High effort</option><option>Alternate edition</option></select></div>';
  return renderGuide(page,{city,prompt,navigation});
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const design=existsSync('BRIEF.md'),review=existsSync('prompts');
  const cities=JSON.parse(readFileSync('CITIES.json','utf8'));
  const slug=design||review ? process.argv[2] : Object.keys(cities)[0];
  if(!/^[a-z-]+$/.test(slug||'') || !Object.hasOwn(cities,slug)) throw Error('Pass a supplied city slug to preview');
  const city=cities[slug];
  const src=review?'submission/'+slug:'submission';
  const prompt=design ? readFileSync('BRIEF.md','utf8').replaceAll('[CITY]',()=>city)
    : readFileSync(review?'prompts/'+slug+'.txt':'TASK.txt','utf8');
  const page=renderPreview(readFileSync(src+'/index.html','utf8'),city,prompt);
  const out=review||design ? 'demo/'+slug : 'demo';
  cpSync(src,out,{recursive:true});
  writeFileSync(out+'/index.html',page);
  writeFileSync(out+'/prompt.txt',prompt);
}
