// Explicit paid campaign: a hard aggregate cap counts every HTTP attempt, including retries.
// Credentials arrive on hidden stdin and go only to child stdin and a private memory broker.
const fs=require('node:fs'),path=require('node:path'),readline=require('node:readline');
const {spawn}=require('node:child_process');
const {cases}=require('./corpus.cjs');
process.umask(0o077);
function select(run){
 if(!['gpt-6.1-sol','gpt-6-sol','deepseek-v4.1-flash-1017'].includes(run.model))throw Error('Unsupported model');
 if(!['source','packaged-tasks','packaged-inline'].includes(run.mode))throw Error('Unsupported mode');
 if(!['code','cursor'].includes(run.ide??'code'))throw Error('Unsupported IDE');
 if(!/^[a-z][a-z0-9-]{0,50}$/.test(run.id))throw Error('Invalid run ID');
 const selected=run.cases??cases.map(c=>c.id);
 if(!Array.isArray(selected)||!selected.length||new Set(selected).size!==selected.length)throw Error('Invalid case set');
 const tc=selected.map(id=>{const c=cases.find(c=>c.id===id);if(!c)throw Error('Unknown case');return c;});
 if(run.mode==='packaged-tasks'&&tc.some(c=>c.kind==='inline'))throw Error('Task mode cannot select inline');
 if(run.mode==='packaged-inline'&&(tc.length!==1||tc[0].kind!=='inline'))throw Error('Packaged inline requires one case');
 return {selected,cap:tc.reduce((n,c)=>n+(c.kind==='inline'?1:2),0)};
}
function account(observed,cap){
 const instrumented=observed?.transportObserver?.version===2&&observed.transportObserver.installedBeforeProduct===true&&observed.transportObserver.requestGate===true;
 const count=Array.isArray(observed?.network)?observed.network.length:0;
 if(count>cap)throw Error('Child exceeded the reserved cap');
 const generatedWithoutRequest=observed?.results?.some(r=>(typeof r.generated==='string'||r.acceptance==='native_commit_applied')&&!(r.networkRequests>0));
 const trustworthy=observed?.completed===true&&instrumented&&!generatedWithoutRequest;
 return {countedAttempts:trustworthy?count:cap,observedAttempts:count,trustworthy};
}
module.exports={select,account};
async function main(){
 const out=path.resolve(process.argv[2]??''),plan=JSON.parse(fs.readFileSync(process.argv[3],'utf8'));
 if(!process.argv[2]||fs.existsSync(out)||!Array.isArray(plan)||!plan.length)throw Error('New output and nonempty plan required');
 plan.forEach(select);if(new Set(plan.map(p=>p.id)).size!==plan.length)throw Error('Duplicate run ID');
 fs.mkdirSync(out,{recursive:true,mode:0o700});
 const priorSpent=Number(process.argv[4]??0);if(!Number.isInteger(priorSpent)||priorSpent<0||priorSpent>200)throw Error('Invalid prior request count');
 let spent=priorSpent,key='',runs=[];
 const save=()=>{const target=path.join(out,'campaign.json');fs.writeFileSync(target+'.tmp',JSON.stringify({maxPaidHttpRequests:200,priorSpent,spent,runs},null,2));fs.renameSync(target+'.tmp',target);};
 save();console.log('Campaign prepared. Waiting for credential on hidden stdin.');
 key=await new Promise(resolve=>{const rl=readline.createInterface({input:process.stdin,terminal:false});rl.once('line',line=>{rl.close();process.stdin.pause();resolve(line.trim());});});
 if(!/^nr_hub_[A-Za-z0-9_-]+$/.test(key))throw Error('Invalid credential');
 try{
  for(const run of plan){
   const {selected,cap}=select(run);
   if(spent+cap>200){runs.push({id:run.id,status:'not_run_budget',maximumAttempts:cap});save();continue;}
   const directory=path.join(out,run.id),entry={id:run.id,model:run.model,mode:run.mode,ide:run.ide??'code',reservedMaximum:cap,status:'started'};
   runs.push(entry);save();
   const args=[path.join(__dirname,'run.cjs'),directory,'',selected.join(','),run.mode,'product',run.model,run.ide??'code'];
   const keep=['PATH','HOME','USER','LOGNAME','SHELL','LANG','LC_ALL','DISPLAY','XDG_RUNTIME_DIR','TMPDIR','XDG_SESSION_TYPE','ELECTRON_OZONE_PLATFORM_HINT'];
   const env=Object.fromEntries(keep.filter(k=>process.env[k]!==undefined).map(k=>[k,process.env[k]]));
   const child=spawn(process.execPath,args,{env,stdio:['pipe','pipe','pipe']});
   let buffer='',sent=false;
   const log=chunk=>{const safe=String(chunk).split(key).join('[REDACTED]').replace(/nr_hub_[A-Za-z0-9_-]+/g,'[REDACTED]');fs.appendFileSync(path.join(out,run.id+'.log'),safe);process.stdout.write(safe);};
   child.stdout.on('data',chunk=>{buffer+=String(chunk);log(chunk);if(!sent&&buffer.includes('Waiting for credential on stdin.')){sent=true;child.stdin.end(key+'\n');}buffer=buffer.slice(-2000);});
   child.stderr.on('data',log);
   const exit=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',resolve);});
   let observed;
   try{observed=JSON.parse(fs.readFileSync(path.join(directory,'results.json'),'utf8'));}catch{}
   // Missing final evidence conservatively consumes the entire allocation, never zero.
   const counted=account(observed,cap),used=counted.countedAttempts;
   spent+=used;Object.assign(entry,{exitCode:exit,status:counted.trustworthy?'completed':'incomplete_or_unobserved',...counted,completedCases:observed?.results.length??0});save();
   console.log(JSON.stringify({run:run.id,spent,remaining:200-spent,status:entry.status}));
   if(!counted.trustworthy)throw Error('Campaign stopped: incomplete or unobserved run; allocation conservatively counted');
  }
 }finally{key='';save();}
}
if(require.main===module)main().catch(()=>{console.error('Campaign stopped; inspect content-free budget ledger and isolated run logs.');process.exitCode=1;});
