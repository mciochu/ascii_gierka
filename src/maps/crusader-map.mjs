// PKWARE DCL decoder: altered JavaScript implementation based on blast.c,
// Copyright (C) 2003, 2012, 2013 Mark Adler. See BLAST-LICENSE.txt.
// Directory format reference: https://github.com/sourcehold/sourcehold-maps/wiki/Map-sections-overview
const MAX_FILE = 64 * 1024 * 1024;
const MAX_DECODE = 128 * 1024 * 1024;
const literalTable = [11,124,8,7,28,7,188,13,76,4,10,8,12,10,12,10,8,23,8,9,7,6,7,8,7,6,55,8,23,24,12,11,7,9,11,12,6,7,22,5,7,24,6,11,9,6,7,22,7,11,38,7,9,8,25,11,8,11,9,12,8,12,5,38,5,38,5,11,7,5,6,21,6,10,53,8,7,24,10,27,44,253,253,253,252,252,252,13,12,45,12,45,12,61,12,45,44,173];
function huffman(runs) {
  const lengths=runs.flatMap(n=>Array((n>>4)+1).fill(n&15));
  return Array.from({length:14},(_,len)=>lengths.flatMap((v,i)=>v===len?[i]:[]));
}
const tables=[huffman(literalTable),huffman([2,35,36,53,38,23]),huffman([2,20,53,230,247,151,248])];
const bases=[3,2,4,5,6,7,8,9,10,12,16,24,40,72,136,264];
const extras=[0,0,0,0,0,0,0,0,1,2,3,4,5,6,7,8];
export function explodeDcl(input,expected) {
  if(!Number.isInteger(expected)||expected<0||expected>MAX_DECODE)throw Error('Invalid decompressed size');
  let pos=0,buf=0,available=0,written=0;
  const bits=n=>{while(available<n){if(pos>=input.length)throw Error('Truncated DCL stream');buf|=input[pos++]<<available;available+=8;}const v=buf&((1<<n)-1);buf>>>=n;available-=n;return v;};
  const decode=table=>{let code=0,first=0;for(let len=1;len<=13;len++){code=code*2+(bits(1)^1);const symbols=table[len];if(code>=first&&code-first<symbols.length)return symbols[code-first];first=(first+symbols.length)*2;}throw Error('Invalid DCL symbol');};
  const coded=bits(8),dict=bits(8);
  if(coded>1||dict<4||dict>6)throw Error('Invalid DCL header');
  const out=new Uint8Array(expected);
  while(true){
    if(bits(1)){
      const symbol=decode(tables[1]),length=bases[symbol]+bits(extras[symbol]);
      if(length===519)break;
      const n=length===2?2:dict,distance=(decode(tables[2])<<n)+bits(n)+1;
      if(distance>written||written+length>expected)throw Error('Invalid DCL back-reference');
      for(let j=0;j<length;j++){out[written]=out[written-distance];written++;}
    }else{
      if(written>=expected)throw Error('DCL output exceeds declared length');
      out[written++]=coded?decode(tables[0]):bits(8);
    }
  }
  // PKWARE encoders may flush an additional zero byte when the end marker
  // ends exactly at a byte boundary. Do not accept arbitrary trailing data.
  const padded=available===0&&pos+1===input.length&&input[pos]===0;
  if(written!==expected||(pos!==input.length&&!padded))throw Error('DCL length mismatch');
  return out;
}
const crcTable=Uint32Array.from({length:256},(_,i)=>{let c=i;for(let j=0;j<8;j++)c=(c>>>1)^((c&1)?0xedb88320:0);return c>>>0;});
export function crc32(bytes){let c=0xffffffff;for(const b of bytes)c=(c>>>8)^crcTable[(c^b)&255];return (c^0xffffffff)>>>0;}
export function parseCrusaderMap(input){
  const source=input instanceof ArrayBuffer?new Uint8Array(input):
    ArrayBuffer.isView(input)?new Uint8Array(input.buffer,input.byteOffset,input.byteLength):null;
  if(!source||source.length<2040||source.length>MAX_FILE)throw Error('Invalid map file length or type');
  // Snapshot caller-owned memory so edits cannot invalidate a parsed map.
  const bytes=source.slice();
  const view=new DataView(bytes.buffer);
  const u32=p=>{
    if(!Number.isInteger(p)||p<0||p+4>bytes.length)throw Error('Truncated map header or directory');
    return view.getUint32(p,true);
  };
  if(u32(0)!==0xffffffff)throw Error('Unsupported map signature');
  function limit(p,n){
    if(!Number.isInteger(n)||n<0||p<0||p+n>bytes.length)throw Error('Truncated map header or section');
    return p+n;
  }
  let total=0;
  function account(n){total+=n;if(total>MAX_DECODE)throw Error('Map expanded size exceeds limit');}
  function decodeBlock(p,n,label){
    if(n<12)throw Error('Invalid '+label+' length');
    limit(p,n);
    const expanded=u32(p),compressed=u32(p+4);
    if(compressed+12!==n)throw Error('Invalid '+label+' compressed size');
    account(expanded);
    const decoded=explodeDcl(bytes.subarray(p+12,p+n),expanded);
    if(crc32(decoded)!==u32(p+8))throw Error('CRC mismatch in '+label);
    return decoded;
  }
  // Follow the documented structure instead of searching for a magic-looking
  // directory inside arbitrary bytes. Header blocks are verified on import.
  const previewSize=u32(4),preview=decodeBlock(8,previewSize,'preview');
  let p=limit(8,previewSize);
  const descriptionSize=u32(p),descriptionEnd=limit(p+4,descriptionSize);
  if(descriptionSize<20)throw Error('Invalid description size');
  const useStringTable=u32(p+4),stringTableIndex=u32(p+8);
  const description=decodeBlock(p+12,descriptionSize-8,'description');
  p=descriptionEnd;
  const headerParts=[];
  for(let i=0;i<4;i++){const size=u32(p),end=limit(p+4,size);headerParts.push(bytes.slice(p+4,end));p=end;}
  const ud=bytes.slice(p,limit(p,4));p+=4;
  const offset=p,size=u32(offset);
  if(size!==2036&&size!==3036)throw Error('Unsupported map directory layout');
  const payloadStart=limit(offset,size),payload=u32(offset+4),count=u32(offset+8),slots=(size-36)/20;
  const directoryVersion=u32(offset+12);
  if((directoryVersion>=161?150:100)!==slots)throw Error('Directory version/layout mismatch');
  if(count<1||count>slots||payloadStart+payload!==bytes.length)throw Error('Invalid directory count or payload length');
  const at=(column,i)=>u32(offset+32+4*(column*slots+i));
  const sections=[],ids=new Set();let end=0;
  for(let i=0;i<count;i++){
    const expanded=at(0,i),length=at(1,i),id=at(2,i),compressed=at(3,i),start=at(4,i);
    if(!id||ids.has(id)||compressed>1||start!==end||start+length>payload||(!compressed&&length!==expanded)||(compressed&&length<12))throw Error('Invalid map section directory entry '+i);
    if(compressed&&(u32(payloadStart+start)!==expanded||u32(payloadStart+start+4)+12!==length))throw Error('Invalid compressed section header '+id);
    account(expanded);ids.add(id);end=start+length;
    sections.push(Object.freeze({id,expanded,length,compressed:!!compressed,offset:payloadStart+start}));
  }
  if(end!==payload||!ids.has(1050))throw Error('Incomplete map directory or missing map size');
  Object.freeze(sections);
  const byId=new Map(sections.map(s=>[s.id,s]));
  function readSection(id){
    const s=byId.get(id);if(!s)throw Error('Missing map section '+id);
    const raw=bytes.subarray(s.offset,s.offset+s.length);
    if(!s.compressed)return raw.slice();
    const decoded=explodeDcl(raw.subarray(12),s.expanded);
    if(crc32(decoded)!==u32(s.offset+8))throw Error('CRC mismatch in section '+id);
    return decoded;
  }
  const sizeBytes=readSection(1050);if(sizeBytes.length!==4)throw Error('Invalid map size section');
  const mapSize=new DataView(sizeBytes.buffer,sizeBytes.byteOffset,sizeBytes.byteLength).getUint32(0,true);
  if(![160,200,300,400].includes(mapSize))throw Error('Unsupported classic map size '+mapSize);
  return Object.freeze({mapSize,directoryOffset:offset,directoryVersion,sections,
    expandedBytes:total-preview.length-description.length,headerExpandedBytes:preview.length+description.length,
    useStringTable,stringTableIndex,readSection,
    readPreview:()=>preview.slice(),readDescription:()=>description.slice(),
    readHeaderPart:i=>{if(!Number.isInteger(i)||i<1||i>4)throw Error('Invalid header part index');return headerParts[i-1].slice();},
    readHeaderUD:()=>ud.slice(),originalBytes:()=>bytes.slice(),headerBytes:()=>bytes.slice(0,offset),
    validateAll(){for(const s of sections)readSection(s.id);return sections.length;}});
}
