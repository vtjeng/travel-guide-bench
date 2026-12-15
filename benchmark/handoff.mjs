// Run only once all workers have stopped. Keep raw attempts and logs local.
import {execFileSync} from 'node:child_process';
import {cpSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {applyPrompt} from './preview.mjs';
import {digest, fingerprint, check} from './validate.mjs';

function requireMatch(ok, reason) {
  if (!ok) throw new Error(reason);
}
requireMatch(process.argv.length === 3 && process.argv[2], 'Usage: node benchmark/handoff.mjs RUN_DIR');
const run = resolve(process.argv[2]);
const read = path => {
  const stat = lstatSync(path);
  requireMatch(stat.isFile() && stat.nlink === 1, 'Expected a regular file');
  return readFileSync(path);
};
const manifest = read(join(run, 'frozen.json'));
const frozen = JSON.parse(manifest);
const cities = JSON.parse(read(new URL('./cities.json', import.meta.url)));
const brief = read(new URL('../briefs/v5.md', import.meta.url)).toString();
const single = frozen.mode === 'single';
const slugs = frozen.cities;
requireMatch(frozen.brief === 'v5' && frozen.delivery === 2 && Array.isArray(slugs) &&
  (single ? slugs.length === 1 && Object.hasOwn(cities, slugs[0]) :
    frozen.mode === 'collection' && JSON.stringify(slugs) === JSON.stringify(Object.keys(cities))) &&
  JSON.stringify(Object.keys(frozen.results)) === JSON.stringify(slugs), 'Unexpected protocol or city list');
const city = slugs[0];
if (single) requireMatch(frozen.results[city].status === 'submitted', 'Single attempt failed. Preserve the private run.');
const phase = single ? city : 'refine';
const expected = single ? frozen.results[city].output : frozen.refined;
const source = join(run, phase, 'raw');
requireMatch(lstatSync(join(run, phase)).isDirectory() && lstatSync(source).isDirectory() &&
  fingerprint(source) === expected, 'Frozen output changed');
const out = mkdtempSync(join(tmpdir(), 'travel-guide-bench-'));
const stage = join(out, 'collection');
const archive = join(out, 'collection.tar.gz');
try {
  mkdirSync(stage);
  writeFileSync(join(stage, 'frozen.json'), manifest);
  for (const slug of slugs) {
    const prompt = brief.replaceAll('[CITY]', () => cities[slug]);
    requireMatch(frozen.results[slug]?.prompt === digest(prompt) &&
      lstatSync(join(run, slug)).isDirectory() &&
      read(join(run, slug, 'prompt.txt')).equals(Buffer.from(prompt)), 'Changed prompt for ' + slug);
    mkdirSync(join(stage, slug));
    writeFileSync(join(stage, slug, 'prompt.txt'), prompt);
  }
  const copy = join(stage, phase, 'raw');
  cpSync(source, copy, {recursive:true});
  requireMatch(fingerprint(copy) === expected, 'Collection changed during copy');
  execFileSync('tar', ['-czf', archive, '-C', out, 'collection'], {
    env: {...process.env, TAR_OPTIONS:'', COPYFILE_DISABLE:'1'}
  });
  if (single) {
    // Render a readable local copy separately from the immutable submission.
    const prompt = read(join(stage, city, 'prompt.txt')).toString();
    requireMatch(check(copy, prompt).length === 0, 'Invalid single-city site');
    const guide = join(out, 'guide');
    cpSync(copy, guide, {recursive:true});
    const title = '<div class="guide-identity"><strong>' + cities[city] + ' 100</strong></div>';
    const html = applyPrompt(read(join(copy, 'index.html')).toString(), prompt);
    writeFileSync(join(guide, 'index.html'), html.replace('<!-- guide-nav -->', () => title));
    writeFileSync(join(guide, 'prompt.txt'), prompt, {flag:'wx'});
    console.log('Local guide', guide);
  }
  console.log('Private archive', archive);
  console.log('frozen.json SHA-256', digest(manifest));
  console.log('Eligible for review', slugs.filter(s => frozen.results[s].status === 'submitted').length, 'of', slugs.length);
} finally {
  rmSync(stage, {recursive:true, force:true});
}
