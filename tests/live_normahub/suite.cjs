const {StringDecoder}=require('node:string_decoder');
const vscode=require('vscode'),fs=require('node:fs'),path=require('node:path'),net=require('node:net'),https=require('node:https');
const {execFile}=require('node:child_process'),{promisify}=require('node:util');
exports.run=async function(){
 const root=process.env.LIVE_REPOSITORY,out=process.env.LIVE_EVIDENCE;
 const {cases:allCases}=JSON.parse(fs.readFileSync(path.join(out,'corpus-before-run.json'),'utf8'));
 const selectedFamilies=(process.env.LIVE_FAMILIES??'').split(',').filter(Boolean),selectedCaseIds=(process.env.LIVE_CASE_IDS??'').split(',').filter(Boolean);
 const cases=allCases.filter(c=>(!selectedFamilies.length||selectedFamilies.includes(c.kind))&&(!selectedCaseIds.length||selectedCaseIds.includes(c.id)));
 const maxHttpRequests=Number(process.env.LIVE_MAX_HTTP_REQUESTS??cases.length);
 if(!Number.isInteger(maxHttpRequests)||maxHttpRequests<1||maxHttpRequests>cases.reduce((n,c)=>n+(c.kind==='inline'?1:2),0))throw Error('Invalid live HTTP request cap');
 const requestedModel=process.env.LIVE_REQUESTED_MODEL??'gpt-6.1-sol';
 const packagedTasks=process.env.LIVE_EXECUTION_MODE==='packaged-tasks';
 const packagedInline=process.env.LIVE_EXECUTION_MODE==='packaged-inline';
 if(packagedInline&&(cases.length!==1||cases[0].kind!=='inline'))throw Error('Packaged live canary requires one inline case');
 let key=await new Promise((resolve,reject)=>{let data='';const c=net.connect(process.env.LIVE_CREDENTIAL_SOCKET);c.on('data',b=>data+=b);c.on('end',()=>{try{resolve(JSON.parse(data).key)}catch(e){reject(e)}});c.on('error',reject);});
 const safe=s=>(key?String(s).split(key).join('[REDACTED]'):String(s)).replace(/nr_hub_[A-Za-z0-9_-]+/g,'[REDACTED]');
 const save=(name,value)=>{const target=path.join(out,name),temporary=target+'.tmp';fs.writeFileSync(temporary,safe(JSON.stringify(value,null,2)),{mode:0o600});fs.renameSync(temporary,target);};
 const transportCapture=require('./captureTransport.cjs');
 const results=[],network=[];let activeCase='setup';
 const write=completed=>save('results.json',{completed,app:vscode.env.appName,version:vscode.version,source:root,packagedVsix:packagedInline||packagedTasks,requestedModel,taskControls:process.env.LIVE_TASK_CONTROLS??'product',plannedCases:cases.length,maxHttpRequests,entireCorpusCases:allCases.length,selectedFamilies,selectedCaseIds:cases.map(c=>c.id),unrunCaseIds:cases.filter(c=>!results.some(r=>r.id===c.id)).map(c=>c.id),transport:process.env.LIVE_CONTROLLED_PREFLIGHT==='1'?'controlled preflight; no real HTTPS':'real NormaHub HTTPS; selected model; no response replacement',credential:'in-memory secret port via single-use private Unix socket; packaged canary temporarily exposes it to the installed provider in the same isolated extension host',primaryModelAttestation:'gateway reports base model ID; provider version not independently attested',results,network,transportObserver:transportCapture.identity()});
 const stopObserving=transportCapture.observe((nativeRequest,receiver,[url,options,callback])=>{
  const originalRequest=process.env.LIVE_CONTROLLED_PREFLIGHT==='1'?require('./controlledPreflight.cjs').request:nativeRequest;
  let host;try{host=new URL(url).hostname;}catch{return originalRequest.call(receiver,url,options,callback);}
  if(host!=='api.normahub.cc')return originalRequest.call(receiver,url,options,callback);
  if(network.length>=maxHttpRequests)throw Error('Live HTTPS request cap reached');
  const record={caseId:activeCase,startedAt:new Date().toISOString(),startedMs:Date.now()};network.push(record);write(false);
  const req=originalRequest.call(receiver,url,options,res=>{
   record.httpStatus=res.statusCode;record.requestId=res.headers['x-request-id']??null;let data='';const decoder=new StringDecoder('utf8');res.on('data',b=>{if(data.length<2*1024*1024)data+=typeof b==='string'?b:decoder.write(b)});res.on('end',()=>{data+=decoder.end();
    record.elapsedMs=Date.now()-record.startedMs;
    const isSse=String(res.headers['content-type']||'').includes('text/event-stream')||/^data:\s*/m.test(data);
    if(isSse){
     let content='';let sseEvents=0;
     for(const line of data.split(/\r?\n/)){
      if(!line.startsWith('data:'))continue;
      const payload=line.slice(5).trim();if(!payload||payload==='[DONE]')continue;
      try{
       const evt=JSON.parse(payload);sseEvents++;
       if(evt.model)record.responseModel=evt.model;
       if(evt.usage)record.usage=evt.usage;
       if(evt.type==='message_start'){
        if(evt.message?.model)record.responseModel=evt.message.model;
        if(evt.message?.usage)record.usage=evt.message.usage;
       }
       if(evt.type==='content_block_delta'&&typeof evt.delta?.text==='string')content+=evt.delta.text;
       if(evt.type==='message_delta'){
        if(evt.delta?.stop_reason)record.finishReason=evt.delta.stop_reason;
        if(evt.usage)record.usage=evt.usage;
       }
       const choice=evt.choices?.[0];
       if(choice?.finish_reason)record.finishReason=choice.finish_reason;
       if(typeof choice?.delta?.content==='string')content+=choice.delta.content;
       else if(typeof choice?.message?.content==='string')content+=choice.message.content;
       if(evt.error)record.gatewayError=safe(JSON.stringify(evt.error)).slice(0,1000);
      }catch{}
     }
     record.rawContent=content||null;
     if(!sseEvents)record.invalidJson=true;
    }else{
     try{
      const p=JSON.parse(data);record.responseModel=p.model??null;record.usage=p.usage??null;
      if(Array.isArray(p.content)){
       record.finishReason=p.stop_reason??null;
       record.rawContent=p.content.filter(b=>b?.type==='text'&&typeof b.text==='string').map(b=>b.text).join('')||null;
      }else{
       record.finishReason=p.choices?.[0]?.finish_reason??null;
       record.rawContent=p.choices?.[0]?.message?.content??null;
      }
      if(p.error)record.gatewayError=safe(JSON.stringify(p.error)).slice(0,1000);
     }catch{record.invalidJson=true;}
    }
   });callback(res);
  });
  const reqWrite=req.write.bind(req);req.write=function(body,...args){const p=JSON.parse(String(body));if(p.model!==requestedModel){req.destroy();throw Error('Wrong requested model');}record.request={model:p.model,messages:p.messages,maxTokens:p.max_tokens,temperature:p.temperature,reasoningEffort:p.reasoning_effort??null};return reqWrite(body,...args);};
  req.on('socket',socket=>{record.socketAssigned=true;socket.once('lookup',()=>{record.dnsMs=Date.now()-record.startedMs;});socket.once('connect',()=>{record.tcpMs=Date.now()-record.startedMs;});socket.once('secureConnect',()=>{record.tlsMs=Date.now()-record.startedMs;});});
  req.on('finish',()=>{record.requestFlushedMs=Date.now()-record.startedMs;});
  req.on('error',e=>{record.error=safe(e.message);record.elapsedMs=Date.now()-record.startedMs;});return req;
 });
 const {captureTaskContext,runAiTask}=require(path.join(root,'out/features/ai-task/api/runTask'));
 const {PreviewStore,captureEditorTarget}=require(path.join(root,'out/features/apply-code/model/previewStore'));
 const {queryChoices}=require(path.join(root,'out/features/create-validation-plan/model/queryChoices'));
 const {createUserPlan}=require(path.join(root,'out/features/create-validation-plan/model/createPlan'));
 const {requestFromHostPlan,runnerRequestInput}=require(path.join(root,'out/entities/runner/model/preparedJob'));
 const {additionalParameterNames}=require(path.join(root,'out/entities/runner/model/parameters'));
 const {NormaHubClient}=require(path.join(root,'out/normahubClient'));
 const {BSLInlineCompletionProvider}=require(path.join(root,'out/inlineCompletionProvider'));
 const {localScopeHash}=require(path.join(root,'out/entities/editor-snapshot/model/snapshot'));
 const context={subscriptions:[],secrets:{get:async()=>key}};
 const folder=vscode.workspace.workspaceFolders[0],uri=vscode.Uri.joinPath(folder.uri,'Module.bsl');
 const operatorBase=path.join(require('node:os').homedir(),'.local/share/normahub-copilot-lab/signed-import-20261030');
 const profile={...JSON.parse(fs.readFileSync(path.join(require('node:os').homedir(),'.local/share/normahub-copilot-lab/parameters-20261102-fixture-v2b/profile.json'),'utf8')),projectId:localScopeHash(folder.uri.toString(),uri.toString())};
 if(profile.schemaVersion!==2||profile.kind!=='query_text_fixture_v2')throw Error('Own parameter runner profile v2 is required');
 // Values below are declared from the frozen own-fixture task, never inferred from a model answer.
 const parameterPlan={
  q04:{склад:{type:'string',value:'W1'}},
  q07:{склад:{type:'string',value:'W1'},товар:{type:'string',value:'B'},номенклатура:{type:'string',value:'B'}},
  q08:{склад:{type:'string',value:'W2'},складw2:{type:'string',value:'W2'}},
  q09:{число:{type:'number',value:'2'}},
  q10:{точноечисло:{type:'number',value:'9007199254740993.125'}},
  q11:{датаостатков:{type:'date',value:'2025-12-31T23:59:59'}},
  q18:{текст:{type:'string',value:'A;"B"'},значение:{type:'string',value:'A;"B"'}},
  q19:{порог:{type:'number',value:'10'},минимальныйвес:{type:'number',value:'10'},порогвеса:{type:'number',value:'10'}}
 };
 const profileFile=path.join(out,'operator-profile.json');save('operator-profile.json',profile);
 const originalComplete=NormaHubClient.complete,experimentalTaskControls=['task-60s-6000','task-60s'].includes(process.env.LIVE_TASK_CONTROLS);
 if(experimentalTaskControls)NormaHubClient.complete=function(apiKey,model,systemPrompt,userPrompt,temperature,maxTokens,options){
  return originalComplete.call(this,apiKey,model,systemPrompt,userPrompt,temperature,process.env.LIVE_TASK_CONTROLS==='task-60s-6000'?6000:maxTokens,{...options,timeoutMs:60000,retry:options?.retry?{...options.retry,operationTimeoutMs:125000}:undefined});
 };
 // Capture the installed adapter before activation. Only the Webview port and credential
 // storage are controlled; inference and VS Code document APIs remain real.
 let packagedSidebar,receivePackaged;const packagedMessages=[];
 if(packagedTasks){
  const capture=require('./captureAdapter.cjs'),restoreCapture=capture.install();
  try{
   const extension=vscode.extensions.getExtension('normahub.1c-copilot');
   if(!extension||extension.packageJSON.version!==process.env.LIVE_PACKAGE_VERSION)throw Error('Exact installed extension unavailable');
   await extension.activate();packagedSidebar=capture.get();
   if(!packagedSidebar)throw Error('Installed adapter was already loaded; no paid calls made');
   const previous=packagedSidebar._context;
   packagedSidebar._context=new Proxy({},{get(_target,prop){return prop==='secrets'?{get:async()=>key}:Reflect.get(previous,prop);}});
   await packagedSidebar.resolveWebviewView({webview:{html:'',postMessage:m=>{packagedMessages.push(m);return Promise.resolve(true);},onDidReceiveMessage:fn=>{receivePackaged=fn;return {dispose(){}};}}},{},{});
  }finally{restoreCapture();}
 }
 const store=new PreviewStore();let consecutiveFailures=0,lastKind=null;const stoppedFamilies=new Set(),stopReasons=[];
 const setBuffer=async text=>{const doc=await vscode.workspace.openTextDocument(uri);const editor=await vscode.window.showTextDocument(doc,{preview:false});await editor.edit(e=>e.replace(new vscode.Range(doc.positionAt(0),doc.positionAt(doc.getText().length)),text));return editor;};
 try{
  for(const tc of cases){if(stoppedFamilies.has(tc.kind))continue;if(lastKind!==tc.kind){consecutiveFailures=0;lastKind=tc.kind;}activeCase=tc.id;const started=Date.now(),n=network.length;let record={id:tc.id,kind:tc.kind,status:'started',engine:'not_run',approvalVerified:false,fullBslExecution:'not_run'};write(false);
   try{
    if(tc.kind==='inline'&&packagedInline){
     const extension=vscode.extensions.getExtension('normahub.1c-copilot');
     if(!extension||extension.packageJSON.version!==process.env.LIVE_PACKAGE_VERSION||path.resolve(extension.extensionPath)===path.resolve(root))throw Error('Exact installed VSIX is unavailable');
     await extension.activate();
     const capture=require('./captureAdapter.cjs'),installedProvider=capture.getInline();
     if(!installedProvider?.context)throw Error('Installed inline credential port was not captured; no paid calls made');
     const previousContext=installedProvider.context;
     installedProvider.context=new Proxy({},{get(_target,prop){return prop==='secrets'?{get:async()=>key}:Reflect.get(previousContext,prop);}});
     const config=vscode.workspace.getConfiguration('normahub1c');await config.update('enableInlineCompletion',true,vscode.ConfigurationTarget.Workspace);
     try{
      const editor=await setBuffer(tc.prefix+tc.suffix),doc=editor.document,pos=doc.positionAt(tc.prefix.length);
      editor.selection=new vscode.Selection(pos,pos);
      await vscode.commands.executeCommand('workbench.action.focusActiveEditorGroup');await new Promise(r=>setTimeout(r,600));
      const original=doc.getText();record.before=original;record.installedExtensionPath=extension.extensionPath;
      await vscode.commands.executeCommand('editor.action.inlineSuggest.trigger');
      const deadline=Date.now()+35000;
      while((network.length===n||network[n].elapsedMs===undefined)&&Date.now()<deadline)await new Promise(r=>setTimeout(r,100));
      if(network.length===n){record.status='packaged_provider_no_request';record.acceptance='not_run';}
      else if(network[n].elapsedMs===undefined){record.status='packaged_provider_request_unfinished';record.acceptance='not_run';}
      else{
       await new Promise(r=>setTimeout(r,700));
       await vscode.commands.executeCommand('editor.action.inlineSuggest.commit');
       await new Promise(r=>setTimeout(r,150));
       record.after=doc.getText();record.acceptance=record.after===original?'native_commit_no_change':'native_commit_applied';
       record.status=record.acceptance==='native_commit_applied'?'packaged_live_accepted_needs_semantic_review':'packaged_live_no_change';
      }
      record.physicalTab='not_run';record.presentation='installed VSIX provider; real HTTPS; native commit command';
     }finally{installedProvider.context=previousContext;await config.update('enableInlineCompletion',false,vscode.ConfigurationTarget.Workspace);capture.install()();}
    }else if(tc.kind==='inline'){
     const config=vscode.workspace.getConfiguration('normahub1c');await config.update('enableInlineCompletion',true,vscode.ConfigurationTarget.Workspace);
     const editor=await setBuffer(tc.prefix+tc.suffix),doc=editor.document,pos=doc.positionAt(tc.prefix.length);editor.selection=new vscode.Selection(pos,pos);
     const provider=new BSLInlineCompletionProvider(context),cancel=new vscode.CancellationTokenSource();
     let display;try{
      const items=await provider.provideInlineCompletionItems(doc,pos,{triggerKind:vscode.InlineCompletionTriggerKind.Invoke},cancel.token);
      const list=Array.isArray(items)?items:items?.items??[];record.suggestionCount=list.length;
      if(!list.length){record.status='no_suggestion';record.acceptance='not_run';}
      else{
       const original=doc.getText(),version=doc.version;record.suggestion=list[0].insertText;record.range=list[0].range;
       display=vscode.languages.registerInlineCompletionItemProvider({language:'bsl',scheme:'file'},{provideInlineCompletionItems(d){return d===doc&&d.version===version?list:[];}});
       await vscode.commands.executeCommand('editor.action.inlineSuggest.trigger');await new Promise(r=>setTimeout(r,200));
       await vscode.commands.executeCommand('editor.action.inlineSuggest.commit');await new Promise(r=>setTimeout(r,100));
       record.acceptance=doc.getText()!==original?'native_commit_applied':'native_commit_no_change';record.after=doc.getText();record.before=original;
       record.status=record.acceptance==='native_commit_applied'?'accepted_needs_semantic_review':'acceptance_failed';record.physicalTab='not_run';
       record.presentation='actual live provider result; one-shot native display adapter; commit command';
      }
     }finally{display?.dispose();cancel.dispose();provider.dispose();await config.update('enableInlineCompletion',false,vscode.ConfigurationTarget.Workspace);}
    }else{
     await setBuffer(tc.kind==='query'||tc.kind==='bdd'?'// Own training fixture; selected queries only\nПроцедура Тест()\nКонецПроцедуры':tc.code);
     const target=captureEditorTarget(),snapshot=captureTaskContext();
     let generated,packagedPreviewId;
     if(packagedTasks){
      const before=packagedMessages.length;
      await receivePackaged(tc.kind==='query'?{type:'generateQuery',intent:tc.intent}:tc.kind==='explain'?{type:'explainSelection',code:tc.code}:{type:'generateBdd',prompt:tc.intent,useAI:true,stepsText:tc.stepsText??''});
      const expectedType={query:'queryResult',explain:'explainResult',bdd:'bddResult'}[tc.kind];
      const answer=packagedMessages.slice(before).filter(m=>m.type===expectedType).at(-1);
      if(!answer||answer.error)throw Error(answer?.error??'No installed adapter result');
      generated={code:answer.code??answer.report??answer.feature,isCurrent:()=>answer.sourceCurrent!==false};packagedPreviewId=answer.previewId;
      record.presentation='installed VSIX adapter; controlled Webview message port and in-memory secret; '+(process.env.LIVE_CONTROLLED_PREFLIGHT==='1'?'controlled HTTPS':'real HTTPS')+' and native documents';
      record.progress=packagedMessages.slice(before).filter(m=>m.type==='taskProgress');
     }else generated=await runAiTask(context,tc.kind,tc.intent,snapshot,undefined,p=>{(record.progress??=[]).push(p);},{suppliedBddSteps:tc.stepsText});
     record.generated=generated.code;record.sourceCurrent=generated.isCurrent();
     if(tc.kind==='query'){
      const preview=packagedTasks?{previewId:packagedPreviewId}:store.add(generated.code,'bsl',target,{task:generated.task,contentHash:generated.contentHash,isCurrent:generated.isCurrent});
      const artifact=(packagedTasks?packagedSidebar._previews:store).captureQueryArtifact(preview.previewId),choices=queryChoices(generated.code);record.queryChoices=choices.length;
      if(choices.length!==1){record.status='unsupported_candidate_shape';}
      else{
       const required=additionalParameterNames(choices[0].query);
       const values=parameterPlan[tc.id]??{};
       const unknown=required.filter(name=>!values[name.toLowerCase()]);
       if(unknown.length){record.status='unbound_model_parameter';record.unboundParameterNames=unknown;}
       else{
       const parameters=required.map(name=>({name,value:values[name.toLowerCase()]}));
       const plan=createUserPlan(artifact,profile,choices[0],{requirement:tc.intent,reference:'own-live-corpus/'+tc.id,preconditions:['Own fixture only: A/W1 rows 6+6, stock 10; no other records.'],assumptions:[],mode:tc.mode,expected:tc.expected,parameters});
       const request=runnerRequestInput(requestFromHostPlan(artifact,plan,profile)),requestFile=path.join(out,tc.id+'-request.json');save(tc.id+'-request.json',request);
       const destination=path.join(out,tc.id+'-engine');
       let cli;try{cli=await promisify(execFile)(process.env.LIVE_NODE,[path.join(root,'dist/runner-cli.js'),'run','--profile',profileFile,'--request',requestFile,'--private-key',path.join(operatorBase,'key/private.pem'),'--output',destination],{timeout:150000,maxBuffer:1024*1024});}
       catch(error){cli={stdout:error.stdout??'',stderr:error.stderr??'',exitCode:error.code??null};}
       save(tc.id+'-cli.json',{stdout:cli.stdout,stderr:cli.stderr,exitCode:cli.exitCode??0});
       const a=path.join(destination,'assessment.json');
       if(fs.existsSync(a)){const assessment=JSON.parse(fs.readFileSync(a,'utf8'));record.assessment=assessment;record.engine=assessment.queryExecutionVerified?'executed':'failed_or_unsupported';record.status=assessment.queryExecutionVerified&&assessment.comparison?.status==='equal'?'query_rows_match':assessment.queryExecutionVerified?'query_rows_differ':'engine_failed';}
       else{record.status='runner_failed';const failure=path.join(destination,'failure.json');if(fs.existsSync(failure))record.runnerFailure=JSON.parse(fs.readFileSync(failure,'utf8'));}
       }
      }
     }else{record.status='response_needs_expert_review';record.rubric=tc.rubric;}
    }
    consecutiveFailures=network.length>n&&network.at(-1).httpStatus>=200&&network.at(-1).httpStatus<300?0:consecutiveFailures+1;
   }catch(error){record.status='failed';record.error=safe(error.message);consecutiveFailures++;}
   record.elapsedMs=Date.now()-started;record.networkRequests=network.length-n;record.firstAttemptSucceeded=network[n]?.httpStatus===200&&network[n]?.finishReason!=='length';record.eventualHttpSuccess=network.slice(n).some(x=>x.httpStatus===200&&x.finishReason!=='length');results.push(record);write(false);
   console.log(JSON.stringify({id:record.id,status:record.status,elapsedMs:record.elapsedMs}));
   if(consecutiveFailures>=3){stoppedFamilies.add(tc.kind);stopReasons.push({reason:'three_consecutive_failed_or_absent_gateway_requests',family:tc.kind,after:tc.id});save('stop-reason.json',stopReasons);}
  }
 }finally{NormaHubClient.complete=originalComplete;write(true);stopObserving();key='';}
};
