// Real provider handlers with a controlled editor/storage boundary; no gateway calls.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),Module=require('node:module');
const settings=new Map(),messages=[],disposable={dispose(){}};
let receive,failSave=false;
const api={Uri:{parse:value=>value},env:{language:'en',clipboard:{writeText:async()=>{}}},workspace:{isTrusted:true,textDocuments:[],workspaceFolders:[],getConfiguration:()=>({get:(_key,fallback)=>fallback})},
 window:{onDidChangeActiveTextEditor:()=>disposable,onDidChangeTextEditorSelection:()=>disposable},commands:{executeCommand:async()=>{}}};
const load=Module._load;Module._load=function(name,...args){return name==='vscode'?api:load.call(this,name,...args);};
const {NormaHub1CSidebarProvider:Sidebar}=require('../out/sidebarProvider');
const {NormaHubClient}=require('../out/normahubClient');
const {MetadataScanner}=require('../out/metadataScanner');
const {preferredUiLanguage,UI_LANGUAGE_KEY}=require('../out/features/ui-language/model/preferences');
const {translateText,localizeHostMessage}=require('../out/shared/i18n/translator');
const {UI_LANGUAGE_CODES,UI_LANGUAGES,detectUiLanguageFromIdeLocale}=require('../out/shared/i18n/languages');
const {LOCALE_CATALOGUES,WEBVIEW_ACTIVE_KEYS,getWebviewCatalogue}=require('../out/shared/i18n/locales');
const {BSPHelper}=require('../out/bspHelper');
const {workspaceTools}=require('../out/workspaceTools');
const {BSP_DESCRIPTIONS_EN}=require('../out/shared/i18n/bsp.en');
const {gatewayErrorMessage,NormaHubHttpError}=require('../out/shared/api/gatewayErrors');
const {openProductLink}=require('../out/features/onboarding/api/productLinks');
Module._load=load;
const rootDir=path.resolve(__dirname,'..');
const context={subscriptions:[],secrets:{get:async()=>''},globalState:{get:key=>settings.get(key),update:async(key,value)=>{if(failSave)throw Error('Storage unavailable');settings.set(key,value);}}};
const last=type=>messages.filter(message=>message.type===type).at(-1);
const placeholders=value=>[...String(value).matchAll(/\{(\w+)\}/g)].map(match=>match[1]).sort();

async function run(){
 assert.equal(preferredUiLanguage(context),'en');api.env.language='ru-RU';assert.equal(preferredUiLanguage(context),'ru');
 settings.set(UI_LANGUAGE_KEY,'en');assert.equal(preferredUiLanguage(context),'en');
 settings.set(UI_LANGUAGE_KEY,'invalid');assert.equal(preferredUiLanguage(context),'ru');
 api.env.language='en';settings.delete(UI_LANGUAGE_KEY);

 // Tier 1 IDE locale detection
 assert.equal(UI_LANGUAGE_CODES.length,14);
 assert.equal(UI_LANGUAGES.length,14);
 const localeCases=[
  [undefined,'ru'],['','ru'],['ru-RU','ru'],['kk-KZ','kk'],['be-BY','be'],['uk-UA','uk'],
  ['uz-Latn-UZ','uz'],['uz_Cyrl_UZ','uz'],['ky-KG','ky'],['az-AZ','az'],['hy-AM','hy'],
  ['ka-GE','ka'],['ro-MD','ro'],['ro-RO','ro'],['en-US','en'],['de-DE','de'],['de-AT','de'],
  ['pl-PL','pl'],['vi-VN','vi'],['ja-JP','en'],
 ];
 for(const [ideLocale,expected] of localeCases)assert.equal(detectUiLanguageFromIdeLocale(ideLocale),expected,ideLocale);

 NormaHubClient.getApiKey=async()=>'';MetadataScanner.scanWorkspace=async()=>({name:'Test',objects:[],isDemoFallback:false});
 const view={webview:{html:'',postMessage:message=>{messages.push(message);return Promise.resolve(true);},onDidReceiveMessage:handler=>{receive=handler;return disposable;}}};
 const sidebar=new Sidebar({},context);await sidebar.resolveWebviewView(view,{},{});
 assert.ok(view.webview.html.includes('<html lang="en">'));
 const htmlBytes=Buffer.byteLength(view.webview.html,'utf8');
 assert.ok(htmlBytes<280*1024,`Webview HTML exceeded 280 KB: ${htmlBytes}`);
 const cspMatch=view.webview.html.match(/<meta[^>]+http-equiv="Content-Security-Policy"[^>]+content="([^"]+)"/);
 assert.ok(cspMatch,'Expected strict Content-Security-Policy meta tag');
 const csp=cspMatch[1];
 assert.ok(/style-src 'nonce-[^']+'/.test(csp),'CSP must enforce nonce for style-src');
 assert.ok(/script-src 'nonce-[^']+'/.test(csp),'CSP must enforce nonce for script-src');
 assert.ok(!csp.includes("'unsafe-inline'"),'CSP must not contain unsafe-inline');
 const markupOnly=view.webview.html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'').replace(/<style\b[^>]*>[\s\S]*?<\/style>/g,'');
 assert.ok(!/\son(?:click|change|input|keydown|submit)=/i.test(markupOnly),'Rendered HTML markup must have zero inline event handlers');
 assert.ok(!/\sstyle="/i.test(markupOnly),'Rendered HTML markup must have zero inline style attributes');

 await receive({type:'webviewReady'});assert.equal(last('sidebarStatus').gatewayStatusLabel,'API key not configured');
 await receive({type:'setUiLanguage',language:'ru'});assert.equal(settings.get(UI_LANGUAGE_KEY),'ru');assert.equal(last('uiLanguageChanged').language,'ru');
 assert.deepEqual(last('uiLanguageChanged').catalogue,{});
 assert.equal(last('sidebarStatus').metadataLabel,'Метаданные не найдены');

 // Tier 1 switching, host-pushed catalogue, rollback, and XSS guard
 for(const lang of ['kk','uz','de','vi']){
  await receive({type:'setUiLanguage',language:lang});
  assert.equal(settings.get(UI_LANGUAGE_KEY),lang);
  const msg=last('uiLanguageChanged');
  assert.equal(msg.language,lang);
  assert.ok(msg.catalogue && typeof msg.catalogue==='object' && Object.keys(msg.catalogue).length>=280,lang);
 }
 await receive({type:'setUiLanguage',language:'ru'});
 failSave=true;await receive({type:'setUiLanguage',language:'en'});failSave=false;
 assert.equal(last('uiLanguageChanged').language,'ru');assert.ok(last('uiLanguageChanged').error);
 await receive({type:'setUiLanguage',language:'en'});assert.equal(settings.get(UI_LANGUAGE_KEY),'en');
 assert.ok(Object.keys(last('uiLanguageChanged').catalogue).length>=280);
 await receive({type:'setUiLanguage',language:'<img src=x>'});assert.equal(settings.get(UI_LANGUAGE_KEY),'en');assert.equal(last('uiLanguageChanged').language,'en');

 await receive({type:'auditCodeSnippet',code:'Для Каждого Стр Из Таблица Цикл\n Результат = Запрос.Выполнить();\nКонецЦикла;'});
 assert.ok(last('auditResult').issues.some(issue=>issue.message.includes('Query execution inside a loop')));
 await receive({type:'generateQuery',intent:'Test'});assert.equal(last('queryResult').error,'API key is not set. Add it in Connection settings.');
 await receive({type:'analyzeTechLog',rawLog:'00:01.000000-1500000,TLOCK,1,Regions=AccumRg.Товары,WaitConnections=42'});
 assert.ok(last('techLogResult').report.includes('Managed lock wait: 1.50 s.'));
 assert.ok(last('techLogResult').report.includes('AccumRg.Товары'));

 // Non-EN Tier 1 TechLog localization + code preservation
 for(const lang of ['kk','de','vi']){
  await receive({type:'setUiLanguage',language:lang});
  await receive({type:'analyzeTechLog',rawLog:'00:01.000000-1500000,TLOCK,1,Regions=AccumRg.Товары,WaitConnections=42'});
  const report=last('techLogResult').report;
  assert.ok(report.includes('AccumRg.Товары'),lang);
  assert.ok(!report.includes('Ожидание на управляемой блокировке'),lang);
 }
 await receive({type:'setUiLanguage',language:'en'});

 const code='Сообщить("Сохранить ключ");\nПроцедура';
 sidebar._sendCode('queryResult',code);assert.equal(last('queryResult').code,code);
 assert.equal(localizeHostMessage({type:'explainResult',report:code},'en').report,code);
 assert.equal(localizeHostMessage({type:'bddResult',feature:code},'kk').feature,code);
 assert.equal(translateText('Метаданные: 12 объектов','en'),'Metadata: 12 objects');
 assert.equal(translateText('Применить в Модуль.bsl','en'),'Apply to Модуль.bsl');
 assert.equal(translateText('constructor','en'),'constructor');assert.equal(translateText('__proto__','en'),'__proto__');
 const diagnostic=gatewayErrorMessage(Object.assign(new NormaHubHttpError(429,'budget_exceeded','req-own-1'),{attempts:2}));
 assert.match(translateText(diagnostic,'en'),/Attempts: 2/);assert.match(translateText(diagnostic,'en'),/Gateway code: budget_exceeded/);
 assert.match(localizeHostMessage({type:'taskProgress',message:'Временный отказ шлюза. Выполняется последняя повторная попытка.'},'en').message,/final retry/);
 const opened=[];api.Uri={parse:value=>value};api.env.openExternal=async value=>{opened.push(value);return true;};
 for(const link of ['privacy','terms','pricing','support','__proto__','https://attacker.example',null])await openProductLink(link);
 assert.equal(opened.length,4);assert.ok(opened.every(url=>url.startsWith('https://')));assert.ok(!opened.some(url=>url.includes('attacker')));
 for(const method of BSPHelper.STANDARD_MODULES)assert.ok(BSP_DESCRIPTIONS_EN[method.method],method.method);

 // 100% Webview key coverage and placeholder parity across all 13 non-RU locales
 const htmlSources=view.webview.html;
 const declaredKeys=new Set();
 for(const match of htmlSources.matchAll(/data-i18n(?:-[a-z-]+)?="([^"]+)"/g)){
  declaredKeys.add(match[1].replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;/g,"'"));
 }
 const requiredKeys=new Set([...declaredKeys,...WEBVIEW_ACTIVE_KEYS]);
 const webviewSet=new Set(WEBVIEW_ACTIVE_KEYS);
 for(const tool of workspaceTools){
  for(const field of ['name','group','mode','description']){
   assert.ok(webviewSet.has(tool[field]),`workspaceTools.${field} missing from WEBVIEW_ACTIVE_KEYS: "${tool[field]}"`);
   requiredKeys.add(tool[field]);
  }
 }
 for(const lang of UI_LANGUAGE_CODES.filter(code=>code!=='ru')){
  const catalogue=LOCALE_CATALOGUES[lang];
  assert.ok(catalogue,lang);
  for(const key of requiredKeys){
   assert.ok(Object.prototype.hasOwnProperty.call(catalogue,key) && typeof catalogue[key]==='string' && catalogue[key].trim().length>0,
    `${lang}: missing or empty translation for "${key}"`);
   assert.deepEqual(placeholders(catalogue[key]),placeholders(key),`${lang}: placeholder mismatch for "${key}"`);
  }
  const webviewMap=getWebviewCatalogue(lang);
  assert.equal(Object.keys(webviewMap).length,WEBVIEW_ACTIVE_KEYS.length,lang);
 }

 // 100% package.nls*.json parity across all 14 Tier 1 languages
 const pkg=fs.readFileSync(path.join(rootDir,'package.json'),'utf8');
 const pkgKeys=[...new Set([...pkg.matchAll(/%([a-zA-Z0-9_.-]+)%/g)].map(match=>match[1]))];
 assert.ok(pkgKeys.length>=25);
 for(const lang of UI_LANGUAGE_CODES){
  const nlsFile=lang==='en'?'package.nls.json':`package.nls.${lang}.json`;
  const fullPath=path.join(rootDir,nlsFile);
  assert.ok(fs.existsSync(fullPath),`Missing manifest localization: ${nlsFile}`);
  const parsed=JSON.parse(fs.readFileSync(fullPath,'utf8'));
  for(const key of pkgKeys){
   assert.ok(typeof parsed[key]==='string' && parsed[key].trim().length>0,`${nlsFile}: missing key "${key}"`);
  }
 }

 // Authentic native scripts and diacritics on v2/Master-Guide/TechLog keys (no ASCII SMS transliteration)
 const sampleCheckKeys=['Пошаговый Мастер-гайд','1. Проверка кода без интернета','Сформировать паспорт','Пакетная проверка .CFE'];
 const hyLocale=LOCALE_CATALOGUES.hy;
 const kaLocale=LOCALE_CATALOGUES.ka;
 for(const key of sampleCheckKeys){
  assert.ok(/[\u0530-\u058F]/.test(hyLocale[key]),`hy.json must use Armenian script for "${key}": ${hyLocale[key]}`);
  assert.ok(/[\u10A0-\u10FF]/.test(kaLocale[key]),`ka.json must use Georgian script for "${key}": ${kaLocale[key]}`);
 }
 const hyNls=JSON.parse(fs.readFileSync(path.join(rootDir,'package.nls.hy.json'),'utf8'));
 const kaNls=JSON.parse(fs.readFileSync(path.join(rootDir,'package.nls.ka.json'),'utf8'));
 for(const key of ['setting.autoSelfHealQueries','command.openMasterGuide','command.generateModulePassport','command.generateYAxUnitTest']){
  assert.ok(/[\u0530-\u058F]/.test(hyNls[key]),`package.nls.hy.json must use Armenian script for "${key}"`);
  assert.ok(/[\u10A0-\u10FF]/.test(kaNls[key]),`package.nls.ka.json must use Georgian script for "${key}"`);
 }
 const diacriticChecks=[
  ['vi',/[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/i],
  ['az',/[əığöüçşİ]/i],
  ['de',/[äöüß]/i],
  ['pl',/[ąćęłńóśźż]/i],
  ['ro',/[ăâîșț]/i],
 ];
 for(const [lang,re] of diacriticChecks){
  const cat=LOCALE_CATALOGUES[lang];
  const sampleJoined=sampleCheckKeys.map(k=>cat[k]).join(' ');
  assert.ok(re.test(sampleJoined),`${lang}.json must use native diacritics for v2 keys`);
 }

 const reopened=new Sidebar({},context);assert.ok(reopened._getHtmlForWebview('',undefined,'gpt-6-sol').includes('<html lang="en">'));
 console.log('UI language host: 14 Tier 1 locales, IDE auto-detection, host-pushed catalogue, 100% key/placeholder & package.nls parity, TechLog localization and exact code preservation passed.');
}
run().catch(error=>{console.error(error);process.exitCode=1;});
