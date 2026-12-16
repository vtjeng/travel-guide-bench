import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {chmodSync,cpSync,linkSync,realpathSync,symlinkSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {basename,join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const read=path=>readFileSync(path,'utf8');
const json=path=>JSON.parse(read(path));
const page=`<!doctype html><html><head><title>Fixture</title></head><body>
<!-- guide-nav --><p><!-- guide-disclosure --></p>
<pre data-guide-prompt><!-- original-prompt --></pre><a href="prompt.txt">City brief</a>
</body></html>`;
// Boundary ranks and coordinates are checked by the real export validator.
const records=Array.from({length:100},(_,i)=>({rank:i+1,name:'Place '+i,lat:0,lng:0}));
const mapsUrl='https://www.google.com/maps/search/?api=1&query=Sydney';
function fixture(t) {
  const base=mkdtempSync(join(tmpdir(),'guide-test-'));
  t.after(()=>rmSync(base,{recursive:true,force:true}));
  const kit=join(base,'kit'),run=join(base,'run');
  for(const name of ['benchmark','briefs'])cpSync(join(root,name),join(kit,name),{recursive:true});
  const env={...process.env,TMPDIR:base,TEMP:base,TMP:base};
  const node=(cwd,...args)=>execFileSync(process.execPath,args,{
    cwd,env,encoding:'utf8',stdio:'pipe'
  }).trim();
  const round=(action,...args)=>node(kit,'benchmark/round.mjs',action,run,...args);
  const preview=(work,...args)=>node(work,'preview.mjs',...args);
  const handoff=()=>node(kit,'benchmark/handoff.mjs',run);
  return {base,kit,run,round,preview,handoff,env};
}
function submit(work,guided=false) {
  writeFileSync(join(work,'submission/index.html'),page);
  writeFileSync(join(work,'submission/places.json'),JSON.stringify(guided?records.map(r=>({...r,mapsUrl})):records));
}
function checkRendered(folder,prompt) {
  const html=read(join(folder,'index.html'));
  assert.match(html,/<span data-guide-disclosure>AI /);
  assert.match(html,/<meta property="og:description" content="AI /);
  assert.match(html,/<meta property="og:title" content="Sydney 100"/);
  assert.doesNotMatch(html,/<!-- (guide-nav|guide-disclosure|original-prompt) -->/);
  assert.equal(read(join(folder,'prompt.txt')),prompt);
  assert.ok(html.includes(prompt.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')));
}
test('Discovery uses a neutral export and renders copies without touching the archive',t=>{
  const {kit,run,round,preview,handoff}=fixture(t);
  round('init','session','--city','sydney');
  const work=round('prepare','sydney');
  const prompt=read(join(work,'TASK.txt'));
  assert.equal(prompt,read(join(kit,'briefs/v9/discovery.md')).replaceAll('[CITY]','Sydney'));
  assert.doesNotMatch(prompt+read(join(work,'DELIVERY.md')),/Google Maps|mapsUrl|Guided/);
  const delivery=read(join(work,'DELIVERY.md'));
  assert.match(delivery,/how many subagents/);
  // A single city has no slug argument, handoff file or CLI preview server.
  assert.match(delivery,/node preview\.mjs/);
  assert.doesNotMatch(delivery,/PREVIEW\.txt|<slug>|HANDOFF\.md/);
  submit(work);
  preview(work);
  checkRendered(join(work,'demo'),prompt);
  round('seal','sydney');
  round('freeze');
  const frozen=json(join(run,'frozen.json'));
  // Both tracks report the revision of the briefs, independently of the delivery format.
  assert.equal(frozen.brief,'v9');
  assert.equal(frozen.track,'discovery');
  assert.equal(frozen.delivery,4);
  const usage=json(join(run,'usage.json'));
  assert.equal(usage.status,'unavailable');
  assert.equal(usage.tokens,null);
  assert.deepEqual(Object.keys(json(join(run,'timing.json')).tasks),['sydney']);
  const output=handoff();
  const reports=[...output.matchAll(/^Private report (.+)$/gm)];
  assert.equal(reports.length,3);
  for(const [,path] of reports)assert.deepEqual(json(path),json(join(run,basename(path))));
  checkRendered(output.match(/^Local guide (.+)$/m)[1],prompt);
  const archive=output.match(/^Private archive (.+)$/m)[1];
  assert.equal(execFileSync('tar',['-xOf',archive,'collection/sydney/raw/index.html'],{encoding:'utf8'}),page);
  assert.equal(read(join(run,'sydney/raw/index.html')),page);
  writeFileSync(join(run,'concurrency.json'),JSON.stringify({frozenSha256:'other run'}));
  assert.throws(handoff,/Report does not match/);
  writeFileSync(join(run,'frozen.json'),JSON.stringify({...frozen,track:'guided'}));
  assert.throws(handoff,/protocol|inputs/);
});
test('invalid track, missing collection choice and changing tracks are rejected',t=>{
  const {round,run}=fixture(t);
  assert.throws(()=>round('init','session','--city','sydney','--track','other'),/track/);
  assert.throws(()=>round('init','session'),/jobs/);
  round('init','session','--jobs','3');
  assert.throws(()=>round('prepare','design','--track','guided'),/init/);
  const path=join(run,'round.json');
  writeFileSync(path,JSON.stringify({...json(path),track:'guided'}));
  assert.throws(()=>round('prepare','design'),/unmodified kit/);
});

test('Guided carries the same track and delegation rules through a complete collection',t=>{
  const {kit,run,round,preview,handoff}=fixture(t);
  const slugs=Object.keys(json(join(kit,'benchmark/cities.json')));
  // Exercise a non-default choice independently of the single-city path.
  round('init','session','--track','guided','--jobs','4','--jobs-reason','Available RAM');
  const design=round('prepare','design');
  assert.equal(read(join(design,'BRIEF.md')),read(join(kit,'briefs/v9/guided.md')));
  writeFileSync(join(design,'submission/HANDOFF.md'),'Replace the sample.');
  submit(design,true);
  preview(design,'sydney');
  const prompt=read(join(design,'BRIEF.md')).replaceAll('[CITY]','Sydney');
  checkRendered(join(design,'demo/sydney'),prompt);
  round('seal','design');
  for(const slug of slugs) {
    const city=round('prepare',slug);
    assert.deepEqual(Object.keys(json(join(city,'CITIES.json'))),[slug]);
    assert.match(read(join(city,'TASK.txt')),/Google Maps/);
    assert.match(read(join(city,'DELIVERY.md')),/mapsUrl/);
    rmSync(join(city,'submission/HANDOFF.md'));
    round('seal',slug);
  }
  const review=round('prepare','refine');
  preview(review,'sydney');
  checkRendered(join(review,'demo/sydney'),prompt);
  round('seal','refine');
  round('freeze');
  const frozen=json(join(run,'frozen.json'));
  // Both tracks report the revision of the briefs, independently of the delivery format.
  assert.equal(frozen.brief,'v9');
  assert.equal(frozen.jobs,4);
  const concurrency=json(join(run,'concurrency.json'));
  assert.equal(concurrency.decision.reason,'Available RAM');
  // The session harness deliberately dispatches cities sequentially despite the requested four.
  assert.equal(concurrency.peakCityTasks,1);
  assert.equal(frozen.track,'guided');
  assert.equal(frozen.delegation,'model-chosen');
  for(const stage of ['design',...slugs,'refine']) {
    const contract=read(join(run,stage,'delivery.md'));
    assert.match(contract,/how many subagents/);
    assert.doesNotMatch(contract,/\[(MINUTES|STAGE|EXPORT|PREVIEW)\]|PREVIEW\.txt/);
    // Only the shared design and review sessions need a slug to choose a preview.
    const shared=stage==='design'||stage==='refine';
    assert.match(contract,/node preview\.mjs/);
    assert.equal(contract.includes('<slug>'),shared);
    assert.match(contract,/mapsPinReason/);
  }
  assert.match(handoff(),/Eligible for review 20 of 20/);
});

test('Guided checks destinations explicitly and Discovery has no provider requirement',async t=>{
  const {base}=fixture(t);
  const {check}=await import('../benchmark/validate.mjs');
  const site=join(base,'submission');
  mkdirSync(site);
  submit(base);
  assert.deepEqual(check(site,'discovery'),[]);
  assert.throws(()=>check(site),/track/);
  assert.match(check(site,'guided')[0],/Google Maps/);
  const places=records.map(r=>({...r,mapsUrl}));
  // An unnamed numeric destination needs an explanation only in Guided.
  places[0].mapsUrl='https://www.google.com/maps/search/?api=1&query=1.2,103.8';
  writeFileSync(join(site,'places.json'),JSON.stringify(places));
  assert.match(check(site,'guided')[0],/mapsPinReason/);
  places[0].mapsPinReason='No named trailhead';
  writeFileSync(join(site,'places.json'),JSON.stringify(places));
  assert.deepEqual(check(site,'guided'),[]);
});

test('the host escapes public text and rejects missing, repeated and inert slots',async ()=>{
  const {renderGuide}=await import('../benchmark/preview.mjs');
  const render=source=>renderGuide(source,{city:'A "city" & B',prompt:'<b> $&',navigation:'<nav>Guide</nav>'});
  const html=render(page);
  assert.ok(html.includes('A &quot;city&quot; &amp; B 100'));
  assert.ok(html.includes('&lt;b&gt; $&amp;'));
  for(const slot of ['<!-- guide-nav -->','<!-- guide-disclosure -->','<!-- original-prompt -->']){
    assert.throws(()=>render(page.replace(slot,'')),/slot/);
    assert.throws(()=>render(page.replace(slot,slot+slot)),/slot/);
    assert.throws(()=>render(page.replace(slot,'<script>'+slot+'</script>')),/slot/);
  }
  assert.throws(()=>render(page.replace('</head>','<meta property="og:title"></head>')),/Open Graph/);
  assert.throws(()=>render(page.replace('href=','data-href=')),/direct link/);
});

test('all three briefs rank the best 100 without geographic weighting',()=>{
  // Even a geographic tiebreaker would change the selection criterion.
  for(const file of ['prompts/detailed-city-guide.md','briefs/v9/discovery.md','briefs/v9/guided.md']) {
    const brief=read(join(root,file));
    assert.match(brief,/100 best things to do/i,file);
    assert.match(brief,/\brank\b/i,file);
    assert.match(brief,/give no weight to geographic representation, even as a tiebreaker\./i,file);
  }
});

test('the detailed prompt and Guided brief share the editorial process',()=>{
  // Discovery is the control. Only Guided specifies how to review the unranked pool.
  assert.equal(read(join(root,'briefs/v9/discovery.md')),read(join(root,'briefs/v8/discovery.md')));
  const guided=read(join(root,'briefs/v9/guided.md'));
  // A visitor may need to understand the language of a tour or performance.
  assert.match(guided,/language requirements.*?taking part/i);
  assert.match(guided,/omissions.*?pool without the ranking.*?without a reservation.*?filters/s);
  for(const file of ['prompts/detailed-city-guide.md','briefs/v9/guided.md']){
    const text=read(join(root,file));
    // Local sources should inform discovery, the omissions review and practical checks.
    assert.match(text,/languages people use locally.*?find ideas.*?what you missed/is,file);
    assert.match(text,/verify access and booking details with local sources/i,file);
    assert.match(text,/independent.*?far more than 100.*?merge.*?rank.*?(?:categories|filters)/is,file);
    assert.doesNotMatch(text,/\b(?:earlier|previous|prior|existing) (?:city )?(?:guides?|lists?)\b/i,file);
  }
});

test('the standalone guide works without the benchmark kit',()=>{
  // The reader can paste the prompt directly and choose how to view the result.
  const brief=read(join(root,'prompts/detailed-city-guide.md'));
  assert.doesNotMatch(brief,/benchmark|runner|DELIVERY\.md|\[CITY\]/i);
  assert.match(brief,/clickable pins.*?ranked and searchable list.*?verified Google Maps link/s);
  assert.match(brief,/desktop and mobile.*?present it to me/s);
});

// Simulate the external CLI at the process boundary. No network, account or model calls.
function fakeCLI(t,tool) {
  const context=fixture(t);
  const {base,env}=context;
  env.PATH=base+':'+env.PATH;
  env.CODEX_HOME=join(base,'profile');
  env.TRAVEL_GUIDE_AGY_HOME=join(base,'clean-home');
  mkdirSync(env.TRAVEL_GUIDE_AGY_HOME,{mode:0o700});
  env.COORDINATOR_CONTEXT='private-marker';
  env.CLAUDE_CODE_PROJECT_DIR_NAME='shared-memory';
  env.CLAUDE_CODE_DISABLE_AUTO_MEMORY='0';
  env.ANTHROPIC_CUSTOM_HEADERS='unrelated';
  env.CLAUDE_CODE_SUBAGENT_MODEL='unrelated';
  mkdirSync(join(env.CODEX_HOME,'sessions'),{recursive:true});
  writeFileSync(join(base,tool),`#!${process.execPath}
const fs=require('node:fs');
const assert=require('node:assert/strict');
for(const key of ['COORDINATOR_CONTEXT','CLAUDE_CODE_PROJECT_DIR_NAME','ANTHROPIC_CUSTOM_HEADERS'])
  assert.equal(process.env[key],undefined);
if(${JSON.stringify(tool)}==='agy'){
  assert.equal(process.env.AGY_CLI_FORCE_FILE_TOKEN_STORAGE,'1');
  assert.equal(fs.realpathSync(process.env.HOME),fs.realpathSync(__dirname+'/clean-home'));
  if(process.argv[2]==='login')process.exit();
  if(process.argv[2]==='plugins'){console.log('[]');process.exit();}
  if(process.argv[2]==='mcp'){console.log('No MCP servers configured.');process.exit();}
  if(process.argv[2]==='conversations'){
    console.log(fs.existsSync(__dirname+'/prior')?'Previous run':'No saved conversations found.');
    process.exit();
  }
}
if(process.argv.includes('--version')){console.log('fixture');process.exit();}
if(${JSON.stringify(tool)}==='claude') {
  for(const flag of ['--safe-mode','--setting-sources','--strict-mcp-config','--no-session-persistence','--disable-slash-commands'])
    assert.ok(process.argv.includes(flag));
  assert.equal(process.argv[process.argv.indexOf('--setting-sources')+1],'');
  assert.equal(process.env.CLAUDE_CODE_DISABLE_AUTO_MEMORY,'1');
  assert.equal(process.env.CLAUDE_CODE_SUBAGENT_MODEL,'test-model');
  assert.equal(JSON.parse(process.argv[process.argv.indexOf('--settings')+1]).permissions.blockReadsOutsideWorkingDirectories,true);
}
if(${JSON.stringify(tool)}==='agy') {
  for(const flag of ['--new-project','--sandbox','--disable-slash-commands'])assert.ok(process.argv.includes(flag));
  const settings=JSON.parse(process.argv[process.argv.indexOf('--settings')+1]);
  assert.equal(settings.toolPermission,'proceed-in-sandbox');
  assert.equal(settings.allowNonWorkspaceAccess,false);
}
const prompt=fs.readFileSync('TASK.txt','utf8');
assert.equal(prompt,process.argv.at(-1));
assert.ok(process.argv.includes('test-model'));
if(!fs.existsSync('submission')) {
  assert.ok(!process.argv.includes('--output-format'));
  assert.match(prompt,/concurrently/);
  assert.doesNotMatch(prompt,/Guided|Discovery/);
  console.log(fs.existsSync(__dirname+'/choice') ? fs.readFileSync(__dirname+'/choice','utf8') : '{"jobs":3,"reason":"Test scheduling"}');
  process.exit();
}
// CLI leads use the running server and need no app-session commands.
const instructions=fs.readFileSync('DELIVERY.md','utf8');
assert.ok(instructions.includes('PREVIEW.txt'));
assert.ok(!instructions.includes('preview.mjs'));
const links=fs.readFileSync('PREVIEW.txt','utf8').trim().split('\\n');
assert.equal(links.length,Object.keys(JSON.parse(fs.readFileSync('CITIES.json'))).length);
assert.ok(links.every(url=>url.startsWith('http://127.0.0.1:')));
const design=fs.existsSync('BRIEF.md'),review=fs.existsSync('prompts');
const phase=design?'design':review?'refine':Object.keys(JSON.parse(fs.readFileSync('CITIES.json')))[0];
if(!review) {
  fs.writeFileSync('submission/index.html',${JSON.stringify(page)});
  fs.writeFileSync('submission/places.json',${JSON.stringify(JSON.stringify(records))});
  if(design)fs.writeFileSync('submission/HANDOFF.md','Fixture');
  else if(fs.existsSync('submission/HANDOFF.md'))fs.unlinkSync('submission/HANDOFF.md');
}
if(${JSON.stringify(tool)}==='codex'){
  assert.ok(process.argv.includes('agents.enabled=true'));
  assert.ok(process.argv.includes('agents.default_subagent_reasoning_effort="high"'));
  assert.ok(!process.argv.includes('--ephemeral'));
  const id='private-'+phase;
  const session=(name,parent_thread_id)=>{
    // The second cumulative snapshot supersedes the first. Reasoning is included in output.
    const snapshot=n=>({payload:{type:'token_count',info:{total_token_usage:{
      input_tokens:n,cached_input_tokens:2,output_tokens:3,reasoning_output_tokens:1,total_tokens:n+3
    }}}});
    fs.writeFileSync(process.env.CODEX_HOME+'/sessions/rollout-'+name+'.jsonl',
      [{payload:{id:name,parent_thread_id}},snapshot(3),snapshot(5)].map(v=>JSON.stringify(v)).join('\\n'));
  };
  session(id);
  if(design){session(id+'-child',id);session(id+'-grandchild',id+'-child');}
  console.error('session id: '+id+'\\ntokens used\\n6');
} else {
  assert.equal(process.argv[process.argv.indexOf('--output-format')+1],'stream-json');
  if(${JSON.stringify(tool)}==='claude') {
    assert.ok(process.argv.includes('--verbose'));
    // Two models, one cache write and a smaller top-level count distinguish delegated work.
    console.log(JSON.stringify({type:'result',usage:{input_tokens:1},subagent_stats:{spawned:1},modelUsage:{
      lead:{inputTokens:2,cacheCreationInputTokens:3,cacheReadInputTokens:11,outputTokens:5,thinkingTokens:2},
      delegate:{inputTokens:1,cacheCreationInputTokens:0,cacheReadInputTokens:6,outputTokens:3,thinkingTokens:1}
    }}));
  } else {
    // The CLI excludes cache reads from total_tokens and includes thinking in output.
    console.log(JSON.stringify({event:'result',result:{usage:{
      input_tokens:7,output_tokens:4,thinking_tokens:2,cache_read_tokens:13,total_tokens:11
    }}}));
  }
}
`,{mode:0o700});
  return context;
}

test('one coordinator runs a CLI collection and reports only timed sessions and descendants',async t=>{
  const {run,round,handoff}=fakeCLI(t,'codex');
  round('init','codex','test-model','high');
  round('run');
  const {digest}=await import('../benchmark/validate.mjs');
  const hash=digest(read(join(run,'frozen.json')));
  const reports=['timing','concurrency','usage'].map(name=>{
    const data=read(join(run,name+'.json'));
    assert.doesNotMatch(data,/private-design|TASK.txt|stderr.log/);
    assert.equal(JSON.parse(data).frozenSha256,hash);
    return JSON.parse(data);
  });
  const [timing,schedule,usage]=reports;
  assert.equal(schedule.decision.jobs,3);
  assert.ok(schedule.peakCityTasks<=schedule.decision.jobs);
  // One design, twenty cities and one review. Design has two additional descendants.
  assert.equal(Object.keys(timing.tasks).length,22);
  assert.equal(usage.status,'complete');
  assert.equal(usage.subagents,2);
  assert.equal(usage.tokens.excludingCachedInput,24*6);
  assert.equal(usage.cityTokens.excludingCachedInput,20*6);
  assert.equal(usage.tokens.includingCachedInput,24*8);
  const archive=handoff().match(/^Private archive (.+)$/m)[1];
  assert.doesNotMatch(execFileSync('tar',['-tzf',archive],{encoding:'utf8'}),/usage.json|timing.json|concurrency.json|stderr.log/);
});
test('CLI scheduling rejects bad counts and single-city runs skip scheduling',t=>{
  const {base,round,run}=fakeCLI(t,'claude');
  // Zero cannot start a city and must not cause a silent default.
  writeFileSync(join(base,'choice'),'{"jobs":0,"reason":"invalid"}');
  assert.throws(()=>round('init','claude','test-model','high'),/Invalid scheduling/);
  round('init','claude','test-model','high','--city','sydney');
  round('run');
  const usage=json(join(run,'usage.json'));
  // Combine both models, with three cache writes and seventeen reads.
  assert.deepEqual(usage.tokens,{uncachedInput:6,cachedInput:17,output:8,reasoningOutput:3,
    excludingCachedInput:14,includingCachedInput:31});
  assert.equal(usage.subagents,1);
});

test('an external scheduling session can supply its decision without a second call',t=>{
  const {base,round,run}=fakeCLI(t,'agy');
  writeFileSync(join(base,'choice'),'would fail if called');
  // Request every city at once to cover the full roster boundary.
  round('init','agy','test-model','high','--jobs','20','--jobs-reason','Independent scheduler');
  assert.deepEqual(json(join(run,'round.json')).schedule.decision,{jobs:20,reason:'Independent scheduler'});
});

test('agy requires an isolated login profile and rejects prior conversations before running',t=>{
  const {base,env,round,run}=fakeCLI(t,'agy');
  const home=env.TRAVEL_GUIDE_AGY_HOME;
  delete env.TRAVEL_GUIDE_AGY_HOME;
  const init=()=>round('init','agy','test-model','high','--city','sydney');
  assert.throws(init,/dedicated home/);
  env.TRAVEL_GUIDE_AGY_HOME=home;
  if(process.platform!=='win32') {
    // Group access would expose the file-backed sign-in.
    chmodSync(home,0o750);
    assert.throws(init,/private dedicated home/);
    chmodSync(home,0o700);
  }
  writeFileSync(join(base,'prior'),'historical');
  assert.throws(init,/prior conversations/);
  rmSync(join(base,'prior'));
  init();
  env.TRAVEL_GUIDE_AGY_HOME=base;
  assert.throws(()=>round('run'),/same dedicated agy home/);
  env.TRAVEL_GUIDE_AGY_HOME=home;
  round('run');
  // Count cache reads once and leave the number of delegates unknown.
  const report=json(join(run,'usage.json'));
  assert.deepEqual(report.tokens,{uncachedInput:7,cachedInput:13,output:4,reasoningOutput:2,
    excludingCachedInput:11,includingCachedInput:24});
  assert.equal(report.subagents,null);
});

test('a successful CLI exit with an empty submission cannot enter review',t=>{
  const {round,run}=fixture(t);
  round('init','session','--city','sydney');
  round('prepare','sydney');
  assert.throws(()=>round('seal','sydney'));
  const attempt=json(join(run,'sydney/result.json'));
  assert.equal(attempt.exit,0);
  assert.equal(attempt.completed,false);
  assert.throws(()=>round('freeze'));
  assert.deepEqual(json(join(run,'frozen.json')).results.sydney.issues,['Empty submission']);
});

test('preview renders current files, restricts reads to the task and closes after use',async t=>{
  const {openPreview}=await import('../benchmark/serve.mjs');
  const work=realpathSync(fixture(t).base);
  // Use review layout so the preview must route through a supplied city slug.
  const folder=join(work,'submission/sydney'), assets=join(folder,'assets');
  mkdirSync(assets,{recursive:true});
  const preview=await openPreview();
  t.after(()=>preview.close());
  const prompt='Sydney <brief>';
  await preview.attach({work,roster:{sydney:'Sydney'}},()=>prompt,true);
  const url=read(join(work,'PREVIEW.txt')).trim();
  const get=async path=>(await fetch(url+path)).text();
  // Check the empty state before the lead writes its first version.
  assert.equal((await fetch(url)).status,404);
  writeFileSync(join(folder,'index.html'),page);
  assert.match(await get(''),/Sydney &lt;brief&gt;/);
  assert.equal(await get('prompt.txt'),prompt);
  writeFileSync(join(folder,'index.html'),page.replace('Fixture','Revision'));
  assert.match(await get('index.html'),/Revision/);
  writeFileSync(join(assets,'local.js'),'local');
  assert.equal(await get('assets/local.js?v=1'),'local');
  // Neither a private file nor a link to it may leave the task.
  const secret=join(work,'private');
  writeFileSync(secret,'private');
  symlinkSync(secret,join(assets,'symlink'));
  symlinkSync(work,join(assets,'parent'));
  linkSync(secret,join(assets,'hardlink'));
  for(const path of ['private','assets/symlink','assets/parent/private','assets/hardlink',
    'assets/%2e%2e%2f%2e%2e%2f%2e%2e%2fprivate','../other/prompt.txt','/prompt.txt','%ZZ'])
    assert.equal((await fetch(new URL(path,url))).status,404,path);
  assert.equal((await fetch(url,{method:'POST'})).status,404);
  assert.equal((await fetch(url)).headers.get('referrer-policy'),'no-referrer');
  preview.close();
  await assert.rejects(fetch(url));
});

test('incomplete or contradictory streams leave total usage unknown',async t=>{
  const {writeReports}=await import('../benchmark/reports.mjs');
  const {base}=fixture(t);
  // Start with consistent counts, then break one invariant in each stream.
  const record=(total=3)=>JSON.stringify({event:'result',result:{usage:{
    input_tokens:1,output_tokens:2,cache_read_tokens:0,thinking_tokens:1,total_tokens:total
  }}});
  for(const stdout of ['',record(4),record()+'\n'+record(),record()+'\n{']) {
    const dir=mkdtempSync(join(base,'partial-'));
    mkdirSync(join(dir,'sydney'));
    writeFileSync(join(dir,'frozen.json'),JSON.stringify({tool:'agy',mode:'single',cities:['sydney']}));
    writeFileSync(join(dir,'sydney/result.json'),'{}');
    writeFileSync(join(dir,'sydney/stdout.log'),stdout);
    await writeReports(dir);
    const report=json(join(dir,'usage.json'));
    assert.equal(report.status,'unavailable');
    assert.equal(report.tokens,null);
  }
});
