// A normal extension host is required: --extensionTestsPath uses transient storage.
const vscode=require('vscode'),fs=require('node:fs'),path=require('node:path');
const crypto=require('node:crypto'),assert=require('node:assert/strict');

exports.run=async function(options){
 const {root,out,phase,version,bundleHash}=options;
 const capture=require(path.join(root,'tests/live_normahub/captureAdapter.cjs'));capture.install();
 const extension=vscode.extensions.getExtension('normahub.1c-bsl-ai-copilot');
 assert.ok(extension);assert.equal(extension.packageJSON.version,version);
 assert.notEqual(path.resolve(extension.extensionPath),path.resolve(root));
 await extension.activate();
 const context=capture.get()?._context;assert.ok(context,'Installed context was not captured');
 const actualHash=crypto.createHash('sha256').update(fs.readFileSync(path.join(extension.extensionPath,'dist/extension.js'))).digest('hex');
 assert.equal(actualHash,bundleHash);
 const config=vscode.workspace.getConfiguration('normahub1c');
 const checks=[];
 if(phase==='seed'){
  await context.secrets.store('normahub1c.apiKey','synthetic-upgrade-sentinel');
  await context.globalState.update('normahub1c.uiLanguage','en');
  await context.globalState.update('ownUpgradeSentinel','preserved');
  await config.update('reasoningModel','gpt-6-sol',vscode.ConfigurationTarget.Global);
  await config.update('autocompleteModel','deepseek-v4.1-flash',vscode.ConfigurationTarget.Global);
  await config.update('debounceMs',350,vscode.ConfigurationTarget.Global);
  assert.equal(await context.secrets.get('normahub1c.apiKey'),'synthetic-upgrade-sentinel');
  checks.push('isolated persistent profile seeded');
 }else{
  assert.equal(phase,'verify');
  assert.equal(await context.secrets.get('normahub1c.apiKey'),'synthetic-upgrade-sentinel');
  assert.equal(context.globalState.get('normahub1c.uiLanguage'),'en');
  assert.equal(context.globalState.get('ownUpgradeSentinel'),'preserved');
  assert.equal(config.get('reasoningModel'),'gpt-6-sol');
  assert.equal(config.get('autocompleteModel'),'deepseek-v4.1-flash');
  assert.equal(config.get('debounceMs'),350);
  assert.equal(config.get('enableInlineCompletion'),false);
  assert.equal(config.get('retryUncertainRequests'),true);
  await context.secrets.delete('normahub1c.apiKey');
  checks.push('synthetic SecretStorage retained','globalState retained','model choices retained',
   'workspace inline disable retained','debounce retained','new default retry present');
 }
 const target=path.join(out,phase+'-result.json');
 fs.writeFileSync(target+'.tmp',JSON.stringify({completed:true,app:vscode.env.appName,version:vscode.version,
  extensionVersion:version,bundleHash:actualHash,phase,checks,
  inference:'not_run; synthetic sentinel only',storage:'normal persistent IDE profile'},null,2),{mode:0o600});
 fs.renameSync(target+'.tmp',target);
};
