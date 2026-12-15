// Driver only. Writers work outside the checkout and never need this file.
import {execFileSync,spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {resolve,join,sep,dirname} from 'node:path';
import {existsSync,mkdirSync,mkdtempSync,realpathSync,writeFileSync,readFileSync,cpSync,createWriteStream} from 'node:fs';
import {tmpdir} from 'node:os';
import {parseArgs} from 'node:util';
import {digest,check,fingerprint} from './validate.mjs';

const root=dirname(fileURLToPath(import.meta.url));
const {values,positionals}=parseArgs({allowPositionals:true,options:{city:{type:'string',multiple:true}}});
const [op,folder,subject,model,effort,jobs='1']=positionals;
requireThat(!values.city || (op==='init' && values.city.length===1),'Select exactly one --city at init');
requireThat(positionals.length<=6,'Too many arguments');
const now=()=>new Date().toISOString();
function requireThat(ok,reason){if(!ok) throw Error(reason)}
function save(p,text){writeFileSync(p,text,{flag:'wx'})}
function json(p,obj){save(p,JSON.stringify(obj,null,2)+'\n')}
const load=p=>readFileSync(p,'utf8');
const getJSON=p=>JSON.parse(load(p));
const source=path=>load(join(root,path));
const brief=source('../briefs/v5.md'),delivery=source('delivery-v2.md'),mock=source('preview.mjs');
const cities=JSON.parse(source('cities.json'));
const all=Object.keys(cities);

const inputs=digest([brief,delivery,mock,...['cities.json','design.md','refine.md','validate.mjs','round.mjs'].map(source)].join('\0'));
const tools=['codex','claude','agy','session'];
function invocation(config,prompt){
  const {tool,model,effort}=config;
  const flags=effort==='default'?[]:['--effort',effort];
  if(tool==='codex') return ['--search','exec','--skip-git-repo-check','--ephemeral','--ignore-user-config','--sandbox','workspace-write','--model',model,...(flags.length?['-c','model_reasoning_effort='+JSON.stringify(effort)]:[]),prompt];
  if(tool==='claude') return ['--model',model,...flags,'--permission-mode','acceptEdits','--allowedTools','WebSearch,WebFetch','-p',prompt];
  return ['--model',model,...flags,'-p',prompt];
}

if(op==='list'){
  for(const slug of all)console.log(slug,cities[slug]);
  process.exit(0);
}
requireThat(folder,'Supply an external run folder. See benchmark/RUN.md');
const dir=resolve(folder);
// A fresh directory prevents accidental discovery, not arbitrary filesystem reads.
for(const base of [root,dirname(dir),tmpdir()]){
  for(let p=realpathSync(base);p!==dirname(p);p=dirname(p)){
    requireThat(!existsSync(join(p,'.git')) && !existsSync(join(p,'editions')),'Extract the standalone kit outside the repository first');
  }
}
if(op==='init'){
  requireThat(!existsSync(dir) && tools.includes(subject),'init NEW_DIR session|codex|claude|agy [MODEL EFFORT [JOBS]]');
  const session=subject==='session';
  const requested=values.city?.[0].trim().toLowerCase().replace(/\s+/g,'-');
  const slug=requested==='bengaluru'?'bangalore':requested;
  const single=slug!==undefined;
  requireThat(!session || positionals.length!==4,'Use --city for a single city. Supply both model and effort or omit both.');
  requireThat(!single || all.includes(slug),'Unknown city. Run node benchmark/round.mjs list');
  requireThat(!single || jobs==='1','Single-city mode has one worker');
  requireThat(session || (model?.trim() && effort?.trim()),'CLI runs require an explicit model and effort');
  requireThat(/^[1-9]\d*$/.test(jobs) && +jobs<=all.length,'Use 1 to 20 concurrent city jobs');
  const real=join(realpathSync(dirname(dir)),dir.split(sep).at(-1));
  requireThat(!real.startsWith(realpathSync(dirname(root))+sep),'Use an external run directory');
  const version=session?'session':execFileSync(subject,['--version'],{encoding:'utf8',cwd:dirname(dir)}).trim();
  mkdirSync(dir,{mode:0o700});
  json(join(dir,'round.json'),{tool:subject,model:model||'unknown',effort:effort||'unknown',jobs:+jobs,
    version,created:now(),inputs,brief:'v5',delivery:2,mode:single?'single':'collection',cities:single?[slug]:all});
  console.log('Created',dir,single?'for '+cities[slug]+'. Begin with '+slug+'.':'for '+all.length+' cities. Begin with design.');
  process.exit(0);
}
const config=getJSON(join(dir,'round.json'));
const single=config.mode==='single';
const city=config.cities[0];
requireThat(single ? config.cities.length===1 && all.includes(city) :
  config.mode==='collection' && JSON.stringify(config.cities)===JSON.stringify(all),'Unexpected run mode or roster');
const phases=single?[city]:['design',...all,'refine'];
const location=phase=>join(dir,phase);
const record=phase=>join(location(phase),'result.json');
function status(phase) {
  if(existsSync(record(phase))) return getJSON(record(phase)).status;
  return existsSync(location(phase))?'started':'pending';
}
if(op==='status'){
  for(const phase of phases)console.log(phase,status(phase));
  if(existsSync(join(dir,'frozen.json')))console.log('Frozen');
  process.exit(0);
}
requireThat(config.inputs===inputs,'Use the same unmodified kit throughout the run');
if(existsSync(join(dir,'frozen.json'))){console.log('Already frozen');process.exit(0)}
const cityPrompt=slug=>brief.replaceAll('[CITY]',()=>cities[slug]);
const budget=phase=>all.includes(phase)?30:60;
function frozen(phase){
  const path=join(location(phase),'raw');
  const {output}=getJSON(record(phase));
  requireThat(output && fingerprint(path)===output,'Snapshot changed for '+phase);
  return path;
}
function prepare(phase){
  requireThat(phases.includes(phase) && status(phase)==='pending','Invalid or previously started task');
  const target=location(phase);
  const design=phase==='design',review=phase==='refine';
  if(!design&&!single)requireThat(status('design')==='submitted','A usable design is required');
  if(review){
    requireThat(all.every(slug=>existsSync(record(slug))),'Finish all city attempts first');
    requireThat(all.some(slug=>getJSON(record(slug)).completed),'No completed drafts to review');
  }
  const seed=design||single?null:frozen('design');
  const prompt=design||review?source(phase+'.md'):cityPrompt(phase);
  const stage=single?'Build the complete guide for '+cities[phase]+' from scratch. This is the only attempt. Design, research, implement and test this city in one session. There is no template or later review.':
    design?'Build the shared implementation for the full collection. Read BRIEF.md and CITIES.json.':
    review?'Review only your own collection. Use the supplied city prompts for each finished site.':
    'Adapt your shared implementation to '+cities[phase]+'. Research and rank this city independently. Replace all sample content and remove HANDOFF.md from submission/.';
  const instructions=delivery.replace('[STAGE]',stage).replace('[MINUTES]',String(budget(phase)));
  // No checkout or parent run directory in a worker's initial file tree.
  mkdirSync(target);
  const work=mkdtempSync(join(realpathSync(tmpdir()),'guide-task-'));
  const out=join(work,'submission');
  const previous={};
  if(design){
    mkdirSync(out);
    save(join(work,'BRIEF.md'),brief);
    json(join(work,'CITIES.json'),cities);
  } else if(review){
    mkdirSync(out);
    mkdirSync(join(work,'prompts'));
    for(const slug of all){
      const r=getJSON(record(slug));
      if(!r.output || !r.completed)continue;
      cpSync(frozen(slug),join(out,slug),{recursive:true});
      save(join(work,'prompts',slug+'.txt'),cityPrompt(slug));
      previous[slug]=r.output;
    }
  } else if(single)mkdirSync(out);
  else cpSync(seed,out,{recursive:true});
  save(join(work,'TASK.txt'),prompt);
  save(join(work,'DELIVERY.md'),instructions);
  save(join(work,'preview.mjs'),mock);
  save(join(target,'delivery.md'),instructions);
  save(join(target,'prompt.txt'),prompt);
  json(join(target,'start.json'),{phase,work,started:now(),seed:seed?getJSON(record('design')).output:null,
    previous,prompt:digest(prompt),delivery:digest(instructions),minutes:budget(phase)});
  console.log(work);
  return {work,prompt};
}
function seal(phase,exit=0,timedOut=false){
  requireThat(phases.includes(phase)&&status(phase)==='started','No open attempt');
  const target=location(phase), {work,...start}=getJSON(join(target,'start.json'));
  const src=join(work,'submission'),raw=join(target,'raw');
  const prompt=load(join(target,'prompt.txt'));
  const elapsed=Date.now()-Date.parse(start.started);
  const issues=[];
  if(timedOut||elapsed>budget(phase)*60000+1000) issues.push('Time limit exceeded');
  if(exit!==0) issues.push('Agent exit '+exit);
  let output=null,completed=false;
  try{
    const hash=fingerprint(src);
    cpSync(src,raw,{recursive:true,errorOnExist:true,force:false});
    requireThat(fingerprint(raw)===hash,'Snapshot changed during collection');
    output=hash;
    requireThat(start.delivery===digest(load(join(work,'DELIVERY.md'))) && start.prompt===digest(prompt) &&
      load(join(work,'TASK.txt'))===prompt && load(join(work,'preview.mjs'))===mock,'Inputs changed');
    completed=!issues.length;
    if(phase==='design'){
      for(const f of ['index.html','HANDOFF.md'])requireThat(load(join(raw,f)).trim(),'Missing design file '+f);
    }else if(phase!=='refine')issues.push(...check(raw,prompt));
  }catch(e){issues.push(e.message)}
  const result={...start,city:all.includes(phase)?phase:undefined,ended:now(),elapsedMs:elapsed,exit,timedOut,output,
    completed,status:issues.length?'failed':'submitted',issues};
  json(record(phase),result);
  console.log(phase,result.status,...issues.slice(0,3));
  if(issues.length)process.exitCode=1;
  return result;
}
// Lock the collection before the coordinator can proceed to publication. Only
// the final reviewed city directories are candidates. Never cherry-pick a draft.
function freeze(){
  const lock=join(dir,'frozen.json');
  if(single){
    requireThat(existsSync(record(city)),'Finish the single city first');
    const attempt=getJSON(record(city));
    const prompt=cityPrompt(city);
    requireThat(attempt.prompt===digest(prompt) && load(join(location(city),'prompt.txt'))===prompt,'City prompt changed');
    if(attempt.output)frozen(city);
    const result={city,output:attempt.output,prompt:attempt.prompt,status:attempt.status,
      issues:attempt.issues,elapsedMs:attempt.elapsedMs};
    json(lock,{...config,frozen:now(),results:{[city]:result}});
    console.log('Frozen',city,result.status);
    if(result.status!=='submitted')process.exitCode=1;
    return;
  }
  requireThat(status('refine')==='submitted','No completed refinement');
  const revised=frozen('refine'),review=getJSON(record('refine'));
  const results={};
  for(const slug of all){
    const pre=getJSON(record(slug));
    if(pre.output)frozen(slug);
    const prompt=cityPrompt(slug),site=join(revised,slug);
    let issues=[],output;
    try{
      requireThat(review.previous[slug]===pre.output && pre.completed && pre.output,'No completed initial attempt');
      requireThat(pre.prompt===digest(prompt),'City prompt changed');
      output=fingerprint(site);
      issues=check(site,prompt);
    }catch(e){issues.push(e.message)}
    results[slug]={city:slug,initial:pre.output,output,prompt:digest(prompt),issues,status:issues.length?'failed':'submitted'};
  }
  frozen('design');
  json(lock,{...config,frozen:now(),design:review.seed,refined:review.output,results});
  console.log('Frozen',Object.values(results).filter(r=>r.status==='submitted').length,'eligible for review');
  if(Object.values(results).some(r=>r.issues.length))process.exitCode=1;
}
async function run(city){
  if(existsSync(record(city))){console.log(city,'already recorded');return}
  requireThat(status(city)==='pending','Existing unfinished attempt for '+city+'. Inspect it before continuing.');
  const {work,prompt}=prepare(city);
  const args=invocation(config,prompt);
  const env={...process.env,PWD:work};
  for(const key of Object.keys(env))if(/^(OLDPWD$|INIT_CWD$|GIT_|GH_|GITHUB_|CLOUDFLARE_|CF_API_)/.test(key)) delete env[key];
  const child=spawn(config.tool,args,{cwd:work,env,stdio:['ignore','pipe','pipe'],detached:process.platform!=='win32'});
  for(const s of ['stdout','stderr'])child[s].pipe(createWriteStream(join(location(city),s+'.log'),{flags:'wx',mode:0o600}));
  let expired=false,force;
  function kill(signal){
    if(!child.pid)return;
    try{if(process.platform!=='win32') process.kill(-child.pid,signal);else child.kill(signal)}catch{}
  }
  const clock=setTimeout(()=>{expired=true;kill('SIGTERM');force=setTimeout(()=>kill('SIGKILL'),3000)},budget(city)*60000);
  const exit=await new Promise(done=>{child.once('error',e=>done(e.message));child.once('close',(code,signal)=>done(code??signal))});
  clearTimeout(clock);clearTimeout(force);
  seal(city,exit,expired);
}

if(op==='freeze') freeze();
else if(config.tool==='session'){
  requireThat(phases.includes(subject),'Select design, a city slug, or refine');
  if(op==='prepare')prepare(subject);
  else if(op==='seal')seal(subject,model==='failed'?1:0);
  else throw Error('Use prepare or seal for app sessions');
}else if(op==='run'&&single){
  requireThat(!subject,'Use run DIR for the selected city');
  await run(city);
  freeze();
}else if(op==='run'){
  requireThat(!subject||subject==='all','Use run DIR for the complete collection');
  await run('design');
  requireThat(status('design')==='submitted','Design failed. Preserve the attempt.');
  const todo=[...all];
  await Promise.all(Array.from({length:config.jobs},async()=>{while(todo.length)await run(todo.shift())}));
  await run('refine');
  freeze();
}else throw Error('Use init, run, prepare, seal, freeze or status');
