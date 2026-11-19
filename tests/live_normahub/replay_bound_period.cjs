// No inference. Replays a saved q11 SELECT under the independently specified period.
// The normal fixture fixes &Дата to 2026-01-03 and never executes model BSL assignments.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {spawnSync}=require('node:child_process');
const {request:makeRequest}=require('../helpers/runnerData');
const {queryChoices}=require('../../out/features/create-validation-plan/model/queryChoices');
const [input,out,keys]=process.argv.slice(2);
assert.ok(input&&out&&keys&&!fs.existsSync(out));
const d=JSON.parse(fs.readFileSync(path.join(input,'results.json'))),tc=JSON.parse(fs.readFileSync(path.join(input,'corpus-before-run.json'))).cases.find(c=>c.id==='q11');
const saved=d.results.find(c=>c.id==='q11');assert.ok(saved?.generated);
const [choice,...extra]=queryChoices(saved.generated);assert.ok(choice&&!extra.length);
assert.match(choice.query,/&Дата(?![А-Яа-яЁёA-Za-z0-9_])/u);
// This period is fixed by the original independent task, never inferred from generated code.
const query=choice.query.replace(/&Дата(?![А-Яа-яЁёA-Za-z0-9_])/gu,'ДАТАВРЕМЯ(2025, 12, 31, 23, 59, 59)');
assert.notEqual(query,choice.query);
const profile=JSON.parse(fs.readFileSync(path.join(input,'operator-profile.json'))),request=makeRequest(profile,query,true);
request.schemaVersion=2;request.parameters=[];request.contract.intent=tc.intent;request.contract.assertion.expected=tc.expected;
request.contract.requirement={reference:'own-live-corpus/q11',sha256:crypto.createHash('sha256').update(tc.intent).digest('hex')};
fs.mkdirSync(out,{recursive:true,mode:0o700});const requestFile=path.join(out,'request.json');fs.writeFileSync(requestFile,JSON.stringify(request,null,2));
const cli=path.resolve(__dirname,'../../dist/runner-cli.js'),run=spawnSync(process.execPath,[cli,'run','--profile',path.join(input,'operator-profile.json'),'--request',requestFile,'--private-key',path.join(keys,'private.pem'),'--output',path.join(out,'engine')],{encoding:'utf8',timeout:150000});
fs.writeFileSync(path.join(out,'cli.json'),JSON.stringify({exitCode:run.status,stdout:run.stdout,stderr:run.stderr}));
const assessment=JSON.parse(fs.readFileSync(path.join(out,'engine/assessment.json')));
const result={modelCalled:false,originalStatus:saved.status,adaptation:'Only &Дата replaced by independently required literal period; candidate hash differs. No model BSL assignment executed.',originalQuery:choice.query,boundQuery:query,queryExecutionVerified:assessment.queryExecutionVerified,comparison:assessment.comparison?.status,fullBslExecution:'not_run'};
fs.writeFileSync(path.join(out,'summary.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));
assert.equal(run.status,0);assert.equal(result.comparison,'equal');
