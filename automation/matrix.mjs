import {readFileSync} from 'node:fs';
import {validateRegistry} from './core.mjs';
const registry=validateRegistry(JSON.parse(readFileSync('registry.json','utf8')));
const requested=process.env.REQUESTED_REPOSITORY||'';
const selected=registry.sources.filter(s=>!requested||s.repository===requested);
if(requested&&!selected.length)throw Error('Requested repository is not registered');
console.log(JSON.stringify({include:selected.map(s=>({repository:s.repository,secret:s.secret}))}));
