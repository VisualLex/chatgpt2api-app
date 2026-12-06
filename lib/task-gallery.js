/** Persistent provenance and two-step cleanup of the managed task-files directory. */
import fs from 'node:fs';
import path from 'node:path';
import {randomBytes} from 'node:crypto';
import {UUID,MIME_EXT,MAX_FILE_BYTES,matchesImage} from './task-image-file.js';

const ACTIVE=new Set(['queued','running']);
const ROLES=['input','result','unknown','all'];
const SCOPE_NOTE='仅清理任务图片副本；保留输入参考图、任务记录、提示词与参考关系，上游 images 原件不受影响。删除字节为成功移除文件的逻辑大小，实际磁盘释放量由文件系统决定。';
const WRITE_WINDOW_MS=60*1000;
const PARAMS=['prompt','model','resolution','size','quality','frame_count','frame_duration_ms','output_format'];
const fault=(message,status=400)=>Object.assign(new Error(message),{status});
const clone=value=>JSON.parse(JSON.stringify(value));
const identity=stat=>[stat.dev,stat.ino,stat.size,stat.mtimeMs,stat.ctimeMs,stat.nlink].join(':');
const validId=id=>typeof id==='string'&&UUID.test(id);
function descriptor(file){
  if(!file||!validId(file.id)||!MIME_EXT.has(file.mimeType)||!['input','result','unknown'].includes(file.role)||!Number.isInteger(file.size)||file.size<1||file.size>MAX_FILE_BYTES)return null;
  return {id:file.id,mimeType:file.mimeType,size:file.size,role:file.role};
}
function params(value){
  const result={};
  for(const key of PARAMS){const v=value?.[key];if(typeof v==='string')result[key]=v.slice(0,key==='prompt'?12000:100);else if(typeof v==='number'&&Number.isFinite(v))result[key]=v;}
  return result;
}
function source(task){
  // Reloaded sources keep references on the source itself, not inside filtered params.
  const references=Array.isArray(task.params?.referenceFiles)?task.params.referenceFiles:Array.isArray(task.referenceFiles)?task.referenceFiles:[];
  return {id:task.id,type:String(task.type).slice(0,64),status:String(task.status).slice(0,32),createdAt:task.createdAt,params:params(task.params),referenceFiles:references.map(descriptor).filter(Boolean).slice(0,4)};
}
function fsyncDirectory(directory){
  try{const fd=fs.openSync(directory,fs.constants.O_RDONLY);try{fs.fsyncSync(fd)}finally{fs.closeSync(fd)}}catch{}
}

export class TaskGallery {
  constructor(history){
    this.history=history;this.filename=history.root?path.join(history.root,'gallery-index.json'):null;
    this.entries=new Map();this.confirmations=new Map();this.saved='';this.loadWarning='';
    this._load();
  }
  _load(){
    if(!this.filename)return;
    let fd;
    try{
      const info=fs.lstatSync(this.filename);
      if(!info.isFile()||info.isSymbolicLink()||info.size>64*1024*1024)throw Error('invalid index');
      fd=fs.openSync(this.filename,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));
      if(identity(fs.fstatSync(fd))!==identity(info))throw Error('changed index');
      const parsed=JSON.parse(fs.readFileSync(fd,'utf8'));
      if(parsed?.version!==1||!Array.isArray(parsed.items))throw Error('invalid index');
      for(const value of parsed.items){
        const file=descriptor({...value,size:value.declaredSize});
        if(!file||!Array.isArray(value.sources)||value.sources.length>10000)throw Error('invalid entry');
        const sources=value.sources.map(task=>{if(!validId(task?.id)||!Number.isFinite(Date.parse(task.createdAt)))throw Error('invalid source');return source(task)});
        this.entries.set(file.id,{...file,declaredSize:file.size,size:0,name:file.id+MIME_EXT.get(file.mimeType),createdAt:Number.isFinite(Date.parse(value.createdAt))?value.createdAt:new Date(0).toISOString(),sources,availability:['available','missing','unsafe','deleted'].includes(value.availability)?value.availability:'missing',deletedAt:typeof value.deletedAt==='string'?value.deletedAt:null});
        this.entries.get(file.id).size=Number.isInteger(value.size)&&value.size>=0&&value.size<=MAX_FILE_BYTES?value.size:0;
      }
      this.saved=JSON.stringify({version:1,items:[...this.entries.values()]});
    }catch(error){
      // The index is derived data: a damaged file must not take the whole service
      // down. Keep the original bytes for diagnosis and rebuild from history.
      if(error.code!=='ENOENT'){
        this.loadWarning='图廊索引无法读取，已保留原文件并重建：'+error.message;
        try{fs.renameSync(this.filename,this.filename+'.corrupt-'+Date.now())}catch{}
        this.entries.clear();this.saved='';
      }
    }finally{if(fd!==undefined)fs.closeSync(fd)}
  }
  _persist(){
    const document=JSON.stringify({version:1,items:[...this.entries.values()]});
    if(document===this.saved)return;
    if(this.filename){
      let temporary;
      try{
        try{const info=fs.lstatSync(this.filename);if(info.isSymbolicLink()||!info.isFile())throw Error('invalid index')}catch(error){if(error.code!=='ENOENT')throw error}
        temporary=this.filename+'.'+randomBytes(8).toString('hex')+'.tmp';
        const fd=fs.openSync(temporary,fs.constants.O_WRONLY|fs.constants.O_CREAT|fs.constants.O_EXCL,0o600);
        try{fs.writeFileSync(fd,document);fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
        fs.renameSync(temporary,this.filename);fsyncDirectory(path.dirname(this.filename));
      }catch{throw fault('图廊索引保存失败，请检查目录权限与磁盘空间',500)}finally{if(temporary)try{fs.unlinkSync(temporary)}catch{}}
    }
    this.saved=document;
  }
  _remember(file,task=null){
    const safe=descriptor(file);if(!safe)return;
    let entry=this.entries.get(safe.id);
    if(!entry){entry={...safe,declaredSize:safe.size,size:0,name:safe.id+MIME_EXT.get(safe.mimeType),createdAt:task?.createdAt||new Date(0).toISOString(),sources:[],availability:'missing',deletedAt:null};this.entries.set(safe.id,entry);}
    if(entry.role==='unknown'&&safe.role!=='unknown'){entry.role=safe.role;entry.declaredSize=safe.size;}
    if(task){
      const value=source(task),index=entry.sources.findIndex(item=>item.id===task.id);
      if(index===-1)entry.sources.push(value);else entry.sources[index]=value;
      if(entry.createdAt===new Date(0).toISOString())entry.createdAt=task.createdAt;
    }
  }
  rememberTasks(tasks){
    for(const task of tasks)for(const file of task.files||[])this._remember(file,task);
    this._persist();
  }
  _directory(){
    const directory=this.history.filesDir;if(!directory)return null;
    try{
      const stat=fs.lstatSync(directory);
      if(!stat.isDirectory()||stat.isSymbolicLink())throw Error('unsafe directory');
      const actual=fs.realpathSync(directory),root=fs.realpathSync(this.history.root);
      if(path.dirname(actual)!==root)throw Error('escaped directory');
      return {path:actual,identity:stat.dev+':'+stat.ino};
    }catch(error){if(error.code==='ENOENT')return null;throw fault('任务图片目录无效或不可读取',500)}
  }
  _inspect(entry,{read=false}={}){
    if(!this.history.filesDir){
      const data=this.history.memoryFiles.get(entry.id);
      if(!data)return {availability:entry.deletedAt?'deleted':'missing',size:0,key:null};
      if(data.length!==entry.declaredSize||!matchesImage(data,entry.mimeType))return {availability:'unsafe',size:data.length,key:null};
      return {availability:'available',size:data.length,key:entry.id+':'+data.toString('base64'),nlink:1,mtime:0,...(read?{data:Buffer.from(data)}:{})};
    }
    let fd;
    try{
      const dir=this._directory();if(!dir)return {availability:entry.deletedAt?'deleted':'missing',size:0,key:null};
      const filename=path.join(dir.path,entry.name),stat=fs.lstatSync(filename);
      if(stat.isSymbolicLink()||!stat.isFile()||stat.size<1||stat.size>MAX_FILE_BYTES)return {availability:'unsafe',size:0,key:null};
      fd=fs.openSync(filename,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));
      const opened=fs.fstatSync(fd);
      if(identity(opened)!==identity(stat))throw Error('changed file');
      const header=Buffer.alloc(16),length=fs.readSync(fd,header,0,16,0);
      if(!matchesImage(header.subarray(0,length),entry.mimeType)||entry.role!=='unknown'&&stat.size!==entry.declaredSize)return {availability:'unsafe',size:stat.size,key:null};
      const data=read?fs.readFileSync(fd):null;
      if(identity(fs.fstatSync(fd))!==identity(opened))throw Error('changed file');
      return {availability:'available',size:stat.size,key:dir.identity+':'+identity(stat),filename,nlink:stat.nlink,mtime:stat.mtimeMs,...(read?{data}:{})};
    }catch(error){return {availability:error.code==='ENOENT'?(entry.deletedAt?'deleted':'missing'):'unsafe',size:0,key:null};}finally{if(fd!==undefined)fs.closeSync(fd)}
  }
  _observe(){
    const tasks=[...this.history.tasks.values(),...this.history._apiTasks()];
    for(const file of this.history.files.values())this._remember(file);
    for(const task of tasks)for(const file of task.files||[])this._remember(file,task);
    const dir=this._directory();
    if(dir){
      const extMime=new Map([...MIME_EXT].map(([mime,extension])=>[extension,mime]));
      for(const name of fs.readdirSync(dir.path)){
        const ext=path.extname(name),id=name.slice(0,-ext.length),mimeType=extMime.get(ext);
        if(!mimeType||!validId(id)||this.entries.has(id))continue;
        const candidate={id,mimeType,size:1,declaredSize:1,role:'unknown',name,deletedAt:null};
        const observed=this._inspect(candidate);
        if(observed.availability!=='available')continue;
        this._remember({...candidate,size:observed.size});
        this.entries.get(id).createdAt=new Date(observed.mtime).toISOString();
      }
    }
    const observations=new Map();
    for(const entry of this.entries.values()){
      const observed=this._inspect(entry);observations.set(entry.id,observed);
      entry.availability=observed.availability;entry.size=observed.size;
      if(observed.availability==='available')entry.deletedAt=null;
    }
    const liveIds=new Set(tasks.map(task=>task.id));
    const sharedIds=new Set();
    for(const task of tasks)for(const file of task.params?.referenceFiles||[]){
      const id=typeof file==='string'?file:file?.id;if(validId(id))sharedIds.add(id);
    }
    return {
      tasks,observations,liveIds,sharedIds,
      active:tasks.some(task=>ACTIVE.has(task.status)&&(['image','gif','api_request'].includes(task.type)||task.files?.length)),
    };
  }
  _refresh(){
    const context=this._observe();
    // Reads stay available when the index cannot be saved; writes surface it.
    try{this._persist();context.persistenceWarning=''}catch(error){context.persistenceWarning=error.message}
    if(this.loadWarning&&!context.persistenceWarning)context.persistenceWarning=this.loadWarning;
    return context;
  }
  refresh(){
    const context=this._refresh();
    return {tasks:context.tasks,observations:context.observations,persistenceWarning:context.persistenceWarning};
  }
  _item(entry,context){
    const observed=context.observations.get(entry.id);
    const owner=entry.sources.at(-1),task=owner&&(context.tasks.find(current=>current.id===owner.id)||owner);
    const shared=context.sharedIds.has(entry.id);
    let deleteReason='';
    if(entry.role==='input')deleteReason='输入参考图保留，清理仅作用于结果图片';
    else if(observed.availability!=='available')deleteReason=observed.availability==='unsafe'?'文件状态异常，已保留':'文件已缺失或清理';
    else if(context.active)deleteReason='有图片或 API 任务正在执行，请结束后再清理';
    else if(shared)deleteReason='其他任务仍引用此图片，已保留';
    else if(observed.nlink!==1)deleteReason='文件存在共享硬链接，已保留';
    // Only unrecorded files can be caught mid-write: a registered result is fully
    // written before it enters history, so it needs no artificial cool-down.
    else if(entry.role==='unknown'&&Date.now()-observed.mtime<WRITE_WINDOW_MS)deleteReason='文件可能仍在写入，请等待至少 60 秒后刷新';
    let reuseReason='';
    if(observed.availability!=='available')reuseReason='图片文件已缺失或异常';
    else if(entry.mimeType==='image/gif')reuseReason='GIF 暂不支持作为图片参考';
    else if(observed.size>12*1024*1024)reuseReason='参考图上限为 12MB，请先缩小图片';
    const referenceFiles=(owner?.referenceFiles||[]).map(file=>{
      const state=context.observations.get(file.id);return {...file,name:file.id+MIME_EXT.get(file.mimeType),availability:state?.availability||'missing',size:state?.size||0};
    });
    return {id:entry.id,name:entry.name,mimeType:entry.mimeType,size:observed.size,role:entry.role,createdAt:entry.createdAt,taskId:owner?.id||null,taskType:owner?.type||null,status:task?.status||null,prompt:owner?.params?.prompt||'',params:owner?.params||{},referenceFiles,availability:observed.availability,orphan:!entry.sources.some(value=>context.liveIds.has(value.id)),provenance:owner?'recorded':'unknown',canDelete:!deleteReason,deleteReason,canReuse:!reuseReason,reuseReason,deletedAt:entry.deletedAt};
  }
  list({page=1,pageSize=24,role,source}={}){
    page=Number(page);pageSize=Number(pageSize);
    if(!Number.isInteger(page)||page<1||!Number.isInteger(pageSize)||pageSize<1||pageSize>100)throw fault('图廊分页参数无效');
    const wanted=role===undefined||role===null||role===''?'default':String(role);
    if(!ROLES.includes(wanted)&&wanted!=='default')throw fault('图廊筛选参数无效');
    const origin=source===undefined||source===null||source===''?'all':String(source);
    if(!['all','image','api'].includes(origin))throw fault('图廊来源筛选参数无效');
    const context=this._refresh(),all=[...this.entries.values()].map(entry=>this._item(entry,context));
    const visible=all.filter(item=>{
      // Cleaned entries are gone for good; externally missing files stay visible
      // so the card can explain itself and recover if the file comes back.
      if(item.availability==='deleted')return false;
      if(origin==='api'&&item.taskType!=='api_request')return false;
      if(origin==='image'&&item.taskType==='api_request')return false;
      if(wanted==='all')return true;
      if(wanted==='default')return item.role!=='input';
      return item.role===wanted;
    });
    visible.sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt)||a.id.localeCompare(b.id));
    const pageCount=Math.max(1,Math.ceil(visible.length/pageSize));page=Math.min(page,pageCount);
    const present=all.filter(item=>item.availability!=='deleted');
    return clone({items:visible.slice((page-1)*pageSize,page*pageSize),total:visible.length,page,pageSize,pageCount,scope:'task-files',scopeNote:SCOPE_NOTE,storage:{managedBytes:present.reduce((sum,item)=>sum+(item.availability==='available'?item.size:0),0),fileCount:present.filter(item=>item.availability==='available').length,missingCount:present.filter(item=>item.availability==='missing').length},...(context.persistenceWarning?{persistenceWarning:context.persistenceWarning}:{})});
  }
  detail(id){
    if(!validId(id))throw fault('图片编号无效');const context=this._refresh(),entry=this.entries.get(id);
    if(!entry)throw fault('图廊图片不存在',404);
    return clone({item:{...this._item(entry,context),tasks:entry.sources.map(task=>({...task,available:context.liveIds.has(task.id)}))},scope:'task-files',scopeNote:SCOPE_NOTE,...(context.persistenceWarning?{persistenceWarning:context.persistenceWarning}:{})});
  }
  has(id){return validId(id)&&this.entries.has(id)}
  file(id){
    if(!validId(id))throw fault('图片编号无效');
    this.refresh();const entry=this.entries.get(id);if(!entry)throw fault('任务文件不存在',404);
    const observed=this._inspect(entry,{read:true});
    if(observed.availability!=='available')throw fault('任务结果文件不存在或已损坏',404);
    return {id,mimeType:entry.mimeType,size:observed.size,role:entry.role,data:observed.data};
  }
  _ids(value){
    if(!Array.isArray(value)||!value.length||value.length>100||value.some(id=>!validId(id))||new Set(value).size!==value.length)throw fault('请选择 1–100 个不同的有效图片编号');
    return [...value].sort();
  }
  preview({ids}={}){
    ids=this._ids(ids);const context=this._refresh(),now=Date.now();
    for(const [token,value] of this.confirmations)if(value.expiresAt<=now)this.confirmations.delete(token);
    while(this.confirmations.size>=100)this.confirmations.delete(this.confirmations.keys().next().value);
    const files=ids.map(id=>{const entry=this.entries.get(id);if(!entry)throw fault('部分图廊图片已移除，请刷新',404);return this._item(entry,context)});
    const confirmationToken=randomBytes(32).toString('hex'),expiresAt=now+5*60*1000;
    this.confirmations.set(confirmationToken,{ids,expiresAt,files:files.map(item=>({id:item.id,canDelete:item.canDelete,key:context.observations.get(item.id).key}))});
    return clone({confirmationToken,expiresAt:new Date(expiresAt).toISOString(),files,estimatedBytes:files.reduce((sum,item)=>sum+(item.canDelete?item.size:0),0),scope:'task-files',scopeNote:SCOPE_NOTE});
  }
  delete({ids,confirmationToken}={}){
    ids=this._ids(ids);const confirmation=this.confirmations.get(confirmationToken);
    if(!confirmation||confirmation.expiresAt<=Date.now()||JSON.stringify(ids)!==JSON.stringify(confirmation.ids))throw fault('清理确认已失效或选择已变化，请重新预览',409);
    this.confirmations.delete(confirmationToken);
    // One index refresh for the whole batch; each file still re-checks its own identity.
    const context=this._refresh(),results=[];
    for(const approved of confirmation.files){
      const entry=this.entries.get(approved.id),observed=entry&&this._inspect(entry),item=entry&&this._item(entry,context);
      if(!entry||['missing','deleted'].includes(observed.availability)){results.push({id:approved.id,status:'alreadyMissing',bytes:0});continue;}
      if(!approved.canDelete||!item.canDelete||observed.key!==approved.key){results.push({id:approved.id,status:'skipped',bytes:0,reason:item.deleteReason||'文件已变化或未在预览中获准清理，请重新预览'});continue;}
      try{
        if(this.history.filesDir)fs.unlinkSync(observed.filename);else this.history.memoryFiles.delete(approved.id);
        entry.deletedAt=new Date().toISOString();entry.availability='deleted';entry.size=0;
        results.push({id:approved.id,status:'removed',bytes:observed.size});
      }catch(error){results.push({id:approved.id,status:error.code==='ENOENT'?'alreadyMissing':'failed',bytes:0,reason:error.code==='ENOENT'?'文件已缺失':'文件清理失败，请检查权限与占用'});}
    }
    let persistenceError='';try{this._persist()}catch(error){persistenceError=error.message}
    return {removed:results.filter(r=>r.status==='removed').length,removedBytes:results.reduce((sum,r)=>sum+r.bytes,0),alreadyMissing:results.filter(r=>r.status==='alreadyMissing').length,skipped:results.filter(r=>r.status==='skipped').length,failed:results.filter(r=>r.status==='failed').length,results,scope:'task-files',scopeNote:SCOPE_NOTE,...(persistenceError?{persistenceError}:{})};
  }
}
