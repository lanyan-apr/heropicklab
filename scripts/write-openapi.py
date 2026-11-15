import json
from pathlib import Path
root=Path(__file__).resolve().parents[1]
S=lambda name:{'$ref':'#/components/schemas/'+name}
string={'type':'string'}
idlist={'type':'array','items':string,'uniqueItems':True}
context={'type':'object','required':['lane','enemy_ids','excluded_ids','revision'],'properties':{'lane':{'type':'string','enum':['中路']},'enemy_ids':dict(idlist,maxItems=5),'excluded_ids':dict(idlist,maxItems=133),'revision':{'type':'integer','minimum':0,'maximum':9007199254740991}}}
guide={'allOf':[S('Context'),{'type':'object','required':['hero_id'],'properties':{'hero_id':string}}]}
ask={'allOf':[S('GuideRequest'),{'type':'object','required':['question'],'properties':{'question':{'type':'string','minLength':1,'maxLength':800},'history':{'type':'array','maxItems':6,'items':{'type':'object','required':['role','content'],'properties':{'role':{'enum':['user','assistant']},'content':{'type':'string','maxLength':1500}}}}}}]}
schemas={'Context':context,'GuideRequest':guide,'AskRequest':ask,
'Source':{'type':'object','required':['title'],'properties':{'id':string,'title':string,'url':{'type':['string','null'],'format':'uri'},'kind':string}},
'Hero':{'type':'object','required':['hero_id','name','is_mid'],'properties':{'hero_id':string,'name':string,'slug':string,'aliases':{'type':'array','items':string},'role':string,'avatar':{'type':'string','format':'uri'},'source_url':{'type':'string','format':'uri'},'is_mid':{'type':'boolean'}}},
'Evidence':{'type':'object','properties':{'relation_id':string,'relation_ids':{'type':'array','items':string},'enemy_id':string,'enemy_name':string,'summary':string,'urls':{'type':'array','items':{'type':'string','format':'uri'}}}},
'Candidate':{'type':'object','required':['hero_id','name','group','score','reason','advantages','risks','pending'],'properties':{'hero_id':string,'name':string,'rank':{'type':'integer','minimum':1},'tied':{'type':'boolean'},'group':{'type':'integer','enum':[0,1,2,3]},'group_label':string,'score':{'type':'integer'},'positive_count':{'type':'integer'},'risk_count':{'type':'integer'},'pending_count':{'type':'integer'},'reason':string,**{k:{'type':'array','items':S('Evidence')} for k in ['advantages','risks','pending']}}},
'Meta':{'type':'object','required':['data_version','rule_version'],'properties':{'data_version':string,'rule_version':string,'revision':{'type':'integer'},'snapshot_date':{'type':'string','format':'date'},'game_version':{'type':['string','null']}}},
'Error':{'type':'object','required':['error'],'properties':{'error':{'type':'object','required':['code','message'],'properties':{'code':string,'message':string}}}},
'Health':{'allOf':[S('Meta'),{'type':'object','properties':{'status':{'const':'ok'},'qa_mode':{'enum':['knowledge','model']},'hero_count':{'type':'integer'},'mid_count':{'type':'integer'}}}]},
'Catalog':{'allOf':[S('Meta'),{'type':'object','properties':{'heroes':{'type':'array','items':S('Hero')},'mid_ids':idlist,'metadata':S('Meta')}}]},
'Recommendation':{'allOf':[S('Meta'),{'type':'object','required':['state','enemy_count','candidates','excluded'],'properties':{'state':{'enum':['ready','awaiting_enemies']},'enemy_count':{'type':'integer'},'candidates':{'type':'array','items':S('Candidate')},'excluded':{'type':'array','items':{'type':'object','properties':{'hero_id':string,'name':string,'reason':string}}}}}]},
'Build':{'type':'object','required':['option','label','items','source_note'],'properties':{'option':{'type':'integer'},'label':string,'source_note':string,'items':{'type':'array','minItems':6,'maxItems':6,'items':{'type':'object','required':['item_id','name','summary'],'properties':{'item_id':string,'name':string,'summary':string}}}}},
'Guide':{'allOf':[S('Meta'),{'type':'object','properties':{'hero':S('Hero'),'positioning':string,'recommended_option':{'type':'integer','enum':[1,2]},'builds':{'type':'array','items':S('Build')},'tactics':{'type':'object','properties':{k:{'type':'array','items':string} for k in ['early_game','key_timings','teamfight','risks']}},'assessment':S('Candidate'),'sources':{'type':'array','items':S('Source')},'notes':{'type':'array','items':string},'conditional_advice':{'type':'array','items':{'type':'object','properties':{'condition':string,'item_name':string,'tradeoff':string,'automatic':{'const':False}}}}}}]},
'Answer':{'allOf':[S('Meta'),{'type':'object','required':['answer','mode','sources','suggestions'],'properties':{'answer':string,'mode':{'enum':['knowledge','model','knowledge_fallback']},'sources':{'type':'array','items':S('Source')},'suggestions':{'type':'array','items':string},'fallback_reason':string}}]}}
paths={}
for path,method,req,res,summary in [('health','get',None,'Health','服务健康与问答模式'),('catalog','get',None,'Catalog','完整英雄目录与30名中路范围'),('recommend','post','Context','Recommendation','按当前阵容推荐全部可用中路'),('guide','post','GuideRequest','Guide','检索英雄出装打法及当前风险'),('ask','post','AskRequest','Answer','基于本轮证据回答追问')]:
    op={'operationId':path,'summary':summary,'responses':{'200':{'description':'成功','content':{'application/json':{'schema':S(res)}}},**{str(c):{'description':d,'content':{'application/json':{'schema':S('Error')}}} for c,d in [(400,'输入无效'),(403,'跨源访问拒绝'),(404,'未找到'),(405,'方法错误'),(413,'超过32KiB'),(415,'内容类型错误'),(500,'内部错误')]}}}
    if req:op['requestBody']={'required':True,'content':{'application/json':{'schema':S(req)}}}
    paths['/'+path]={method:op}
doc={'openapi':'3.1.0','info':{'title':'中路研选 API','version':'1.0.0','description':'私有测试站点；本地与Worker共享实现。默认资料问答，不需要模型密钥。'},'servers':[{'url':'/api/v1'}],'paths':paths,'components':{'schemas':schemas}}
(root/'docs/openapi.json').write_text(json.dumps(doc,ensure_ascii=False,indent=2)+'\n')
print('Wrote OpenAPI for 5 endpoints.')
