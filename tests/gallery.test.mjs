import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {TaskHistory} from '../lib/task-history.js';
import {createAdminHandler} from '../lib/admin-route.js';

const PNG=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jXioAAAAASUVORK5CYII=','base64');
function fixture(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'c2a-gallery-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const history=new TaskHistory({root});
  const handler=createAdminHandler({baseUrl:'http://127.0.0.1:38650',secret:'test-gallery-secret',taskHistory:history});
  const call=(url,method='GET',body)=>handler.execute({path:url,method,body});
  return {root,history,call};
}
async function generated(history,{params={},references=true,mimeType='image/png',data=PNG}={}){
  const task=history.submit({type:'image',summary:'gallery test',params:{prompt:'雨后的山谷',model:'gpt-image-2',resolution:'2k',...params}},async()=>({result:{ok:true}}));
  const input=references?history.addFile(task.id,{data:PNG,mimeType:'image/png',role:'input'}):null;
  if(input)history.updateParams(task.id,{...task.params,referenceFiles:[input],referenceCount:1});
  const output=history.addFile(task.id,{data,mimeType});
  await history.waitForIdle();
  return {task:history.get(task.id),input,output};
}

test('gallery lists outputs and preserves prompt/references after history deletion and reload',async t=>{
  const {root,history,call}=fixture(t),{task,input,output}=await generated(history);
  const list=await call('/local/gallery');
  assert.equal(list.total,1);assert.equal(list.items[0].id,output.id);
  assert.equal(list.items[0].params.resolution,'2k');assert.equal(list.storage.managedBytes,PNG.length*2);
  history.delete(task.id);
  const reload=new TaskHistory({root});
  const handler=createAdminHandler({baseUrl:'http://127.0.0.1:38650',secret:'test-gallery-secret',taskHistory:reload});
  const {item}=await handler.execute({path:'/local/gallery/'+output.id});
  assert.equal(item.prompt,'雨后的山谷');assert.equal(item.orphan,true);
  assert.equal(item.referenceFiles[0].id,input.id);assert.equal(item.canReuse,true);
  assert.equal((await handler.execute({path:'/local/task-files/'+output.id})).b64_json,PNG.toString('base64'));
  assert.doesNotMatch(JSON.stringify(item),/task-files\/|b64_json|test-gallery-secret/);
});

test('gallery deletion requires scoped confirmation, keeps input and task, and returns successful bytes',async t=>{
  const {root,history,call}=fixture(t),{task,input,output}=await generated(history);
  await assert.rejects(call('/local/gallery/delete','POST',{ids:[output.id]}),e=>e.status===409);
  const preview=await call('/local/gallery/delete-preview','POST',{ids:[input.id,output.id]});
  assert.equal(preview.estimatedBytes,PNG.length);
  assert.equal(preview.files.find(f=>f.id===input.id).canDelete,false);
  assert.match(preview.files.find(f=>f.id===input.id).deleteReason,/参考/);
  const result=await call('/local/gallery/delete','POST',{ids:[input.id,output.id],confirmationToken:preview.confirmationToken});
  assert.equal(result.removed,1);assert.equal(result.removedBytes,PNG.length);assert.equal(result.skipped,1);
  assert.ok(fs.existsSync(path.join(root,'task-files',input.id+'.png')));
  assert.equal(history.get(task.id).status,'succeeded');
  assert.equal((await call('/local/gallery/'+output.id)).item.availability,'deleted');
  await assert.rejects(call('/local/gallery/delete','POST',{ids:[input.id,output.id],confirmationToken:preview.confirmationToken}),e=>e.status===409);
});

test('external missing files stay visible, count zero bytes, and recover after restoration',async t=>{
  const {root,history,call}=fixture(t),{output}=await generated(history,{references:false});
  await call('/local/gallery');
  const filename=path.join(root,'task-files',output.id+'.png');fs.unlinkSync(filename);
  let item=(await call('/local/gallery/'+output.id)).item;
  assert.equal(item.availability,'missing');assert.equal(item.size,0);assert.equal(item.canReuse,false);
  fs.writeFileSync(filename,PNG);
  item=(await call('/local/gallery/'+output.id)).item;
  assert.equal(item.availability,'available');assert.equal(item.size,PNG.length);
});

test('active tasks and changed files prevent confirmed deletion',async t=>{
  const {root,history,call}=fixture(t),{output}=await generated(history,{references:false});
  let preview=await call('/local/gallery/delete-preview','POST',{ids:[output.id]});
  const filename=path.join(root,'task-files',output.id+'.png');
  fs.writeFileSync(filename,Buffer.concat([PNG,Buffer.from('changed')]));
  let result=await call('/local/gallery/delete','POST',{ids:[output.id],confirmationToken:preview.confirmationToken});
  assert.equal(result.removed,0);assert.equal(result.skipped,1);assert.ok(fs.existsSync(filename));
  fs.writeFileSync(filename,PNG);
  preview=await call('/local/gallery/delete-preview','POST',{ids:[output.id]});
  let release;const waiting=new Promise(resolve=>release=resolve);
  history.submit({type:'image',params:{prompt:'still working'}},()=>waiting);
  result=await call('/local/gallery/delete','POST',{ids:[output.id],confirmationToken:preview.confirmationToken});
  assert.equal(result.removed,0);assert.equal(result.skipped,1);
  release({});await history.waitForIdle();
});

test('directory-only UUID images are indexed, links and unrelated files stay outside cleanup',async t=>{
  const {root,call}=fixture(t),dir=path.join(root,'task-files');fs.mkdirSync(dir);
  const id=randomUUID(),link=randomUUID(),junk=randomUUID();
  fs.writeFileSync(path.join(dir,id+'.png'),PNG);fs.utimesSync(path.join(dir,id+'.png'),new Date(0),new Date(0));
  fs.writeFileSync(path.join(root,'unrelated.png'),PNG);
  fs.symlinkSync(path.join(root,'unrelated.png'),path.join(dir,link+'.png'));
  fs.writeFileSync(path.join(dir,junk+'.png'),'not an image');
  fs.writeFileSync(path.join(dir,'holiday.png'),PNG);
  const list=await call('/local/gallery');
  assert.equal(list.total,1);assert.equal(list.items[0].id,id);assert.equal(list.items[0].orphan,true);
  assert.equal(list.items[0].provenance,'unknown');assert.equal(list.items[0].canDelete,true);
  assert.equal((await call('/local/task-files/'+id)).b64_json,PNG.toString('base64'));
  const preview=await call('/local/gallery/delete-preview','POST',{ids:[id]});
  const result=await call('/local/gallery/delete','POST',{ids:[id],confirmationToken:preview.confirmationToken});
  assert.equal(result.removedBytes,PNG.length);assert.ok(fs.existsSync(path.join(root,'unrelated.png')));
  assert.ok(fs.lstatSync(path.join(dir,link+'.png')).isSymbolicLink());
});

test('Python result provenance survives managed history deletion; unrecorded recent files are protected',async t=>{
  const {root,call}=fixture(t),taskId=randomUUID(),fileId=randomUUID(),recentId=randomUUID();
  fs.mkdirSync(path.join(root,'task-files'));fs.mkdirSync(path.join(root,'api-request-history'));
  fs.writeFileSync(path.join(root,'task-files',fileId+'.png'),PNG);
  fs.writeFileSync(path.join(root,'task-files',recentId+'.png'),PNG);
  const descriptor={id:fileId,mimeType:'image/png',size:PNG.length,role:'result'};
  fs.writeFileSync(path.join(root,'api-request-history',taskId+'.json'),JSON.stringify({id:taskId,type:'api_request',summary:'api image',status:'succeeded',params:{prompt:'API prompt',model:'gpt-image-2'},files:[descriptor],createdAt:new Date().toISOString()}));
  await call('/local/tasks/'+taskId,'DELETE');
  assert.equal((await call('/local/gallery/'+fileId)).item.prompt,'API prompt');
  const recent=(await call('/local/gallery/'+recentId)).item;
  assert.equal(recent.canDelete,false);assert.match(recent.deleteReason,/写入|等待/);
});

test('gallery avoids unchanged index rewrites and reports failed persistence on reads',async t=>{
  const {root,history,call}=fixture(t);await generated(history,{references:false});
  await call('/local/gallery');const index=path.join(root,'gallery-index.json');
  const before=fs.statSync(index);await call('/local/gallery');
  assert.equal(fs.statSync(index).mtimeMs,before.mtimeMs);assert.equal(fs.statSync(index).ino,before.ino);
  fs.unlinkSync(index);fs.mkdirSync(index);
  const id=randomUUID();fs.writeFileSync(path.join(root,'task-files',id+'.png'),PNG);
  // A read must still answer when the derived index cannot be written.
  const list=await call('/local/gallery');
  assert.match(list.persistenceWarning,/索引/);
  assert.ok(list.total>=1);
  assert.equal((await call('/local/task-files/'+id)).b64_json,PNG.toString('base64'));
});

test('a damaged index is preserved aside and rebuilt instead of blocking startup',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'c2a-gallery-corrupt-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const fileId=randomUUID();fs.mkdirSync(path.join(root,'task-files'));
  fs.writeFileSync(path.join(root,'task-files',fileId+'.png'),PNG);
  fs.writeFileSync(path.join(root,'gallery-index.json'),'{"version":1,"items":[{"broken"');
  // Constructing the history must survive derived-data damage.
  const history=new TaskHistory({root});
  const handler=createAdminHandler({baseUrl:'http://127.0.0.1:38650',secret:'test-gallery-secret',taskHistory:history});
  const list=await handler.execute({path:'/local/gallery'});
  assert.equal(list.total,1);assert.equal(list.items[0].id,fileId);
  assert.match(String(list.persistenceWarning),/索引/);
  const backups=fs.readdirSync(root).filter(name=>name.startsWith('gallery-index.json.corrupt-'));
  assert.equal(backups.length,1);
  assert.match(fs.readFileSync(path.join(root,backups[0]),'utf8'),/broken/);
  // The rebuilt index is written normally on the next change.
  const repaired=await handler.execute({path:'/local/gallery'});
  assert.ok(fs.lstatSync(path.join(root,'gallery-index.json')).isFile());
  assert.equal(repaired.total,1);
});

test('GIF and oversized output reuse is disabled with actionable reasons',async t=>{
  const {history,call}=fixture(t);
  const gif=await generated(history,{mimeType:'image/gif',data:Buffer.from('GIF89a12345678'),references:false});
  const large=await generated(history,{data:Buffer.concat([PNG,Buffer.alloc(12*1024*1024)]),references:false});
  const a=(await call('/local/gallery/'+gif.output.id)).item,b=(await call('/local/gallery/'+large.output.id)).item;
  assert.equal(a.canReuse,false);assert.match(a.reuseReason,/GIF/);
  assert.equal(b.canReuse,false);assert.match(b.reuseReason,/12/);
});

test('upstream originals are listed and removed through the management bridge',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'c2a-originals-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const calls=[];
  const files=[
    {path:'2026/12/04/a.png',date:'2026-12-04',size:1000},
    {path:'2026/12/04/b.png',date:'2026-12-04',size:2500},
  ];
  const fetcher=async(url,options={})=>{
    calls.push({url:String(url),method:options.method||'GET',body:options.body});
    if(String(url).endsWith('/api/images'))return Response.json({items:files.map(f=>({...f,url:'http://x/'+f.path}))});
    if(String(url).endsWith('/api/images/delete')){
      const body=JSON.parse(options.body);
      return Response.json({removed:body.paths.length});
    }
    return Response.json({error:'unexpected'},{status:500});
  };
  const history=new TaskHistory({root});
  const handler=createAdminHandler({baseUrl:'http://127.0.0.1:38650',secret:'originals-secret',taskHistory:history,fetcher});
  const listed=await handler.execute({path:'/local/upstream-images'});
  assert.equal(listed.total,2);assert.equal(listed.bytes,3500);
  assert.ok(!JSON.stringify(listed).includes('originals-secret'));
  await assert.rejects(handler.execute({path:'/local/upstream-images/delete',method:'POST',body:{all:false,paths:[]}}),e=>/请选择/.test(e.message));
  const removed=await handler.execute({path:'/local/upstream-images/delete',method:'POST',body:{all:true}});
  assert.deepEqual(removed,{removed:2,bytes:3500,scope:'upstream-images'});
  const deleteCall=calls.find(c=>c.url.endsWith('/api/images/delete'));
  assert.equal(deleteCall.method,'POST');
  assert.deepEqual(JSON.parse(deleteCall.body).paths,['2026/12/04/a.png','2026/12/04/b.png']);
});

test('cleaned entries leave the list while externally missing files stay visible',async t=>{
  const {root,history,call}=fixture(t);
  const one=await generated(history,{references:false});
  const two=await generated(history,{references:false});
  assert.equal((await call('/local/gallery')).total,2);
  const preview=await call('/local/gallery/delete-preview','POST',{ids:[one.output.id]});
  await call('/local/gallery/delete','POST',{ids:[one.output.id],confirmationToken:preview.confirmationToken});
  const after=await call('/local/gallery');
  assert.equal(after.total,1);
  assert.equal(after.items[0].id,two.output.id);
  assert.equal(after.storage.missingCount,0,'a cleaned file is not reported as missing');
  assert.equal((await call('/local/gallery/'+one.output.id)).item.availability,'deleted');
  // A file removed outside the app stays listed so the card can explain and recover.
  fs.unlinkSync(path.join(root,'task-files',two.output.id+'.png'));
  const missing=await call('/local/gallery');
  assert.equal(missing.total,1);
  assert.equal(missing.items[0].availability,'missing');
});

test('gallery filters builds by how they were generated',async t=>{
  const {history,call}=fixture(t);
  await generated(history,{references:false});
  const apiId=randomUUID();
  const params={prompt:'接口生成的图',model:'gpt-image-2'};
  fs.writeFileSync(path.join(history.root,'task-files',apiId+'.png'),PNG);
  fs.mkdirSync(path.join(history.root,'api-request-history'),{recursive:true});
  fs.writeFileSync(path.join(history.root,'api-request-history',apiId+'.json'),JSON.stringify({
    id:apiId,type:'api_request',summary:'接口请求',status:'succeeded',createdAt:new Date().toISOString(),
    params:{method:'POST',path:'/v1/images/generations',...params},
    files:[{id:apiId,mimeType:'image/png',size:PNG.length,role:'result'}],
  }));
  const all=await call('/local/gallery');
  assert.equal(all.total,2);
  const api=await call('/local/gallery?source=api');
  assert.equal(api.total,1);assert.equal(api.items[0].id,apiId);
  assert.equal(api.items[0].taskType,'api_request');
  const managed=await call('/local/gallery?source=image');
  assert.equal(managed.total,1);assert.notEqual(managed.items[0].id,apiId);
  await assert.rejects(call('/local/gallery?source=other'),e=>e.status===400);
});
