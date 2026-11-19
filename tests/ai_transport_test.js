const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const Module=require('node:module'),https=require('node:https');
const load=Module._load;Module._load=function(name,...args){return name==='vscode'?{}:load.call(this,name,...args);};
const {NormaHubClient,CompletionTruncatedError,NormaHubHttpError}=require('../out/normahubClient');Module._load=load;
const {NormaHubTransportError,gatewayErrorMessage}=require('../out/shared/api/gatewayErrors');
async function run(){
 const original=https.request; let sent;
 const simulate=async(body,event,model='test-model',options)=>{
  https.request=(_url,_options,callback)=>{
   const request=new EventEmitter();request.write=payload=>{sent=JSON.parse(payload);};request.destroy=()=>{};
   request.end=()=>process.nextTick(()=>{
    const response=new EventEmitter();response.statusCode=200;callback(response);
    if(event==='error'){response.emit('error',new Error('stream'));return;}
    if(event==='split-utf8') for(const byte of Buffer.from(JSON.stringify(body),'utf8')) response.emit('data',Buffer.from([byte]));
    else response.emit('data',JSON.stringify(body));response.emit('end');
   });return request;
  };
  return NormaHubClient.complete('test-key',model,'system','user',0.1,1500,options);
 };
 try {
  await assert.rejects(simulate({choices:[{finish_reason:'length',message:{content:'Запрос ='}}]}),/обрезан/);
  let diagnostics;
  await assert.rejects(simulate({choices:[{finish_reason:'length',message:{content:''}}],usage:{prompt_tokens:123,completion_tokens:1450,
   completion_tokens_details:{reasoning_tokens:1400}}},undefined,'deepseek-v4.1-flash-1017',{onDiagnostics:value=>{diagnostics=value;}}),error=>{
   assert.ok(error instanceof CompletionTruncatedError);assert.match(error.message,/рассуждение/);
   assert.deepEqual(error.diagnostics,diagnostics);return true;
  });
  assert.deepEqual(diagnostics,{finishReason:'length',maxTokens:1500,promptTokens:123,completionTokens:1450,reasoningTokens:1400});
  const safe={choices:[{finish_reason:'stop',message:{content:'Готово'}}],usage:{prompt_tokens:-1,
   completion_tokens:'secret',completion_tokens_details:{reasoning_tokens:5}}};
  assert.equal(await simulate(safe,undefined,'test-model',{onDiagnostics:value=>{diagnostics=value;throw Error('diagnostic sink');}}),'Готово');
  assert.deepEqual(diagnostics,{finishReason:'stop',maxTokens:1500,reasoningTokens:5});
  await assert.rejects(simulate({choices:[{message:{content:{not:'text'}}}]}),/текстовый ответ/);
  await assert.rejects(simulate({},'error'),/прерван/);
  assert.equal(await simulate({choices:[{finish_reason:'stop',message:{content:'Запрос = Новый Запрос;'}}]}),'Запрос = Новый Запрос;');
  const unicode='Запрос.Выполнить(); // Вес, ё, 😀';
  assert.equal(await simulate({choices:[{finish_reason:'stop',message:{content:unicode}}]},'split-utf8'),unicode,'UTF-8 split inside a Cyrillic/non-BMP character must survive network chunk boundaries');
  const complete={choices:[{finish_reason:'stop',message:{content:'BSL draft'}}]};
  await simulate(complete,undefined,'deepseek-v4.1-flash-1017');assert.equal(sent.model,'deepseek-v4.1-flash-1017');assert.equal(sent.reasoning_effort,'low');assert.equal(sent.max_tokens,1500);assert.ok(!('thinking' in sent));
  for(const model of ['gpt-6.1-sol','gpt-6-sol','test-model']){await simulate(complete,undefined,model);assert.equal(sent.model,model);assert.ok(!('reasoning_effort' in sent));}

  // A task may spend once more only after an explicit transient HTTP response.
  const scripted=async(steps,options={retry:{operationTimeoutMs:2000}})=>{
   let calls=0;
   https.request=(_url,_options,callback)=>{
    const step=steps[calls++];assert.ok(step,'unexpected paid attempt');
    const request=new EventEmitter();request.write=()=>{};request.destroy=()=>{};
    request.end=()=>process.nextTick(()=>{
     if(step.disconnect){request.emit('error',Object.assign(new Error('connection failed'),{code:step.errorCode??'ECONNRESET'}));return;}
     if(step.timeout){request.emit('timeout');return;}
     const response=new EventEmitter();response.statusCode=step.status;response.headers=step.headers||{};callback(response);
     if(step.interrupted){response.emit('aborted');return;}
     response.emit('data',step.body??'');response.emit('end');
    });return request;
   };
   const outcome=NormaHubClient.complete('test-key','test-model','system','user',0.1,1500,options);
   return {outcome,calls:()=>calls};
  };
  const ok=JSON.stringify(complete),retryable=JSON.stringify({error:{code:'provider_unavailable'}});
  let run=await scripted([{status:503,body:retryable,headers:{'x-request-id':'req-1'}},{status:200,body:ok}]);
  assert.equal(await run.outcome,'BSL draft');assert.equal(run.calls(),2);
  run=await scripted([{status:429,body:JSON.stringify({error:{code:'rate_limit_exceeded'}}),headers:{'retry-after':'0'}},{status:200,body:ok}]);
  assert.equal(await run.outcome,'BSL draft');assert.equal(run.calls(),2);
  run=await scripted([{status:502,body:'<html>bad gateway</html>'},{status:200,body:ok}]);
  assert.equal(await run.outcome,'BSL draft');assert.equal(run.calls(),2);
  for(const step of [
   {status:429,body:JSON.stringify({error:{code:'budget_exceeded'}})},
   {status:401,body:JSON.stringify({error:{code:'invalid_api_key'}})},
   {status:503,body:JSON.stringify({error:{code:'streaming_not_enabled'}})},
   {status:501,body:''}, {status:505,body:''},
   {status:503,body:retryable,headers:{'retry-after':'20'}},
  ]){
   run=await scripted([step],{retry:{operationTimeoutMs:1000}});
   await assert.rejects(run.outcome,error=>error instanceof NormaHubHttpError&&error.status===step.status);
   assert.equal(run.calls(),1);
  }
  run=await scripted([{status:200,body:JSON.stringify({choices:[{finish_reason:'length',message:{content:'partial'}}]})}]);
  await assert.rejects(run.outcome,CompletionTruncatedError);assert.equal(run.calls(),1);
  for(const step of [{disconnect:true},{timeout:true}]){
   run=await scripted([step]);await assert.rejects(run.outcome);assert.equal(run.calls(),1);
  }
  for(const step of [{disconnect:true},{timeout:true},{status:200,interrupted:true},{status:408,body:''}]){
   let progress;
   run=await scripted([step,{status:200,body:ok}],{timeoutMs:400,retry:{operationTimeoutMs:2000,retryUncertain:true},onRetry:p=>{progress=p;}});
   assert.equal(await run.outcome,'BSL draft');assert.equal(run.calls(),2);assert.equal(progress.uncertain,true);
  }
  run=await scripted([{timeout:true},{timeout:true}],{timeoutMs:400,retry:{operationTimeoutMs:2000,retryUncertain:true}});
  await assert.rejects(run.outcome,error=>error instanceof NormaHubTransportError&&error.attempts===2);assert.equal(run.calls(),2);
  run=await scripted([{disconnect:true,errorCode:'CERT_HAS_EXPIRED'}],{retry:{operationTimeoutMs:2000,retryUncertain:true}});
  await assert.rejects(run.outcome,error=>error instanceof NormaHubTransportError&&!error.retryable);assert.equal(run.calls(),1);
  run=await scripted([{status:200,body:'{"private-model-content": "bad json'}],{retry:{operationTimeoutMs:2000,retryUncertain:true}});
  await assert.rejects(run.outcome,error=>!error.message.includes('private-model-content'));assert.equal(run.calls(),1);
  const diagnostic=gatewayErrorMessage(new NormaHubHttpError(429,'budget_exceeded','own-request-1'));
  assert.match(diagnostic,/лимит расходов/);assert.match(diagnostic,/Request ID: own-request-1/);
  assert.ok(!gatewayErrorMessage(new NormaHubHttpError(503,'unsafe\ncontent','nr_hub_not-a-real-key')).includes('nr_hub_'));
  assert.ok(!gatewayErrorMessage(new NormaHubHttpError(503,'nr_hub_synthetic','safe-id')).includes('nr_hub_'));
  run=await scripted([{status:503,body:retryable}],{retry:{operationTimeoutMs:2000,beforeRetry:()=>{throw Error('stale source');}}});
  await assert.rejects(run.outcome,/stale source/);assert.equal(run.calls(),1);
  let validations=0;
  run=await scripted([{timeout:true}],{timeoutMs:400,retry:{operationTimeoutMs:2000,retryUncertain:true,beforeRetry:()=>{if(++validations===2)throw Error('changed during backoff');}}});
  await assert.rejects(run.outcome,/changed during backoff/);assert.equal(run.calls(),1);assert.equal(validations,2);
  const aborted=new AbortController();
  run=await scripted([{status:503,body:retryable}],{signal:aborted.signal,retry:{operationTimeoutMs:2000}});
  setTimeout(()=>aborted.abort(),20);
  await assert.rejects(run.outcome,error=>NormaHubClient.isCancelledError(error));assert.equal(run.calls(),1);
 } finally {https.request=original;}
 const originalGet=https.get;
 const health=async(body,event)=>{
  https.get=(_url,_options,callback)=>{
   const request=new EventEmitter();request.destroy=()=>{};
   process.nextTick(()=>{const response=new EventEmitter();response.statusCode=200;callback(response);
    if(event==='split-utf8')for(const byte of Buffer.from(body,'utf8'))response.emit('data',Buffer.from([byte]));
    else if(event){response.emit(event,new Error('stream'));return;}
    else response.emit('data',body);response.emit('end');
   });return request;
  };
  return NormaHubClient.checkBalance('test-key');
 };
 try {
  for(const body of ['<html>upstream error</html>','{}','{"data":false}']) assert.notEqual((await health(body)).status,'active','HTTP 200 alone is not proof of a valid gateway response');
  assert.equal((await health('{"data":[]}')).status,'active');
  assert.equal((await health('{"data":[{"id":"Собственная-модель-ё-😀"}]}','split-utf8')).status,'active');
  assert.notEqual((await health('', 'error')).status,'active');
  assert.notEqual((await health('', 'aborted')).status,'active');
 } finally {https.get=originalGet;}
 console.log('AI transport: bounded task retry, permanent/budget/timeout/cancel guards, truncated and non-text responses passed.');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
