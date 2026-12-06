/** Shared managed-image validation; filenames never come from browser paths. */
export const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MIME_EXT=new Map([['image/png','.png'],['image/jpeg','.jpg'],['image/webp','.webp'],['image/gif','.gif']]);
export const MAX_FILE_BYTES=32*1024*1024;
export function matchesImage(data,mime){
  if(mime==='image/png')return data.length>=8&&data.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  if(mime==='image/jpeg')return data.length>=3&&data[0]===255&&data[1]===216&&data[2]===255;
  if(mime==='image/gif')return data.length>=13&&['GIF87a','GIF89a'].includes(data.subarray(0,6).toString('ascii'));
  return mime==='image/webp'&&data.length>=12&&data.subarray(0,4).toString('ascii')==='RIFF'&&data.subarray(8,12).toString('ascii')==='WEBP';
}
