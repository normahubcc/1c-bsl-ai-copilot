const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const Module=require('node:module'),http=require('node:http'),https=require('node:https');
let configuredBaseUrl='';
let configuredProxyUrl='';
const mockVscode={workspace:{getConfiguration:section=>section==='normahub1c'?{get:(k,d)=>k==='baseUrl'?configuredBaseUrl:(k==='proxyUrl'?configuredProxyUrl:d)}:{get:(_k,d)=>d}}};
const load=Module._load;Module._load=function(name,...args){return name==='vscode'?mockVscode:load.call(this,name,...args);};
const {NormaHubClient,CompletionTruncatedError,NormaHubHttpError,NormaHubTransportError}=require('../out/normahubClient');Module._load=load;
const {SUPPORTED_MODELS,validateModel}=require('../out/shared/config/models');
const {gatewayErrorMessage}=require('../out/shared/api/gatewayErrors');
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
  await simulate(complete,undefined,'deepseek-v4.1-flash-1017',{inlineMode:true});assert.equal(sent.reasoning_effort,'none');
  for(const model of ['gpt-6.2-sol','gpt-6.1-sol','gpt-6-sol','claude-sonnet-5-5','claude-fable-5-2','gemini-4-carbon','test-model']){await simulate(complete,undefined,model,{inlineMode:true});assert.equal(sent.model,model);assert.ok(!('reasoning_effort' in sent));}
  for(const m of SUPPORTED_MODELS){assert.equal(validateModel(m),m);}

  // `claude-opus-5-5` on api.normahub.cc must route via Anthropic `/v1/messages`
  {
   let opusUrl='', opusHeaders={}, opusPayload={};
   https.request=(url,opts,callback)=>{
    opusUrl=String(url); opusHeaders=opts.headers||{};
    const request=new EventEmitter();request.write=p=>{opusPayload=JSON.parse(p);};request.destroy=()=>{};
    request.end=()=>process.nextTick(()=>{
     const res=new EventEmitter();res.statusCode=200;callback(res);
     res.emit('data',JSON.stringify({id:'msg_1',type:'message',role:'assistant',stop_reason:'end_turn',content:[{type:'text',text:'Opus 5.5 OK'}],usage:{input_tokens:21,output_tokens:9}}));
     res.emit('end');
    });
    return request;
   };
   const opusOut=await NormaHubClient.complete('nr_hub_opus_test','claude-opus-5-5','sys-opus','usr-opus',0.2,1200);
   assert.equal(opusOut,'Opus 5.5 OK');
   assert.ok(opusUrl.endsWith('/v1/messages'),opusUrl);
   assert.equal(opusHeaders['anthropic-version'],'2023-06-01');
   assert.equal(opusHeaders['x-api-key'],'nr_hub_opus_test');
   assert.equal(opusPayload.system,'sys-opus');
   assert.deepEqual(opusPayload.messages,[{role:'user',content:'usr-opus'}]);
  }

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

  // SSE incremental stream response exercises feedSseChunk path
  https.request=(_url,_options,callback)=>{
   const request=new EventEmitter();request.write=()=>{};request.destroy=()=>{};
   request.end=()=>process.nextTick(()=>{
    const response=new EventEmitter();response.statusCode=200;response.headers={'content-type':'text/event-stream'};callback(response);
    response.emit('data','data: {"choices":[{"delta":{"content":"Прив"}}]}\n\n');
    response.emit('data','data: {"choices":[{"delta":{"content":"ет"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
    response.emit('end');
   });return request;
  };
  const sseDeltas=[];
  assert.equal(await NormaHubClient.complete('test-key','test-model','system','user',0.1,1500,{onToken:d=>sseDeltas.push(d)}),'Привет');
  assert.deepEqual(sseDeltas,['Прив','ет']);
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

 // BYOM baseUrl validation + local loopback HTTP without apiKey
 configuredBaseUrl='';
 assert.equal(NormaHubClient.getBaseUrl(),'https://api.normahub.cc/v1');
 assert.equal(NormaHubClient.isLoopbackBaseUrl(),false);

 configuredBaseUrl='https://custom-gateway.example/v1///';
 assert.equal(NormaHubClient.getBaseUrl(),'https://custom-gateway.example/v1');
 assert.equal(NormaHubClient.isLoopbackBaseUrl(),false);

 for(const bad of ['file:///etc/passwd','ftp://example.com/v1','http://remote-unencrypted.example/v1','http://169.254.169.254/latest/meta-data','https://169.254.169.254/v1','https://[::ffff:169.254.169.254]/v1','https://2852039166/v1']){
  configuredBaseUrl=bad;
  assert.throws(()=>NormaHubClient.getBaseUrl(),/loopback|схемы|metadata|HTTP/);
 }

 const originalHttpRequest=http.request,originalHttpGet=http.get;
 try{
  configuredBaseUrl='';
  assert.equal(NormaHubClient.allowsKeylessBaseUrl(),false);
  for(const loopUrl of ['http://127.0.0.1:11434/v1','http://localhost:1234/v1','http://[::1]:11434/v1']){
   configuredBaseUrl=loopUrl;
   assert.equal(NormaHubClient.getBaseUrl(),loopUrl);
   assert.equal(NormaHubClient.isLoopbackBaseUrl(),true);
   assert.equal(NormaHubClient.allowsKeylessBaseUrl(),true);
   let authHeaderPresent=false;
   http.request=(_url,opts,cb)=>{
    authHeaderPresent=Object.prototype.hasOwnProperty.call(opts.headers,'Authorization');
    const req=new EventEmitter();req.write=()=>{};req.destroy=()=>{};
    req.end=()=>process.nextTick(()=>{
     const res=new EventEmitter();res.statusCode=200;cb(res);
     res.emit('data',JSON.stringify({choices:[{finish_reason:'stop',message:{content:'Ollama OK'}}]}));
     res.emit('end');
    });
    return req;
   };
   const loopResult=await NormaHubClient.complete('','llama3.1','system','user');
   assert.equal(loopResult,'Ollama OK');
   assert.equal(authHeaderPresent,false,'Empty apiKey on loopback must omit Authorization header');
   http.get=(_url,opts,cb)=>{
    authHeaderPresent=Object.prototype.hasOwnProperty.call(opts.headers,'Authorization');
    const req=new EventEmitter();req.destroy=()=>{};
    process.nextTick(()=>{const res=new EventEmitter();res.statusCode=200;cb(res);res.emit('data','{"data":[]}');res.emit('end');});
    return req;
   };
   assert.equal((await NormaHubClient.checkBalance('')).status,'active');
   assert.equal(authHeaderPresent,false);
  }
  // Proxy CONNECT errors surface gracefully for both checkBalance and complete
  configuredBaseUrl='';
  configuredProxyUrl='http://127.0.0.1:8888';
  http.request=(_opts)=>{
   const req=new EventEmitter();req.destroy=()=>{};
   req.end=()=>process.nextTick(()=>req.emit('error',new Error('ECONNREFUSED')));
   return req;
  };
  assert.equal((await NormaHubClient.checkBalance('test-key')).status,'unavailable');
  await assert.rejects(NormaHubClient.complete('test-key','test-model','system','user'),error=>error instanceof NormaHubTransportError);
 } finally {
  configuredBaseUrl='';
  configuredProxyUrl='';
  http.request=originalHttpRequest;
  http.get=originalHttpGet;
 }

 console.log('AI transport: bounded task retry, permanent/budget/timeout/cancel guards, truncated and non-text responses, and BYOM/loopback URL security passed.');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
