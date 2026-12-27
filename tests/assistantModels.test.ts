import { afterEach, describe, expect, it, vi } from 'vitest';
import { assistantRoute, type AssistantRequest } from '../shared/assistantModels';
import type { HarnessConfig, SavedPaneRecord, WorkspaceStoreData } from '../shared/types';
import { AssistantService, predictionContext, suggestionLine } from '../electron/core/assistantModels';
import { scheduler } from '../electron/core/scheduler';

const turn = vi.hoisted(() => vi.fn());
vi.mock('../electron/core/providers', () => ({ runProviderTurn: turn }));
function setup() {
  const config = {
    endpoints:['a','b'].map(id => ({ id,name:id,enabled:true,apiKey:'test',protocol:'openai-chat',maxTokens:4096,
      models:[{id:'same',enabled:true}] })),
    assistantModels:{predictionEnabled:true}
  } as HarnessConfig;
  const pane = {id:'p',endpointId:'a',model:'same',messages:[
    {role:'assistant',id:'old',content:'unrelated'},
    {role:'user',id:'u',content:'How can we improve this?'},
    {role:'assistant',id:'m',model:'same',endpointId:'a',content:'Consider a shorter label.',reasoning:'hidden',
      toolCalls:[{id:'x',name:'read_file',result:'tool output'}]}
  ]} as SavedPaneRecord;
  const store = {activeConversationId:'c',projects:[],conversations:[{id:'c',projectId:null,panes:[pane]}]} as WorkspaceStoreData;
  const usage = vi.fn();
  const service = new AssistantService({config:()=>config,store:()=>store,usage,estimate:()=>0.25});
  const request: AssistantRequest = {id:'r',kind:'prediction',target:{endpointId:'a',model:'same'},cid:'c',paneId:'p',messageId:'m',locale:'zh-CN'};
  turn.mockResolvedValue({text:'  “再检查一下。” ',toolCalls:[],usage:{inputTokens:5,outputTokens:2}});
  return {config,store,pane,usage,service,request};
}

afterEach(() => { turn.mockReset(); scheduler.configure(); });

describe('assistant routes',()=>{
  it('does not call a provider on old or disabled configs, stale panes or missing explicit models',async()=>{
    const {config,pane,service,request} = setup();
    delete config.assistantModels;
    expect(await service.run(request)).toBe('');
    config.assistantModels={predictionEnabled:false};
    expect(await service.run(request)).toBe('');
    config.assistantModels={predictionEnabled:true,prediction:{endpointId:'missing',model:'same'}};
    expect(await service.run(request)).toBe('');
    config.assistantModels.prediction={endpointId:'b',model:'same'};
    expect(await service.run(request)).toBe('');
    expect(assistantRoute(config,'vision',pane)).toBeUndefined();
    config.endpoints[1].enabled=false;
    expect(assistantRoute(config,'prediction',pane)).toBeUndefined();
    config.endpoints[1].enabled=true;
    config.endpoints[1].protocol='local-cli';
    expect(assistantRoute(config,'prediction',pane)).toBeUndefined();
    expect(turn).not.toHaveBeenCalled();
  });
  it('uses the selected endpoint despite duplicate names, sends bounded text only and records usage once', async()=>{
    const {pane,config,request,service,usage} = setup();
    expect(assistantRoute(config,'prediction',pane)?.endpoint.id).toBe('a');
    config.assistantModels!.prediction = request.target = {endpointId:'b',model:'same'};
    expect(await service.run(request)).toBe('再检查一下。');
    expect(await service.run({...request,id:'r2'})).toBe('');
    expect(turn).toHaveBeenCalledOnce();
    expect(turn.mock.calls[0][0]).toMatchObject({
      model:'same',endpoint:{id:'b',maxTokens:128},tools:[],reasoningEffort:'off'
    });
    const [message] = turn.mock.calls[0][0].messages;
    expect(JSON.parse(message.content)).toEqual({user:pane.messages[1].content,assistant:pane.messages[2].content});
    expect(message.images).toBeUndefined();
    expect(usage).toHaveBeenCalledWith(expect.objectContaining({purpose:'prediction',inputTokens:5,outputTokens:2,estimatedCostUsd:0.25}));
    pane.messages[1].content='u'.repeat(1500);
    pane.messages[2].content='a'.repeat(3000);
    expect(predictionContext(pane,'m')!.length).toBeLessThan(1450);
  });
  it('suppresses secret-like content, slash commands, attachments and cross-pane messages',()=>{
    const {pane}=setup();
    for(const content of ['--- Attached File: test','[HH Vision] text','api_key=private','/plan','@other','Bearer value']) {
      pane.messages[1].content=content;
      expect(predictionContext(pane,'m')).toBeUndefined();
    }
    pane.messages[1].content='request';
    pane.messages[1].fromPaneHandle='lead';
    expect(predictionContext(pane,'m')).toBeUndefined();
    for(const raw of ['None','/plan','@all','User: continue','a\nb','a'.repeat(101),'https://example.org']) {
      expect(suggestionLine(raw)).toBe('');
    }
  });
  it('drops superseded and cancelled requests before the endpoint slot is acquired',async()=>{
    const {service,config,request}=setup();
    scheduler.configure({endpoint:1});
    const release = await scheduler.acquire({type:'endpoint',id:'a'});
    try {
      const pending=service.run(request);
      service.cancel(request.id);
      expect(await pending).toBe('');
      const other=setup();
      const wait=other.service.run(other.request);
      other.config.assistantModels!.predictionEnabled=false;
      release();
      expect(await wait).toBe('');
      expect(config.assistantModels?.predictionEnabled).toBe(true);
      expect(turn).not.toHaveBeenCalled();
    } finally {release();}
  });
  it('never applies a stale response or a tool call', async()=>{
    const {service,store,request}=setup();
    turn.mockImplementationOnce(async()=>{store.activeConversationId='other'; return {text:'late',toolCalls:[]};});
    expect(await service.run(request)).toBe('');
    const next=setup();
    turn.mockResolvedValueOnce({text:'answer',toolCalls:[{name:'write_file'}]});
    expect(await next.service.run(next.request)).toBe('');
  });
  it('uses explicit vision only and sends images without the conversation or original filenames',async()=>{
    const {config,service,request,usage}=setup();
    const image={id:'file',name:'secret.png',mimeType:'image/png',dataUrl:'data:image/png;base64,YQ=='};
    const vision: AssistantRequest={...request,kind:'vision',images:[image]};
    expect(await service.run(vision)).toBe('');
    config.assistantModels!.vision=request.target;
    expect(await service.run({...vision,images:[{...image,dataUrl:'file:///secret.png'}]})).toBe('');
    expect(await service.run(vision)).toContain('再检查');
    expect(turn).toHaveBeenCalledOnce();
    const input=turn.mock.calls[0][0];
    expect(input.tools).toEqual([]);
    expect(input.messages).toHaveLength(1);
    expect(input.messages[0].images[0].dataUrl).toBe(image.dataUrl);
    expect(JSON.stringify(input.messages)).not.toMatch(/secret|improve|unrelated/);
    expect(usage.mock.calls[0][0].purpose).toBe('vision');
  });
});
