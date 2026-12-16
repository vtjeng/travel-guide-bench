// Driver only. Render the submission as data. Never run a worker's preview script.
import {randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {constants} from 'node:fs';
import {open,realpath,stat,writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {extname,join} from 'node:path';
import {renderPreview} from './preview.mjs';

const types={
  '.html':'text/html; charset=utf-8','.txt':'text/plain; charset=utf-8','.json':'application/json',
  '.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml',
  '.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp',
  '.avif':'image/avif','.gif':'image/gif','.woff':'font/woff','.woff2':'font/woff2','.wasm':'application/wasm'
};

async function readAsset(path) {
  // Reject links in parent directories and special files. Check the open handle before reading.
  if(await realpath(path)!==path)throw Error('Indirect path');
  const file=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try {
    const info=await file.stat(),current=await stat(path);
    if(!info.isFile() || info.nlink!==1 || current.dev!==info.dev || current.ino!==info.ino ||
      await realpath(path)!==path)throw Error('Unsafe file');
    return await file.readFile();
  } finally {await file.close()}
}

export async function openPreview() {
  let work,roster,cityPrompt,review;
  const prefix='/'+randomBytes(24).toString('hex')+'/';
  const server=createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    res.setHeader('Content-Security-Policy',"frame-ancestors 'none'; worker-src 'self' blob:");
    res.setHeader('X-Content-Type-Options','nosniff');
    try {
      if(!roster || req.headers.host!==host || req.headers['service-worker'] || !['GET','HEAD'].includes(req.method) || !req.url.startsWith(prefix))
        throw Error('Unknown preview');
      const path=decodeURIComponent(req.url.split('?')[0].slice(prefix.length));
      const [slug,...parts]=path.split('/');
      if(!Object.hasOwn(roster,slug) || !parts.length)throw Error('Unknown city');
      const name=parts.join('/')||'index.html';
      if(!['index.html','places.json','prompt.txt'].includes(name) &&
        !(parts[0]==='assets' && parts.length>1 && parts.every(p=>p && !p.startsWith('.') && !p.includes('\\'))))
        throw Error('Unknown file');
      const prompt=cityPrompt(slug);
      let body=name==='prompt.txt'?prompt:await readAsset(join(work,'submission',review?slug:'',name));
      if(name==='index.html')body=renderPreview(body.toString(),roster[slug],prompt);
      res.writeHead(200,{'Content-Type':types[extname(name).toLowerCase()]??'application/octet-stream'});
      res.end(body);
    } catch {
      res.writeHead(404,{'Content-Type':'text/plain'});
      res.end('Preview unavailable. Check the submission files and template slots.');
    }
  });
  function close() {
    server.close();
    server.closeAllConnections();
  }
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const host='127.0.0.1:'+server.address().port;
  async function attach(task,promptFor,refine) {
    ({work,roster}=task);
    cityPrompt=promptFor;
    review=refine;
    const links=Object.keys(roster).map(slug=>'http://'+host+prefix+slug+'/');
    await writeFile(join(work,'PREVIEW.txt'),links.join('\n')+'\n',{flag:'wx',mode:0o600});
  }
  return {attach,close};
}
