import { describe, expect, it, vi } from 'vitest';
import { QuestionBroker } from '../electron/core/questions';
import type { ToolCallRecord } from '../shared/types';
import { activeWork, elapsed, groupConsecutiveTools, groupLabel } from '../src/utils/toolProgress';

describe('question ownership', () => {
  it('shares a pending decision only across runs in the same conversation', () => {
    const broker = new QuestionBroker();
    const q = [{prompt:'Where?', options:['here','there']}];
    const first = vi.fn(), second = vi.fn(), other = vi.fn();
    const set = broker.ask('c','1',q,{pane:'p',deliver:first});
    expect(broker.ask('c','2',q,{pane:'x',deliver:second}).id).toBe(set.id);
    expect(broker.ask('d','3',q,{pane:'z',deliver:other}).id).not.toBe(set.id);
    const result = {cid:'c',run:'1',id:set.id,answers:[{choices:[0],text:''}]};
    expect(broker.answer('x', result)).toBe(false);
    expect(broker.answer('p',{...result,cid:'d'})).toBe(false);
    expect(broker.answer('p',{...result,answers:[{choices:[9],text:''}]})).toBe(false);
    expect(broker.answer('p',result)).toBe(true);
    expect(first).toHaveBeenCalledExactlyOnceWith('Where?\n→ here',false);
    expect(second).toHaveBeenCalledExactlyOnceWith('Where?\n→ here',false);
    expect(other).not.toHaveBeenCalled();
    expect(broker.ask('c','1',q,{pane:'p',deliver:first}).id).not.toBe(set.id);
  });
  it('rejects malformed options and keeps the other participant after one stops', () => {
    const broker = new QuestionBroker();
    const listener = {pane:'p',deliver:vi.fn()};
    expect(() => broker.ask('c','1',[{prompt:'?',recommended:0}],listener)).toThrow();
    expect(() => broker.ask('c','1',[{prompt:'?',options:['x',' x']}],listener)).toThrow();
    const set = broker.ask('c','1',[{prompt:'?'}],listener);
    const deliver = vi.fn();
    broker.ask('c','2',[{prompt:'?'}],{pane:'z',deliver});
    broker.cancel('1');
    expect(listener.deliver).toHaveBeenCalledExactlyOnceWith(null,false);
    const input = {cid:'c',run:'2',id:set.id,answers:[{choices:[],text:'yes'}],remote:true};
    expect(broker.answer('z',input)).toBe(true);
    expect(deliver).toHaveBeenCalledExactlyOnceWith('?\n→ yes',true);
  });
});

describe('execution timeline', () => {
  const tool = (id:string, status:ToolCallRecord['status']='done'):ToolCallRecord => ({
    name:'edit_file', risk:'write', args:{path:'a'}, status, id, startedAt:0, finishedAt:1000
  });
  it('keeps approvals and failures separate, with a stable expandable group key', () => {
    const calls = [tool('a'),tool('b'),tool('c')];
    const more = groupConsecutiveTools([...calls,tool('d','pending_approval'),tool('e','error'),tool('f')]);
    expect(more.map(t=>t.kind)).toEqual(['batch','single','single','single']);
    expect(more[0]).toMatchObject({key:'batch-a'});
    expect(groupConsecutiveTools(calls.slice(0,2))[0]).toMatchObject({key:'batch-a'});
    expect(groupLabel('edit_file',calls)).toBe('已修改 1 个文件');
    expect(elapsed(calls,2000)).toBe(1000);
  });
  it('summarizes actual tool names and in-flight commands', () => {
    expect(groupLabel('grep_files',[tool('a'),tool('b')])).toContain('2 次');
    expect(activeWork({...tool('a','running'),name:'run_command',args:{command:'npm run typecheck'}})).toContain('类型检查');
  });
});
