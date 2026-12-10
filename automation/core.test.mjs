import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {includeFile,validateResult,validateRegistry,appendMajorUpdates,addContents,sourceCommits,buildContext,git} from './core.mjs';
import {processRepository} from './generate.mjs';

const sha='a'.repeat(40);
const readme='# Example\n\n'+('Documented behavior from current source. '.repeat(12))+'\n[Updates](CHANGELOG.md)\n';
const learning='# Learning chapter\n\n## What changed\n\n'+('This example connects source changes with relevant concepts. '.repeat(5))+'\n\n## Concepts\n\nExplain the implementation.\n\n## Verification and limits\n\nNo source tests were run by this generator.\n';
const result=()=>({readmeMarkdown:readme,learningMarkdown:learning,majorUpdates:[],documentationUpdates:[]});
const context={repository:'xnellynguyen/example',commits:[{sha,date:'2026-12-10',title:'feat: add feature'}],allowedDocumentation:['docs/design.md'],reportDate:'2026-12-10',head:sha,codeVersion:'1.0.0'};

test('source evidence excludes secrets, account data, binaries, and generated output',()=>{
  for(const p of ['model/bond.py','notebooks/lesson.ipynb','docs/design.md','docs/interview-guide.md','src/app.ts','pyproject.toml'])assert.ok(includeFile(p),p);
  for(const p of ['.env','x/.env.production','credentials.json','a/client_secret_123.json','server.key','private.pem','data/patients.json','records/file.json','README.md','CHANGELOG.md','example_output/report.json','x/package-lock.json','.github/readme-state.json','lesson.pdf'])assert.ok(!includeFile(p),p);
});
test('registry cannot target other owners, itself, duplicate sources, or traversal documents',()=>{
  const good={owner:'xnellynguyen',sources:[{repository:'xnellynguyen/example',branch:'main',secret:'DOCS_EXAMPLE',documentation:['docs/design.md']}]};
  assert.equal(validateRegistry(good),good);
  for(const repository of ['other/example','xnellynguyen/docs-resources','xnellynguyen/dev-docs-pipeline'])assert.throws(()=>validateRegistry({...good,sources:[{...good.sources[0],repository}]}));
  assert.throws(()=>validateRegistry({...good,sources:[good.sources[0],good.sources[0]]}));
  for(const doc of ['../README.md','docs/../../foo.md','AGENTS.md'])assert.throws(()=>validateRegistry({...good,sources:[{...good.sources[0],documentation:[doc]}]}));
});
test('model cannot invent commits or write arbitrary source paths',()=>{
  assert.throws(()=>validateResult({...result(),majorUpdates:[{commit:'b'.repeat(40),summary:'invented'}]},context));
  assert.throws(()=>validateResult({...result(),documentationUpdates:[{path:'src/app.py',markdown:'# Bad'}]},context));
  assert.throws(()=>validateResult({...result(),documentationUpdates:[{path:'docs/design.md',markdown:'# Incomplete'}]},context));
  assert.throws(()=>validateResult({...result(),readmeMarkdown:'# Truncated'},context));
  assert.throws(()=>validateResult({...result(),learningMarkdown:'# No chapters'},context));
  assert.throws(()=>validateResult({...result(),learningMarkdown:learning+'\n<script>bad()</script>'},context));
  assert.equal(validateResult(result(),context).majorUpdates.length,0);
});
test('major log is append-only, SHA-deduplicated, and excludes routine fixes',()=>{
  const original='# Handwritten log\n\nPreserve this exactly.\n';
  const update=[{commit:sha,summary:'Added the feature.'}];
  const next=appendMajorUpdates(original,update,context.commits,context.repository);
  assert.ok(next.startsWith(original));
  assert.equal(appendMajorUpdates(next,update,context.commits,context.repository),next);
  assert.equal(appendMajorUpdates(original,update,[{...context.commits[0],title:'fix: correct typo'}],context.repository),original);
});
test('a README refresh cannot silently discard most of an established guide',()=>{
  assert.throws(()=>validateResult(result(),{...context,previousReadme:'# Full guide\n\n'+('Detailed usage and examples. '.repeat(200))}));
});
test('learning chapter gets its own contents and exact provenance',()=>{
  const note=addContents(learning,context);
  assert.match(note,/## Table of contents/);
  assert.match(note,/\[Concepts\]\(#concepts\)/);
  assert.ok(note.includes(sha));assert.match(note,/2026-12-10/);assert.match(note,/1.0.0/);
  assert.ok(!note.split('\n').some(l=>/ +$/.test(l)));
});

async function fixture() {
  const dir=await mkdtemp(path.join(tmpdir(),'docs-pipeline-'));
  const source=path.join(dir,'source'),resources=path.join(dir,'resources'),stateDirectory=path.join(dir,'pipeline','projects');
  await mkdir(path.join(source,'docs'),{recursive:true});await mkdir(resources);await mkdir(stateDirectory,{recursive:true});
  git(source,'init','--initial-branch=main','-q');
  git(source,'config','core.autocrlf','false');
  await writeFile(path.join(source,'README.md'),'# Original\n');
  await writeFile(path.join(source,'docs/design.md'),'# Existing design\n\n'+('Existing evidence. '.repeat(8)));
  await writeFile(path.join(source,'app.py'),'value = 1\n');
  await writeFile(path.join(source,'credentials.json'),'not-for-model');
  await writeFile(path.join(source,'pyproject.toml'),'[project]\nversion = "1.0.0"\n');
  git(source,'add','.');git(source,'-c','user.name=Test','-c','user.email=test@example.test','commit','-qm','feat: initial example');
  return {dir,source,resources,stateDirectory,config:{repository:'xnellynguyen/example',branch:'main',documentation:['docs/design.md']}};
}
test('checkpoint catches old-dated source commits and rejects rewritten history',async()=>{
  const f=await fixture();try{
    const first=git(f.source,'rev-parse','HEAD');
    await writeFile(path.join(f.source,'app.py'),'value = 2\n');git(f.source,'add','app.py');
    execFileSync('git',['-c','user.name=Test','-c','user.email=test@example.test','commit','-qm','feat: old-dated push'],{cwd:f.source,env:{...process.env,GIT_AUTHOR_DATE:'2020-01-01T12:00:00Z',GIT_COMMITTER_DATE:'2020-01-01T12:00:00Z'}});
    assert.equal(sourceCommits(f.source,first).length,1);
    assert.throws(()=>sourceCommits(f.source,'b'.repeat(40)));
  }finally{await rm(f.dir,{recursive:true,force:true});}
});
test('notebook evidence strips stored outputs',async()=>{
  const f=await fixture();try{
    await writeFile(path.join(f.source,'lesson.ipynb'),JSON.stringify({cells:[{cell_type:'code',source:['print(1)'],outputs:[{text:'private-output'}]}]}));
    git(f.source,'add','.');git(f.source,'-c','user.name=Test','-c','user.email=test@example.test','commit','-qm','feat: notebook');
    const c=await buildContext(f.source,f.config,null,'2026-12-10');
    assert.ok(JSON.stringify(c).includes('print(1)'));assert.ok(!JSON.stringify(c).includes('private-output'));assert.ok(!JSON.stringify(c).includes('not-for-model'));
  }finally{await rm(f.dir,{recursive:true,force:true});}
});
test('a notebook-only repository never falls back to an unrestricted git diff',async()=>{
  const f=await fixture();try{
    git(f.source,'rm','--','app.py','pyproject.toml','docs/design.md');
    await writeFile(path.join(f.source,'lesson.ipynb'),JSON.stringify({cells:[{cell_type:'code',source:['print(1)'],outputs:[{text:'private-notebook-output'}]}]}));
    git(f.source,'add','.');git(f.source,'-c','user.name=Test','-c','user.email=test@example.test','commit','-qm','feat: notebook-only');
    const c=await buildContext(f.source,{...f.config,documentation:[]},null,'2026-12-10');
    assert.ok(!JSON.stringify(c).includes('private-notebook-output'));
    assert.ok(!JSON.stringify(c).includes('not-for-model'));
    assert.ok(c.diffs.every(d=>d.diff===''));
  }finally{await rm(f.dir,{recursive:true,force:true});}
});
test('invalid output leaves source files and checkpoint untouched',async()=>{
  const f=await fixture();try{
    await assert.rejects(processRepository({...f,reportDate:'2026-12-10',publishSource:false,generateResult:async()=>({...result(),majorUpdates:[{commit:sha,summary:'Unknown'}]})}));
    assert.equal(await readFile(path.join(f.source,'README.md'),'utf8'),'# Original\n');
    await assert.rejects(readFile(path.join(f.stateDirectory,'example/.pipeline-state.json')));
  }finally{await rm(f.dir,{recursive:true,force:true});}
});
test('publishes a versioned note, preserves existing log, and skips bot-only follow-up without AI',async()=>{
  const f=await fixture();try{
    const original='# Manual changelog\n\nKeep history.\n';await writeFile(path.join(f.source,'CHANGELOG.md'),original);
    git(f.source,'add','.');git(f.source,'-c','user.name=Test','-c','user.email=test@example.test','commit','-qm','docs: handwritten log');
    const processed=git(f.source,'rev-parse','HEAD');
    const a=await processRepository({...f,reportDate:'2026-12-10',publishSource:false,python:process.env.JOURNAL_PYTHON||'python',generateResult:async()=>result()});
    assert.equal(a.changed,true);assert.equal(await readFile(path.join(f.source,'CHANGELOG.md'),'utf8'),original);
    const manifest=JSON.parse(await readFile(path.join(f.stateDirectory,'example/documents.json'),'utf8'));
    assert.equal(manifest.documents.length,1);assert.equal(manifest.documents[0].codeCommit,processed);
    const pdf=await readFile(path.join(f.resources,'example',manifest.documents[0].pdf));assert.ok(pdf.subarray(0,5).toString()==='%PDF-');
    const b=await processRepository({...f,reportDate:'2026-12-11',publishSource:false,generateResult:async()=>{throw Error('AI must not run');}});
    assert.equal(b.changed,false);
  }finally{await rm(f.dir,{recursive:true,force:true});}
});
test('manual documentation-only pushes advance state without AI, source rewrites, or new chapters',async()=>{
  const f=await fixture();try{
    const python=process.env.JOURNAL_PYTHON||'python';
    await processRepository({...f,reportDate:'2026-12-10',publishSource:false,python,generateResult:async()=>result()});
    const manual=readme+'\n## Handwritten detail\n\nKeep this app capability description exactly.\n';
    await writeFile(path.join(f.source,'README.md'),manual);
    git(f.source,'add','README.md');git(f.source,'-c','user.name=Test','-c','user.email=test@example.test','commit','-qm','docs: clarify capabilities');
    const response=await processRepository({...f,reportDate:'2026-12-11',publishSource:false,python,generateResult:async()=>{throw Error('Documentation-only changes must not call AI');}});
    assert.equal(response.resourcesChanged,false);
    assert.equal(await readFile(path.join(f.source,'README.md'),'utf8'),manual);
    const manifest=JSON.parse(await readFile(path.join(f.stateDirectory,'example/documents.json'),'utf8'));
    assert.equal(manifest.documents.length,1);
    const state=JSON.parse(await readFile(path.join(f.stateDirectory,'example/.pipeline-state.json'),'utf8'));
    assert.equal(state.lastSourceCommit,git(f.source,'rev-parse','HEAD'));
  }finally{await rm(f.dir,{recursive:true,force:true});}
});
test('pipeline metadata never appears in the learning library',async()=>{
  const f=await fixture();try{
    await processRepository({...f,reportDate:'2026-12-10',publishSource:false,python:process.env.JOURNAL_PYTHON||'python',generateResult:async()=>result()});
    await assert.rejects(readFile(path.join(f.resources,'example/documents.json')));
    await assert.rejects(readFile(path.join(f.resources,'example/.pipeline-state.json')));
    const index=await readFile(path.join(f.resources,'README.md'),'utf8');
    assert.match(index,/example\/README.md/);
    assert.ok(!index.includes('automation/README.md'));
  }finally{await rm(f.dir,{recursive:true,force:true});}
});
