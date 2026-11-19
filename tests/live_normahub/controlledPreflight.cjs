// Test-only, no DNS/TLS/inference. Proves the observer/host paths before a paid run.
const {EventEmitter}=require('node:events');
exports.request=(_url,_options,callback)=>{
 const req=new EventEmitter();let payload;
 req.write=body=>{payload=JSON.parse(String(body));return true;};req.destroy=()=>{};
 req.end=()=>setImmediate(()=>{
  const response=new EventEmitter();response.statusCode=200;response.headers={'x-request-id':'own-controlled-preflight'};callback(response);
  const content=payload.max_tokens===800?(payload.messages[1].content.includes('УстановитьПараметр')?'Дата':'А + Б;'):payload.messages[0].content.includes('Gherkin')?'# language: ru\nФункционал: Собственный тест\n # TODO: библиотека не предоставлена':payload.messages[0].content.includes('Объясни')?'Собственное контролируемое объяснение.':
   'Запрос = Новый Запрос;\nЗапрос.Текст = "ВЫБРАТЬ Т.Товар КАК Товар, СУММА(Т.Вес) КАК Количество ИЗ Документ.Заказ.Товары КАК Т ГДЕ Т.Ссылка = &Ссылка СГРУППИРОВАТЬ ПО Т.Товар";\nЗапрос.УстановитьПараметр("Ссылка", Ссылка);\nРезультат = Запрос.Выполнить();';
  response.emit('data',JSON.stringify({model:payload.model,choices:[{finish_reason:'stop',message:{content}}],usage:{prompt_tokens:0,completion_tokens:0}}));response.emit('end');
 });return req;
};
