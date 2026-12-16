// Driver only. Writers work outside the checkout and never need this file.
import {execFileSync,spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {resolve,join,sep,dirname} from 'node:path';
import {existsSync,mkdirSync,mkdtempSync,realpathSync,writeFileSync,readFileSync,cpSync,createWriteStream,statSync} from 'node:fs';
import {tmpdir,homedir,cpus,totalmem} from 'node:os';
import {finished} from 'node:stream/promises';
import {parseArgs} from 'node:util';
import {digest,check,fingerprint} from './validate.mjs';
import {openPreview} from './serve.mjs';
import {scheduling,writeReports} from './reports.mjs';
import {cities,protocol,verifyProtocol} from './protocol.mjs';

const root=dirname(fileURLToPath(import.meta.url));
const options=Object.fromEntries(['city','track','jobs','jobs-reason'].map(key=>[key,{type:'string',multiple:true}]));
const {values,positionals}=parseArgs({allowPositionals:true,options});
const [op,folder,subject,model,effort]=positionals;
for(const [key,args] of Object.entries(values))
  requireThat(op==='init' && args.length===1,'Select --'+key+' only once at init');
requireThat(positionals.length<=5,'Too many arguments. Use --jobs for city concurrency');
const now=()=>new Date().toISOString();
function requireThat(ok,reason){if(!ok) throw Error(reason)}
function save(p,text){writeFileSync(p,text,{flag:'wx'})}
function json(p,obj){save(p,JSON.stringify(obj,null,2)+'\n')}
const load=p=>readFileSync(p,'utf8');
const getJSON=p=>JSON.parse(load(p));
const all=Object.keys(cities);
const tools=['codex','claude','agy','session'];
function invocation(config,prompt,timed=false){
  const {tool,model,effort}=config;
  const flags=effort==='default'?[]:['--effort',effort];
  if(tool==='codex') {
    const options={'agents.enabled':true,'agents.default_subagent_model':model,
      'skills.include_instructions':false,'skills.bundled.enabled':false,'project_doc_max_bytes':0,
      'allow_login_shell':false,'approval_policy':'never'};
    if(effort!=='default') {
      options.model_reasoning_effort=effort;
      options['agents.default_subagent_reasoning_effort']=effort;
    }
    return ['--search','exec','--skip-git-repo-check','--ignore-user-config','--sandbox','workspace-write',
      '--model',model,...Object.entries(options).flatMap(([key,value])=>['-c',key+'='+JSON.stringify(value)]),
      ...['memories','apps','plugins','hooks'].flatMap(name=>['--disable',name]),'--',prompt];
  }
  const format=timed?['--output-format','stream-json']:[];
  if(tool==='claude') return ['--model',model,...flags,...format,...(timed?['--verbose']:[]),'--safe-mode','--strict-mcp-config',
    '--setting-sources','','--settings',JSON.stringify({
      autoMemoryEnabled:false,permissions:{blockReadsOutsideWorkingDirectories:true}
    }),'--no-session-persistence','--disable-slash-commands','--no-chrome','--permission-mode','acceptEdits',
    '--allowedTools','WebSearch,WebFetch,Agent','-p',prompt];
  return ['--model',model,...flags,...format,'--new-project','--sandbox','--disable-slash-commands',
    '--mode','accept-edits','--settings',JSON.stringify({allowNonWorkspaceAccess:false,toolPermission:'proceed-in-sandbox'}),'-p',prompt];
}

function workerEnv(tool,work,model) {
  // Pass the CLI its own login context, never the coordinator's session or shell startup overrides.
  const env={PWD:work};
  const keys=['PATH','LANG','LC_ALL','LC_CTYPE','TZ','TMPDIR','TMP','TEMP','HOME','USER','LOGNAME',
    'SHELL','SYSTEMROOT','PLAYWRIGHT_BROWSERS_PATH','NODE_PATH'];
  if(tool==='codex')keys.push('CODEX_HOME','OPENAI_API_KEY');
  if(tool==='claude') {
    keys.push('CLAUDE_CONFIG_DIR','CLAUDE_CODE_OAUTH_TOKEN','ANTHROPIC_API_KEY');
    env.CLAUDE_CODE_DISABLE_AUTO_MEMORY='1';
    env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC='1';
    env.CLAUDE_CODE_SUBAGENT_MODEL=model;
  }
  for(const key of keys)if(process.env[key]!==undefined)env[key]=process.env[key];
  if(tool==='agy') {
    const home=process.env.TRAVEL_GUIDE_AGY_HOME;
    requireThat(home && existsSync(home) && realpathSync(home)!==realpathSync(homedir()),
      'Set TRAVEL_GUIDE_AGY_HOME to a dedicated home. See benchmark/RUN.md');
    env.HOME=realpathSync(home);
    const stat=statSync(env.HOME);
    requireThat(stat.isDirectory() && (process.platform==='win32' ||
      (stat.uid===process.getuid() && !(stat.mode & 0o077))),
      'Use a private dedicated home owned by the current user (mode 700)');
    env.AGY_CLI_FORCE_FILE_TOKEN_STORAGE='1';
    for(const file of ['.gemini/GEMINI.md','.gemini/AGENTS.md','.gemini/antigravity-cli/settings.json']) {
      requireThat(!existsSync(join(env.HOME,file)), 'Remove custom guidance from the dedicated agy profile: '+file);
    }
  }
  return env;
}

function checkAgyProfile() {
  // Check the isolated CLI's own view before scheduling or dispatching a paid task.
  const work=mkdtempSync(join(realpathSync(tmpdir()),'guide-profile-'));
  const env=workerEnv('agy',work);
  const probe=(...args)=>execFileSync('agy',args,{
    cwd:work,env,encoding:'utf8',stdio:'pipe',timeout:30000
  }).trim();
  requireThat(probe('conversations','list','--limit','1')==='No saved conversations found.',
    'Start agy with a fresh benchmark home without prior conversations');
  requireThat(probe('mcp','list')==='No MCP servers configured.' && JSON.parse(probe('plugins','list','--json')).length===0,
    'Use a dedicated agy home without MCP servers or plugins');
  try { probe('login','--status'); }
  catch { throw Error('Sign in to the dedicated agy profile using the file storage instructions in benchmark/RUN.md'); }
  return digest(env.HOME);
}

function chooseJobs(tool,model,effort) {
  const work=mkdtempSync(join(realpathSync(tmpdir()),'guide-schedule-'));
  const prompt=[
    'Choose the number of city tasks to run concurrently on this machine.',
    'There are '+cpus().length+' logical CPUs and '+Math.round(totalmem()/2**30)+' GiB of RAM.',
    'One design task runs first, followed by '+all.length+' independent city tasks and a final review.',
    'Each city has 30 minutes to research 100 places and build an interactive website.',
    'Workers may delegate. They share the machine and account. Rate limits are unknown.',
    'Use no tools. Return only a JSON object with integer jobs from 1 to '+all.length+
    ' and a short, non-sensitive string reason. Do not produce guide content.'
  ].join(' ')+'\n';
  save(join(work,'TASK.txt'),prompt);
  const output=execFileSync(tool,invocation({tool,model,effort},prompt),{
    cwd:work,env:workerEnv(tool,work,model),encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:240000
  });
  let choice;
  try { choice=JSON.parse(output); } catch { throw Error('Invalid scheduling JSON. No timed attempts started.'); }
  requireThat(Number.isInteger(choice?.jobs) && choice.jobs>=1 && choice.jobs<=all.length &&
    typeof choice.reason==='string' && choice.reason.trim(),'Invalid scheduling decision. No timed attempts started.');
  console.log('Selected concurrency:',choice.jobs);
  return scheduling(choice.jobs,choice.reason.trim());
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
function dedicatedProfile(){
  const home=process.env.CODEX_HOME;
  const personal=join(homedir(),'.codex');
  requireThat(home && existsSync(home) && home===resolve(home) && (!existsSync(personal) || realpathSync(home)!==realpathSync(personal)),'Set CODEX_HOME to a dedicated benchmark profile');
}
if(op==='init'){
  requireThat(!existsSync(dir) && tools.includes(subject),'init NEW_DIR session|codex|claude|agy [MODEL EFFORT] [--track TRACK] [--city CITY] [--jobs COUNT --jobs-reason REASON]');
  const session=subject==='session';
  if(subject==='codex')dedicatedProfile();
  const {manifest}=protocol(values.track?.[0] ?? 'discovery');
  const requested=values.city?.[0].trim().toLowerCase().replace(/\s+/g,'-');
  const slug=requested==='bengaluru'?'bangalore':requested;
  const single=slug!==undefined;
  requireThat(!session || positionals.length!==4,'Use --city for a single city. Supply both model and effort or omit both.');
  requireThat(!single || all.includes(slug),'Unknown city. Run node benchmark/round.mjs list');
  const rationale=values['jobs-reason']?.[0].trim();
  const requestedJobs=values.jobs?.[0];
  requireThat(!single || requestedJobs===undefined,'Single-city mode has only one city task');
  requireThat(!rationale || requestedJobs!==undefined,'Provide --jobs with --jobs-reason');
  // An external coordinator may already have asked the model. Avoid a second scheduling call.
  if(!single && (session || requestedJobs!==undefined)) requireThat(/^[1-9]\d*$/.test(requestedJobs) && +requestedJobs<=all.length,
    'Set --jobs to the model’s chosen number of concurrent cities (1 to 20)');
  requireThat(session || (model?.trim() && effort?.trim()),'CLI runs require an explicit model and effort');
  const real=join(realpathSync(dirname(dir)),dir.split(sep).at(-1));
  requireThat(!real.startsWith(realpathSync(dirname(root))+sep),'Use an external run directory');
  const version=session?'session':execFileSync(subject,['--version'],{encoding:'utf8',cwd:dirname(dir),env:workerEnv(subject,dirname(dir),model)}).trim();
  const agyHome=subject==='agy'?checkAgyProfile():null;
  const schedule=single ? scheduling(1) : requestedJobs!==undefined
    ? scheduling(+requestedJobs,rationale) : chooseJobs(subject,model,effort);
  mkdirSync(dir,{mode:0o700});
  if(agyHome)save(join(dir,'agy-home.sha256'),agyHome);
  json(join(dir,'round.json'),{tool:subject,model:model||'unknown',effort:effort||'unknown',jobs:schedule.decision.jobs,
    version,created:now(),...manifest,schedule,mode:single?'single':'collection',cities:single?[slug]:all});
  console.log('Created',manifest.track,dir,single?'for '+cities[slug]+'. Begin with '+slug+'.':'for '+all.length+' cities. Begin with design.');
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
const {brief,delivery,preview:mock,stages,cityPrompt}=verifyProtocol(config);
if(config.tool==='codex')dedicatedProfile();
if(config.tool==='agy' && op==='run')
  requireThat(load(join(dir,'agy-home.sha256'))===digest(workerEnv('agy',dir).HOME),
    'Use the same dedicated agy home as at initialization');
requireThat(config.jobs===config.schedule.decision.jobs && Number.isInteger(config.jobs) && config.jobs>0 && config.jobs<=config.cities.length,'Invalid city concurrency');
if(existsSync(join(dir,'frozen.json'))){console.log('Already frozen');process.exit(0)}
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
  const prompt=design||review?stages[phase]:cityPrompt(phase);
  const stage=single?'Build the complete '+cities[phase]+' guide from scratch in one attempt. There is no later review.':
    design?'Only this design stage may include prototype files and HANDOFF.md.':
    review?'Use each finished guide’s city brief.':
    'Adapt the design to '+cities[phase]+'. Research and rank independently. Replace sample content and remove HANDOFF.md.';
  const preview=config.tool!=='session'?
    'Open the city’s URL from `PREVIEW.txt` in a clean browser. Reload after edits. Keep the URL private.':
    design||review?'Run `node preview.mjs <slug>` to build `demo/<slug>/`.':
    'Run `node preview.mjs` to build `demo/`.';
  const instructions=delivery.replace('[STAGE]',stage).replace('[MINUTES]',String(budget(phase)))
    .replace('[PREVIEW]',preview);
  // No checkout or parent run directory in a worker's initial file tree.
  mkdirSync(target);
  const work=mkdtempSync(join(realpathSync(tmpdir()),'guide-task-'));
  const out=join(work,'submission');
  const previous={};
  if(design){
    mkdirSync(out);
    save(join(work,'BRIEF.md'),brief);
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
  const roster=design?cities:review?Object.fromEntries(Object.keys(previous).map(slug=>[slug,cities[slug]])):{[phase]:cities[phase]};
  json(join(work,'CITIES.json'),roster);
  save(join(work,'TASK.txt'),prompt);
  save(join(work,'DELIVERY.md'),instructions);
  save(join(work,'preview.mjs'),mock);
  save(join(target,'delivery.md'),instructions);
  save(join(target,'prompt.txt'),prompt);
  json(join(target,'start.json'),{phase,work,started:now(),seed:seed?getJSON(record('design')).output:null,
    previous,roster:digest(load(join(work,'CITIES.json'))),prompt:digest(prompt),delivery:digest(instructions),minutes:budget(phase)});
  console.log(work);
  return {work,prompt,roster};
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
      load(join(work,'DELIVERY.md'))===load(join(target,'delivery.md')) &&
      start.roster===digest(load(join(work,'CITIES.json'))) &&
      load(join(work,'TASK.txt'))===prompt && load(join(work,'preview.mjs'))===mock,'Inputs changed');
    if(phase==='design')requireThat(load(join(work,'BRIEF.md'))===brief,'Brief changed');
    if(phase==='refine')for(const slug of Object.keys(start.previous))
      requireThat(load(join(work,'prompts',slug+'.txt'))===cityPrompt(slug),'Prompt changed for '+slug);
    // A headless CLI can exit successfully after a denied command without writing any files.
    requireThat(output!==digest('[]'),'Empty submission');
    completed=!issues.length;
    if(phase==='design'){
      for(const f of ['index.html','HANDOFF.md'])requireThat(load(join(raw,f)).trim(),'Missing design file '+f);
    }else if(phase!=='refine')issues.push(...check(raw,config.track));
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
async function freeze(){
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
    await writeReports(dir);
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
      issues=check(site,config.track);
    }catch(e){issues.push(e.message)}
    results[slug]={city:slug,initial:pre.output,output,prompt:digest(prompt),issues,status:issues.length?'failed':'submitted'};
  }
  frozen('design');
  json(lock,{...config,frozen:now(),design:review.seed,refined:review.output,results});
  await writeReports(dir);
  console.log('Frozen',Object.values(results).filter(r=>r.status==='submitted').length,'eligible for review');
  if(Object.values(results).some(r=>r.issues.length))process.exitCode=1;
}
async function run(city){
  if(existsSync(record(city))){console.log(city,'already recorded');return}
  requireThat(status(city)==='pending','Existing unfinished attempt for '+city+'. Inspect it before continuing.');
  // A denied listener must not consume a timed attempt.
  const preview=await openPreview();
  let result;
  try {
    const task=prepare(city);
    await preview.attach(task,cityPrompt,city==='refine');
    result=await dispatch(city,task.work,task.prompt);
  } finally {
    preview.close();
  }
  seal(city,result.exit,result.expired);
}

async function dispatch(city,work,prompt) {
  const args=invocation(config,prompt,true);
  const child=spawn(config.tool,args,{cwd:work,env:workerEnv(config.tool,work,config.model),stdio:['ignore','pipe','pipe'],detached:process.platform!=='win32'});
  const logs=['stdout','stderr'].map(s=>finished(child[s].pipe(
    createWriteStream(join(location(city),s+'.log'),{flags:'wx',mode:0o600}))));
  let expired=false,force;
  function kill(signal){
    if(!child.pid)return;
    try{if(process.platform!=='win32') process.kill(-child.pid,signal);else child.kill(signal)}catch{}
  }
  const clock=setTimeout(()=>{expired=true;kill('SIGTERM');force=setTimeout(()=>kill('SIGKILL'),3000)},budget(city)*60000);
  const exit=await new Promise(done=>{child.once('error',e=>done(e.message));child.once('close',(code,signal)=>done(code??signal))});
  clearTimeout(clock);clearTimeout(force);
  await Promise.all(logs);
  return {exit,expired};
}

if(op==='freeze') await freeze();
else if(config.tool==='session'){
  requireThat(phases.includes(subject),'Select design, a city slug, or refine');
  if(op==='prepare')prepare(subject);
  else if(op==='seal')seal(subject,model==='failed'?1:0);
  else throw Error('Use prepare or seal for app sessions');
}else if(op==='run'&&single){
  requireThat(!subject,'Use run DIR for the selected city');
  await run(city);
  await freeze();
}else if(op==='run'){
  requireThat(!subject||subject==='all','Use run DIR for the complete collection');
  await run('design');
  requireThat(status('design')==='submitted','Design failed. Preserve the attempt.');
  const todo=[...all];
  await Promise.all(Array.from({length:config.jobs},async()=>{while(todo.length)await run(todo.shift())}));
  await run('refine');
  await freeze();
}else throw Error('Use init, run, prepare, seal, freeze or status');
