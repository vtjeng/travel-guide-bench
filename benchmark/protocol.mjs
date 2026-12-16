// The driver and handoff verify the same selected inputs. Never copy this module to workers.
import {readFileSync} from 'node:fs';
import {digest} from './validate.mjs';

const briefVersion='v8';
const source = path => readFileSync(new URL(path,import.meta.url),'utf8');
export const cities = JSON.parse(source('cities.json'));
export function protocol(track) {
  if(track!=='discovery' && track!=='guided') throw Error('Choose --track discovery or guided');
  const brief=source('../briefs/'+briefVersion+'/'+track+'.md');
  const extra=track==='guided' ?
    ' Use each entry’s HTTPS Google Maps listing link as `mapsUrl`. Verify short links. Exclude directions links. Explain coordinate pins in `mapsPinReason`.' : '';
  const delivery=source('delivery-v4.md').replace('[EXPORT]',extra);
  const preview=source('preview.mjs');
  const stages={design:source('design.md'),refine:source('refine.md')};
  const inputs=digest([track,brief,delivery,preview,stages.design,stages.refine,
    ...['cities.json','protocol.mjs','reports.mjs','serve.mjs','validate.mjs','round.mjs','handoff.mjs'].map(source)].join('\0'));
  const manifest={brief:briefVersion,track,delivery:4,inputs,delegation:'model-chosen'};
  const cityPrompt=slug=>brief.replaceAll('[CITY]',()=>cities[slug]);
  return {brief,delivery,preview,stages,manifest,cityPrompt};
}

export function verifyProtocol(config) {
  const kit=protocol(config.track);
  if(!Object.entries(kit.manifest).every(([key,value])=>config[key]===value))
    throw Error('Protocol inputs changed. Use the same unmodified kit throughout the run');
  return kit;
}
