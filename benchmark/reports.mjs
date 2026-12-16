// Driver only. Never copy session IDs, log text or private paths into a report.
import {createReadStream, readdirSync, readFileSync, writeFileSync} from 'node:fs';
import {cpus, totalmem} from 'node:os';
import {join} from 'node:path';
import {createInterface} from 'node:readline';
import {digest} from './validate.mjs';

export function scheduling(jobs,reason) {
  return {decision:{jobs,reason:reason || null},logicalCPUs:cpus().length,memoryGiB:totalmem()/2**30};
}

function peak(cities,tasks) {
  const intervals=cities.map(city=>tasks[city]);
  // A city that ends just as the next starts occupies the same slot.
  return Math.max(...intervals.map(({started})=>
    intervals.filter(t=>t.started<=started && t.ended>started).length));
}

async function* events(file) {
  const stream=createReadStream(file);
  const lines=createInterface({input:stream,crlfDelay:Infinity});
  try {
    for await(const line of lines) if(line.trim()) yield line;
  } finally {
    stream.destroy();
  }
}

async function indexSessions(directory) {
  const paths=new Map(),children=new Map();
  for(const entry of readdirSync(directory,{recursive:true,withFileTypes:true})) {
    if(!entry.isFile() || !/^rollout-.*\.jsonl$/.test(entry.name))continue;
    const file=join(entry.parentPath,entry.name);
    for await(const line of events(file)) {
      const {id,parent_thread_id:parent}=JSON.parse(line).payload;
      if(!id || paths.has(id))throw Error('Invalid session index');
      paths.set(id,file);
      if(parent) {
        if(!children.has(parent))children.set(parent,[]);
        children.get(parent).push(id);
      }
      break;
    }
  }
  return {paths,children};
}

async function counts(file) {
  // Codex writes cumulative snapshots. Adding snapshots counts early turns repeatedly.
  let last;
  for await(const line of events(file)) {
    if(!line.includes('"token_count"'))continue;
    const {payload}=JSON.parse(line);
    if(payload?.type==='token_count' && payload.info?.total_token_usage) last=payload.info.total_token_usage;
  }
  if(!last) throw Error('No usage snapshot');
  const {input_tokens:input,cached_input_tokens:cachedInput,output_tokens:output,
    reasoning_output_tokens:reasoningOutput,total_tokens:includingCachedInput}=last;
  return tokens(count(input)-cachedInput,cachedInput,output,reasoningOutput,includingCachedInput);
}

function count(n) {
  if(!Number.isSafeInteger(n) || n<0)throw Error('Invalid count');
  return n;
}

function tokens(uncachedInput,cachedInput,output,reasoningOutput,total) {
  const excludingCachedInput=uncachedInput+output,includingCachedInput=excludingCachedInput+cachedInput;
  [uncachedInput,cachedInput,output,reasoningOutput,includingCachedInput].forEach(count);
  if(reasoningOutput>output || total!==includingCachedInput)throw Error('Inconsistent usage');
  return {uncachedInput,cachedInput,output,reasoningOutput,excludingCachedInput,includingCachedInput};
}

function sum(rows) {
  if(!rows.length)throw Error('Missing records');
  return Object.fromEntries(Object.keys(rows[0]).map(k=>[k,count(rows.reduce((total,row)=>total+row[k],0))]));
}

async function streamCounts(file,tool) {
  let result;
  for await(const line of events(file)) {
    const event=JSON.parse(line);
    if((tool==='claude'?event.type:event.event)!=='result')continue;
    if(result)throw Error('Repeated final result');
    result=event;
  }
  if(tool==='claude') {
    // The top-level usage can omit delegates. modelUsage already includes the lead.
    const models=result.modelUsage;
    if(!models || typeof models!=='object' || Array.isArray(models))throw Error('Missing model usage');
    const subagents=result.subagent_stats?.spawned;
    const totals=sum(Object.values(models).map(row=>{
      const input=count(row.inputTokens)+count(row.cacheCreationInputTokens);
      return tokens(input,row.cacheReadInputTokens,row.outputTokens,row.thinkingTokens,
        input+row.cacheReadInputTokens+row.outputTokens);
    }));
    return {tokens:totals,subagents:subagents==null?null:count(subagents)};
  }
  const {input_tokens:input,output_tokens:output,thinking_tokens:thinking,
    cache_read_tokens:cached,total_tokens:total}=result.result.usage;
  // agy reports the sum before cache reads.
  return {tokens:tokens(input,cached,output,thinking,count(total)+cached),subagents:null};
}

async function usage(dir,frozen,tasks) {
  const {model,effort,tool,version,track,mode,jobs,created}=frozen;
  const summary={model,effort,tool,version,track,mode,jobs,elapsedMs:Date.parse(frozen.frozen)-Date.parse(created),
    scope:'Timed tasks and recorded subagents. Excludes scheduling and preflight.',
    counting:'Uncached input plus output. Output includes reasoning. Cached input is separate.'};
  const unknown=reason=>({...summary,status:'unavailable',reason,tokens:null,cityTokens:null,subagents:null});
  if(!['codex','claude','agy'].includes(tool))return unknown('This runner has no verifiable token records for this tool.');
  if(tool==='codex' && !process.env.CODEX_HOME)return unknown('Dedicated Codex session directory unavailable.');
  try {
    const sessions=tool==='codex'?await indexSessions(join(process.env.CODEX_HOME,'sessions')):null;
    const seen=new Set(),reports={};
    for(const [phase,{elapsedMs}] of Object.entries(tasks)) {
      if(!sessions) {
        reports[phase]={elapsedMs,...await streamCounts(join(dir,phase,'stdout.log'),tool)};
        continue;
      }
      const {paths,children}=sessions;
      const log=readFileSync(join(dir,phase,'stderr.log'),'utf8');
      const root=log.match(/^session id:\s*(\S+)/m)?.[1];
      const reported=log.match(/tokens used\s*\n([\d,]+)\s*$/)?.[1];
      if(!root || !reported) return unknown('Incomplete CLI usage record for '+phase);
      const rows=[],pending=[root];
      while(pending.length) {
        const id=pending.pop();
        if(seen.has(id) || !paths.has(id))return unknown('Missing or repeated session for '+phase);
        seen.add(id);
        rows.push(await counts(paths.get(id)));
        pending.push(...(children.get(id)??[]));
      }
      if(rows[0].excludingCachedInput!==Number(reported.replaceAll(',','')))
        return unknown('CLI and session counts disagree for '+phase);
      reports[phase]={elapsedMs,subagents:rows.length-1,tokens:sum(rows)};
    }
    const rows=Object.values(reports);
    const subagents=rows.some(r=>r.subagents===null)?null:count(rows.reduce((n,r)=>n+r.subagents,0));
    return {...summary,status:'complete',subagents,
      tokens:sum(rows.map(r=>r.tokens)),
      cityTokens:sum(frozen.cities.map(city=>reports[city].tokens)),tasks:reports};
  } catch {
    return unknown('Missing, incomplete or invalid private session records.');
  }
}

export async function writeReports(dir) {
  const manifest=readFileSync(join(dir,'frozen.json'));
  const frozen=JSON.parse(manifest);
  const {cities,design,refined,model,effort,schedule}=frozen;
  const stages=frozen.mode==='single'?cities:['design',...cities,'refine'];
  const tasks={};
  for(const phase of stages) {
    const {started,ended,minutes,elapsedMs,status,timedOut,prompt,delivery,output}=
      JSON.parse(readFileSync(join(dir,phase,'result.json')));
    tasks[phase]={started,ended,minutes,elapsedMs,status,timedOut,prompt,delivery,output};
  }
  const save=(name,data)=>writeFileSync(join(dir,name+'.json'),
    JSON.stringify({frozenSha256:digest(manifest),...data},null,2)+'\n',{flag:'wx',mode:0o600});
  save('timing',{design,refined,tasks});
  save('concurrency',{model,effort,...schedule,peakCityTasks:peak(cities,tasks)});
  const report=await usage(dir,frozen,tasks);
  save('usage',report);
  if(report.status==='unavailable')console.warn('Usage unavailable:',report.reason);
}
