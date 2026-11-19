// Test companion hook. The product may capture https.request while its bundle loads,
// so install a stable forwarding function before product activation, in both IDEs.
const Module=require('node:module');
const state=globalThis.__ownLiveTransportCapture??={observer:undefined,installed:false};
exports.install=()=>{
 if(state.installed)return;
 const originalLoad=Module._load,views=new WeakMap();
 Module._load=function(name,...args){
  const api=originalLoad.call(this,name,...args);
  if(name!=='https'&&name!=='node:https')return api;
  if(!views.has(api)){
   const originalRequest=api.request;
   const request=function(...requestArgs){
    if(state.observer)return state.observer(originalRequest,this,requestArgs);
    let host;try{host=new URL(requestArgs[0]).hostname;}catch{}
    if(host==='api.normahub.cc')throw Error('Live observer is not configured; request blocked');
    return originalRequest.apply(api,requestArgs);
   };
   views.set(api,new Proxy(api,{get(target,prop){return prop==='request'?request:Reflect.get(target,prop);}}));
  }
  return views.get(api);
 };
 state.installed=true;
};
exports.observe=observer=>{
 if(!state.installed||state.observer)throw Error('Early live transport hook unavailable or already in use');
 state.observer=observer;
 return ()=>{state.observer=undefined;};
};
exports.identity=()=>({version:2,installedBeforeProduct:state.installed,requestGate:true});
