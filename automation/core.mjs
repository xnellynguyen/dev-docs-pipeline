// Shared documentation logic, adapted from NellyHub's evidence-based README pipeline.
import {execFileSync} from 'node:child_process';
import {readFile, readdir, writeFile, mkdir, lstat, realpath} from 'node:fs/promises';
import path from 'node:path';

export const BOT_PREFIX = 'docs: refresh documentation with AI';
export const git = (cwd, ...args) => execFileSync('git', args, {cwd, encoding:'utf8', stdio:['ignore','pipe','pipe'], maxBuffer:32*1024*1024}).trim();
export const cleanMarkdown = text => text.replaceAll('\r\n','\n').split('\n').map(line=>line.trimEnd()).join('\n').trim()+'\n';
export async function assertSourcePath(source,file) {
  const root=path.resolve(source),full=path.resolve(source,file);
  if(!full.startsWith(root+path.sep))throw Error('Source path escapes checkout');
  const parent=await realpath(path.dirname(full));
  if(parent!==root&&!parent.startsWith(root+path.sep))throw Error('Source parent escapes checkout');
  try {const info=await lstat(full);if(info.isSymbolicLink()||!info.isFile())throw Error('Source documentation must be a regular file');}
  catch(e){if(e.code!=='ENOENT')throw e;}
}
async function sourceRead(source,file,fallback='') {
  await assertSourcePath(source,file);
  return maybeRead(path.join(source,file),fallback);
}
export const maybeRead = async (file, fallback='') => {
  try { return await readFile(file, 'utf8'); } catch(e) { if(e.code==='ENOENT') return fallback; throw e; }
};
export function validRepo(repo) {
  if(!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) throw Error('Invalid owner/repository');
  return repo;
}
export function docPath(file) {
  if(typeof file!=='string' || !/^[A-Za-z0-9_.\/-]+\.md$/.test(file) || file.startsWith('/') ||
     file.split('/').some(p=>p==='..'||!p) || /(^|\/)AGENTS\.md$/i.test(file))
    throw Error('Invalid source documentation path');
  return file;
}
export function validateRegistry(registry) {
  if(registry.owner!=='xnellynguyen' || !Array.isArray(registry.sources)) throw Error('Invalid registry');
  const seen=new Set(), keys=new Set();
  for(const s of registry.sources) {
    validRepo(s.repository);
    if(s.repository.split('/')[0]!==registry.owner || seen.has(s.repository) || /\/(docs-resources|dev-docs-pipeline)$/.test(s.repository))
      throw Error('Registry requires unique owned development repositories');
    if(!/^[A-Z][A-Z0-9_]+$/.test(s.secret) || keys.has(s.secret)) throw Error('Invalid or duplicate secret name');
    if(!/^[\w.\/-]+$/.test(s.branch)||s.branch.includes('..')||s.branch.startsWith('/')) throw Error('Invalid source branch');
    if(!Array.isArray(s.documentation)||s.documentation.length>12) throw Error('Invalid documentation allowlist');
    s.documentation.forEach(docPath); seen.add(s.repository); keys.add(s.secret);
  }
  return registry;
}
export function isGeneratedCommit(title) {
  return [BOT_PREFIX,'docs: refresh README with AI','docs: refresh generated README'].some(p=>title.startsWith(p));
}
export const majorEligible = c => !/^(fix|docs|chore|style|test|refactor)(\([^)]*\))?:/i.test(c.title);
export function includeFile(file) {
  return !['README.md','CHANGELOG.md'].includes(file) &&
    !/(^|\/)(node_modules|dist|vendor|\.git|\.venv|data|records|exports|backups|example_output)(\/|$)/i.test(file) &&
    !/(^|\/)(\.env[^/]*|credentials[^/]*|client_secret[^/]*|[^/]*\.(pem|key|p12|pfx)|[^/]*lock[^/]*|worker-runtime\.mjs|index\.js)$/i.test(file) &&
    !/readme-state|documentation-state|pipeline-state/i.test(file) &&
    /\.(md|mjs|js|ts|tsx|jsx|json|ya?ml|html|css|swift|sh|toml|py|ipynb|sql|rs|go)$/.test(file);
}
export async function versionAt(source) {
  try {const v=JSON.parse(await sourceRead(source,'package.json')).version;if(typeof v==='string') return v; } catch {}
  const toml=await sourceRead(source,'pyproject.toml');
  return toml.match(/^version\s*=\s*["']([^"']+)["']/m)?.[1] || 'unversioned';
}
export function sourceCommits(source, base) {
  if(base) {
    if(!/^[a-f0-9]{40}$/.test(base)) throw Error('Invalid documentation checkpoint');
    try {git(source,'merge-base','--is-ancestor',base,'HEAD');}
    catch {throw Error('History was rewritten: checkpoint is not an ancestor. Inspect and explicitly reset it before retrying.');}
  }
  const args=['log','--format=%H%x09%cs%x09%s'];
  if(base) args.push(`${base}..HEAD`); else args.push('-60');
  const commits=git(source,...args).split('\n').filter(Boolean).map(row=>{
    const [sha,date,...title]=row.split('\t'); return {sha,date,title:title.join('\t')};
  }).filter(c=>!isGeneratedCommit(c.title));
  if(commits.length>500) throw Error('More than 500 unprocessed commits: split the catch-up instead of silently skipping history');
  return commits;
}
export async function buildContext(source, config, state, reportDate) {
  const head=git(source,'rev-parse','HEAD');
  const commits=sourceCommits(source,state?.lastSourceCommit);
  if(!commits.length) return null;
  const all=git(source,'ls-files','-z').split('\0').filter(Boolean);
  const changed=new Set(commits.flatMap(c=>git(source,'diff-tree','--root','--no-commit-id','--name-only','-r',c.sha).split('\n')));
  const overview=f=>/(^|\/)(README|ARCHITECTURE|DEVNOTES)\.md$|(^|\/)(package\.json|pyproject\.toml)$/.test(f);
  const files=all.filter(includeFile).sort((a,b)=>Number(changed.has(b))-Number(changed.has(a))||Number(overview(b))-Number(overview(a))||a.localeCompare(b));
  const sources=[];let remaining=200000,truncated=false;
  for(const file of files) {
    if(remaining<500){truncated=true;break;}
    const stat=await lstat(path.join(source,file));if(!stat.isFile()||stat.isSymbolicLink())continue;
    const real=await realpath(path.join(source,file));if(!real.startsWith(path.resolve(source)+path.sep))continue;
    const raw=await readFile(real);
    if(raw.includes(0)||raw.length>1000000)continue;
    let text=raw.toString('utf8');
    if(file.endsWith('.ipynb')) {
      try {text=JSON.parse(text).cells.map(c=>({type:c.cell_type,source:c.source})).map(c=>JSON.stringify(c)).join('\n');}
      catch {continue;}
    }
    const content=text.slice(0,Math.min(16000,remaining)); remaining-=content.length;
    sources.push({file,content,truncated:content.length<text.length}); truncated ||= content.length<text.length;
  }
  const previousDocuments={};
  for(const file of config.documentation) previousDocuments[file]=(await sourceRead(source,file)).slice(0,25000);
  const diffFiles=all.filter(f=>includeFile(f)&&!f.endsWith('.ipynb'));
  const documentationOnly=[...changed].every(f=>/\.(md|rst|txt|pdf|png|jpe?g|svg)$/i.test(f));
  return {repository:config.repository,branch:config.branch,head,reportDate,codeVersion:await versionAt(source),documentationOnly,
    firstRun:!state?.lastSourceCommit,coverage:state?.lastSourceCommit?'all unprocessed commit metadata':'latest 60 commits at most',
    evidenceTruncated:truncated,commits,trackedPaths:all.filter(includeFile),sources,previousDocuments,
    previousReadme:(await sourceRead(source,'README.md')).slice(0,50000),
    existingChangelog:(await sourceRead(source,'CHANGELOG.md')).slice(-35000),
    allowedDocumentation:config.documentation,
    diffs:commits.slice(0,60).map(c=>({sha:c.sha,diff:diffFiles.length?git(source,'show','--format=','--no-ext-diff','--unified=2',c.sha,'--',...diffFiles).slice(0,6000):''}))};
}
function validMarkdown(text, min=100) {
  return typeof text==='string' && text.length>=min && text.length<=60000 && /^# /m.test(text) &&
    !/<(?:script|iframe)\b|javascript:|data:text\/html/i.test(text);
}
export function validateResult(value, context) {
  if(!value || !validMarkdown(value.readmeMarkdown,300) || !value.readmeMarkdown.includes('CHANGELOG.md')) throw Error('Invalid README output; existing documents kept');
  if((context.previousReadme?.length||0)>2000 && value.readmeMarkdown.length<context.previousReadme.length*.6)
    throw Error('README update would discard most of an established guide; preserve it or review the reduction explicitly');
  if(!validMarkdown(value.learningMarkdown,300) || (value.learningMarkdown.match(/^## /gm)||[]).length<3) throw Error('Learning note requires a title and at least three sections');
  if(!Array.isArray(value.majorUpdates)||value.majorUpdates.length>60 || !Array.isArray(value.documentationUpdates)||value.documentationUpdates.length>12) throw Error('Invalid update arrays');
  const allowed=new Set(context.commits.map(c=>c.sha)),seen=new Set();
  for(const e of value.majorUpdates) {
    if(!allowed.has(e.commit)||seen.has(e.commit)||typeof e.summary!=='string'||!e.summary.trim()||e.summary.length>1200||/[\r\n]/.test(e.summary)) throw Error('Invalid or invented changelog commit');
    seen.add(e.commit);
  }
  const paths=new Set();
  for(const e of value.documentationUpdates) {
    docPath(e.path);
    if(!context.allowedDocumentation.includes(e.path)||paths.has(e.path)||!validMarkdown(e.markdown,100)) throw Error('Source documentation edit outside the registered allowlist');
    paths.add(e.path);
  }
  return value;
}
export function appendMajorUpdates(previous,updates,commits,repository) {
  let text=previous || '# Major updates\n\nSignificant changes, linked to source commits.\n';
  const bySha=new Map(commits.map(c=>[c.sha,c]));
  for(const e of [...updates].reverse()) {
    const c=bySha.get(e.commit);if(!c)throw Error('Unknown source commit');
    if(!majorEligible(c)||text.includes(`<!-- commit:${e.commit} -->`))continue;
    text+=`\n## ${c.date} - ${c.sha.slice(0,7)}\n\n${e.summary.trim()}\n\n[Source commit](https://github.com/${repository}/commit/${c.sha})\n<!-- commit:${c.sha} -->\n`;
  }
  return text;
}
export function addContents(markdown, context) {
  const headings=[...markdown.matchAll(/^## (.+)$/gm)].map(m=>m[1].trim()).filter(x=>x.toLowerCase()!=='table of contents');
  const anchor=s=>s.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu,'').replace(/\s/g,'-');
  const toc=headings.map((h,i)=>`${i+1}. [${h}](#${anchor(h)})`).join('\n');
  const nl=markdown.indexOf('\n');
  return cleanMarkdown(`${markdown.slice(0,nl)}\n\nDocument date: ${context.reportDate} (America/New_York)\n\nCode version: ${context.codeVersion}\n\nSource: [${context.repository}@${context.head.slice(0,7)}](https://github.com/${context.repository}/tree/${context.head})\n\nAutomated code-based learning notes. Review against source; this does not certify personal mastery.\n\n## Table of contents\n\n${toc}\n\n${markdown.slice(nl).trim()}\n`);
}
export async function updateIndexes(resources,stateDirectory) {
  if(!stateDirectory)throw Error('Separate pipeline metadata directory is required');
  const projects=[];
  for(const entry of await readdir(stateDirectory,{withFileTypes:true})) {
    if(!entry.isDirectory()||entry.name.startsWith('.'))continue;
    const dir=path.join(resources,entry.name),raw=await maybeRead(path.join(stateDirectory,entry.name,'documents.json'));
    if(!raw)continue;
    const manifest=JSON.parse(raw);validRepo(manifest.repository);
    const journals=manifest.documents.filter(d=>d.kind==='learning-journal').slice().reverse();
    const rows=journals.length?['| Date | Topic | Code version | Source | Documents |','|---|---|---|---|---|',
      ...journals.map(d=>`| ${d.date} | ${d.title.replaceAll('|','/')} | ${d.codeVersion} | [${d.codeCommit.slice(0,7)}](https://github.com/${manifest.repository}/tree/${d.codeCommit}) | [Notes](${d.file}) / [PDF](${d.pdf}) |`)].join('\n'):'No automated entries have been published yet.';
    await mkdir(dir,{recursive:true});
    let readme=await maybeRead(path.join(dir,'README.md'));
    if(!readme)readme=`# ${entry.name}: learning journal\n\n[Source repository](https://github.com/${manifest.repository}) | [All projects](../README.md)\n\n## Table of contents\n\n1. [Learning documents](#learning-documents)\n2. [Update log](CHANGELOG.md)\n\n## Learning documents\n\n<!-- daily-journal:start -->\n<!-- daily-journal:end -->\n`;
    if(!readme.includes('<!-- daily-journal:start -->'))readme+='\n## Daily learning journal\n\n<!-- daily-journal:start -->\n<!-- daily-journal:end -->\n';
    readme=readme.replace(/<!-- daily-journal:start -->[\s\S]*?<!-- daily-journal:end -->/,`<!-- daily-journal:start -->\n${rows}\n<!-- daily-journal:end -->`);
    await writeFile(path.join(dir,'README.md'),readme);
    const latest=manifest.documents.at(-1);
    projects.push(`| [${entry.name}](${entry.name}/README.md) | [Code](https://github.com/${manifest.repository}) | ${manifest.documents.length} | ${latest?.date||'-'} |`);
  }
  let root=await maybeRead(path.join(resources,'README.md'));
  if(!root)root='# Learning journal\n\nPrivate project-based learning documents, dated and tied to exact code revisions.\n\n## Table of contents\n\n1. [Projects](#projects)\n\n## Projects\n\n<!-- projects:start -->\n<!-- projects:end -->\n\nEach project has its own contents page and update log. PDFs include their own contents pages. The separate [documentation engine](https://github.com/xnellynguyen/dev-docs-pipeline) maintains this library.\n';
  root=root.replace(/<!-- projects:start -->[\s\S]*?<!-- projects:end -->/,`<!-- projects:start -->\n| Project | Source | Documents | Latest edition |\n|---|---|---:|---|\n${projects.sort().join('\n')}\n<!-- projects:end -->`);
  await writeFile(path.join(resources,'README.md'),root);
}
