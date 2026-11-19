// Test companion hook, installed during its eager activation before onStartupFinished.
const Module=require('node:module');
const state=globalThis.__ownLiveAdapterCapture??={provider:undefined,inline:undefined,restore:undefined};
exports.install=()=>{
 if(state.restore)return state.restore;
 const original=Module._load;
 Module._load=function(name,...args){
  const api=original.call(this,name,...args);if(name!=='vscode')return api;
  return new Proxy(api,{get(target,prop){
   if(prop==='languages')return new Proxy(target.languages,{get(l,p){
    if(p!=='registerInlineCompletionItemProvider')return Reflect.get(l,p);
    return (selector,provider,...rest)=>{if(typeof provider?.markAccepted==='function')state.inline=provider;return l.registerInlineCompletionItemProvider(selector,provider,...rest);};
   }});
   if(prop!=='window')return Reflect.get(target,prop);
   return new Proxy(target.window,{get(w,p){
    if(p!=='registerWebviewViewProvider')return Reflect.get(w,p);
    return (id,provider,...rest)=>{if(id==='normahub1c.mainView')state.provider=provider;return w.registerWebviewViewProvider(id,provider,...rest);};
   }});
  }});
 };
 state.restore=()=>{Module._load=original;state.restore=undefined;};return state.restore;
};
exports.get=()=>state.provider;
exports.getInline=()=>state.inline;
