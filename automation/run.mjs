import {readFile,writeFile,mkdir,chmod,rm} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {validateRegistry,git} from './core.mjs';
import {processRepository} from './generate.mjs';

const pipeline=process.cwd();
const registry=validateRegistry(JSON.parse(await readFile('registry.json','utf8')));
const config=registry.sources.find(s=>s.repository===process.env.SOURCE_REPOSITORY);
if(!config)throw Error('Requested repository is not registered');
if(registry.resourcesRepository!=='xnellynguyen/docs-resources')throw Error('Unexpected learning-library destination');
const temp=process.env.RUNNER_TEMP;
if(!temp)throw Error('RUNNER_TEMP is required');
const hosts=path.join(temp,'documentation-known-hosts');
const sourceKey=path.join(temp,'documentation-source-key'),resourcesKey=path.join(temp,'documentation-library-key');
const source=path.join(temp,'documentation-source'),resources=path.join(temp,'documentation-resources');
async function saveKey(file,value){
  const key=value?.replaceAll('\r','');
  if(!key?.includes('PRIVATE KEY'))throw Error('Repository-scoped SSH key is missing');
  await writeFile(file,key.endsWith('\n')?key:key+'\n',{mode:0o600});await chmod(file,0o600);
}
function clone(repository,branch,directory,key){
  const ssh=`ssh -i "${key}" -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile="${hosts}"`;
  execFileSync('git',['clone','--single-branch','--branch',branch,`git@github.com:${repository}.git`,directory],
    {encoding:'utf8',stdio:'pipe',env:{...process.env,GIT_SSH_COMMAND:ssh}});
  git(directory,'config','core.sshCommand',ssh);
}
function commitPush(directory,paths,message){
  git(directory,'add','--',...paths);git(directory,'diff','--cached','--check');
  if(!git(directory,'diff','--cached','--name-only'))return;
  git(directory,'-c','user.name=nellynguyen','-c','user.email=24865398+xnellynguyen@users.noreply.github.com','commit','-m',message);
  git(directory,'push','origin','HEAD:main');
}
try {
  await saveKey(sourceKey,process.env.SOURCE_SSH_KEY);await saveKey(resourcesKey,process.env.RESOURCES_SSH_KEY);
  // Fetch GitHub's host keys over authenticated HTTPS; don't blindly trust ssh-keyscan.
  const metaResponse=await fetch('https://api.github.com/meta',{headers:{Accept:'application/vnd.github+json'},signal:AbortSignal.timeout(30000)});
  if(!metaResponse.ok)throw Error('Cannot obtain GitHub SSH host keys');
  const keys=(await metaResponse.json()).ssh_keys;
  if(!Array.isArray(keys)||!keys.length||keys.some(k=>!/^(ssh-|ecdsa-)[A-Za-z0-9@._-]+ [A-Za-z0-9+/=]+$/.test(k)))throw Error('Invalid GitHub SSH host key metadata');
  await writeFile(hosts,keys.map(k=>`github.com ${k}`).join('\n')+'\n');
  clone(config.repository,config.branch,source,sourceKey);
  clone(registry.resourcesRepository,'main',resources,resourcesKey);
  const date=process.env.DOCUMENT_DATE;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date||''))throw Error('DOCUMENT_DATE is required');
  const result=await processRepository({source,resources,stateDirectory:path.join(pipeline,'projects'),config,reportDate:date,python:'python'});
  if(result.changed) {
    if(result.resourcesChanged)commitPush(resources,[result.folder,'README.md'],`docs: publish learning journal for ${config.repository} [skip ci]`);
    // Advance remote checkpoints only after the library's normal push succeeds.
    commitPush(pipeline,[`projects/${result.folder}`],`docs: record documentation checkpoint for ${config.repository} [skip ci]`);
  }
} finally {
  await rm(sourceKey,{force:true});await rm(resourcesKey,{force:true});await rm(hosts,{force:true});
}
