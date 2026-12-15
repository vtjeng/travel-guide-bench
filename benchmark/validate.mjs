import {readFileSync,readdirSync,lstatSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {applyPrompt} from './preview.mjs';

export function digest(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}
// Do not traverse symlinks or read special files from agent output.
export function fingerprint(dir) {
  const files=[];
  function visit(path) {
    const full=join(dir,path), stat=lstatSync(full);
    if(stat.isDirectory()) {
      for(const child of readdirSync(full).sort()) visit(join(path,child));
    } else if(stat.isFile() && stat.nlink===1) files.push([path,digest(readFileSync(full))]);
    else throw Error('Unsafe file '+path);
  }
  visit('');
  return digest(JSON.stringify(files));
}

export function googleMapsLink(value) {
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return false;
    if (u.hostname === 'maps.app.goo.gl') return u.pathname.length > 1;
    if (u.hostname === 'goo.gl') return u.pathname.startsWith('/maps/');
    if (!['google.com','www.google.com','maps.google.com'].includes(u.hostname)) return false;
    if (/^\/maps\/dir(?:\/|$)/i.test(u.pathname) || ['destination','saddr','daddr','dir_action'].some(k=>u.searchParams.has(k))) return false;
    return (u.hostname==='maps.google.com'||/^\/maps(?:\/|$)/.test(u.pathname)) &&
      (['q','query','cid','ftid'].some(k=>u.searchParams.get(k)?.trim()) || /^\/maps\/(place|search|@)\/?[^/]+/.test(u.pathname));
  } catch { return false; }
}

// Recognize bare pin URLs locally. Short links and actual destination identity
// still require review in Google Maps. A verified place ID can use a GPS fallback.
export function coordinatePin(value) {
  const u=new URL(value);
  if (['query_place_id','cid','ftid'].some(k=>u.searchParams.get(k)?.trim())) return false;
  const path=decodeURIComponent(u.pathname);
  const target=u.searchParams.get('query') || u.searchParams.get('q') ||
    path.replace(/^\/maps\/(?:place\/|search\/)?/i,'').split('/')[0];
  return /^\s*(?:loc:|@)?\s*[+-]?(?:\d+\.?\d*|\.\d+)\s*,\s*[+-]?(?:\d+\.?\d*|\.\d+)(?:[\s,(]|$)/i.test(target);
}

export function check(dir,prompt) {
  const problems=[];
  const read = file => readFileSync(join(dir,file),'utf8');
  for(const file of readdirSync(dir)) {
    if(!['index.html','places.json','assets'].includes(file)) problems.push('Unexpected public file '+file);
  }
  const page=read('index.html');
  if(!page.includes('<head>') || /<base\b/i.test(page) || page.split('<!-- guide-nav -->').length!==2)
    problems.push('Missing head or unique navigation slot, or unexpected base');
  try { applyPrompt(page,prompt); } catch(e) { problems.push(e.message); }
  const plain = s => s.replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,' ')
    .replace(/<[^>]+>/g,' ').replaceAll('&amp;','&').replace(/&(?:#8217|rsquo);/g,'’')
    .replace(/&(?:nbsp|#160);/g,' ').replace(/\s+/g,' ').trim();
  const body = plain(page);
  for (const line of prompt.split('\n').filter(x=>x.startsWith('> '))) {
    if(!body.includes(plain(line.slice(2)))) problems.push('Missing required copy '+line.slice(2,35));
  }
  const tags = [...page.matchAll(/<meta\b[^>]*>/gi)].map(m=>m[0]);
  const social = ['title','description'].map(k=>tags.find(tag=>tag.includes('og:'+k))||'');
  if(!social.every(Boolean) || !/\bAI\b|artificial intelligence/i.test(social.join(' '))) problems.push('Check AI disclosure in social metadata');
  const rows=JSON.parse(read('places.json'));
  if(!Array.isArray(rows)||rows.length!==100) problems.push('Expected 100 ranked entries');
  else {
    const names=new Set();
    const requireListing=prompt.startsWith('# TravelGuideBench · Benchmark brief v6\n');
    rows.forEach(({name,rank,lat,lng,mapsUrl,mapsPinReason},i)=>{
      if(!googleMapsLink(mapsUrl)) problems.push('Missing or invalid Google Maps place link for entry '+(i+1));
      else if(requireListing){
        try {
          if(coordinatePin(mapsUrl) && !(typeof mapsPinReason==='string' && mapsPinReason.trim()))
            problems.push('Use a Google Maps listing or explain the unnamed pin in mapsPinReason for entry '+(i+1));
        } catch { problems.push('Invalid Google Maps URL encoding for entry '+(i+1)); }
      }
      if(rank!==i+1 || typeof name!=='string' || !name.trim() || names.has(name.trim().toLowerCase()) ||
        !Number.isFinite(lat) || Math.abs(lat)>90 || !Number.isFinite(lng)||Math.abs(lng)>180)
        problems.push('Invalid or duplicate entry '+(i+1));
      names.add(String(name).trim().toLowerCase());
    });
  }
  return problems;
}
