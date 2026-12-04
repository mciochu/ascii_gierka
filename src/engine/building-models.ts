import {stockpileBaySize} from "./storage-layout.ts";
/** Original, footprint-relative architectural models. No source sprites or simulation rules. */
import {TILE_WIDTH,TILE_HEIGHT} from "./grid.ts";
import type {BuildingGeometrySpec,BuildingSurface,BuildingSurfaceKind,Point3D} from "./building-geometry.ts";

const S=0xb9a17c, W=0x8d6743, R=0x8b513a, T=0xbda16b, E=0x69543e, D=0x382d24, G=0x68834c, M=0x82919a, A=0xceae72;
const types=["watchtower","towers","tower-defense","tower-square","tower-round","barracks","mercenary-post","mercenary-camp","engineer-guild","diggers-guild","stables","armory","dog-kennel","tar-pit","wolf-pit","braizer","oil-cauldron","stairs","stockpile","woodcutter","quarry","ox-tether","iron-mine","pitch-worker","market","granary","hunter","apple-orchard","dairy-farm","wheat-farm","hop-farm","hovel","chapel","church","cathedral","apothecary","well","water-pot","good","bad","good-things","bad-things","bowyer","poleturner","blacksmith","tanner","armourer","mill","bakery","brewery","inn","wall-high","wall-low","crenellations","gate-small","gate-large","bridge","drawbridge","moat","moat-plan"] as const;
export const ARCHITECTURAL_TYPES:readonly string[]=Object.freeze([...types]);
/** Only declared traversable decks enter the spatial navigation registry. */
export const NAVIGABLE_ARCHITECTURAL_TYPES:ReadonlySet<string>=new Set(["watchtower","towers","tower-defense","tower-square","tower-round","wall-high","wall-low","gate-small","gate-large"]);
const known=new Set<string>(types);
const cache=new Map<string,BuildingGeometrySpec>();
const shade=(c:number,n:number)=>[16,8,0].reduce((v,s)=>v|(Math.max(0,Math.min(255,((c>>s)&255)+n))<<s),0);

export function crenellationVisualVariant(col:number,row:number,occupiedCells:ReadonlySet<string>):number{
 const horizontal=occupiedCells.has(`${col-1},${row}`)||occupiedCells.has(`${col+1},${row}`);
 const vertical=occupiedCells.has(`${col},${row-1}`)||occupiedCells.has(`${col},${row+1}`);
 const shape=horizontal&&vertical?3:horizontal?1:vertical?2:0;
 return shape*2+((col+row)&1);
}

export function architecturalGeometry(raw:string,cols:number,rows:number,open=false,crenellated=false,variant=0):BuildingGeometrySpec|undefined{
 const type=raw.replace(/-module$/,"");
 if(!known.has(type)||!Number.isFinite(cols)||!Number.isFinite(rows)||cols<=0||rows<=0)return;
 const key=type+":"+cols+":"+rows+":"+open+":"+crenellated+":"+variant,old=cache.get(key);if(old)return old;
 const width=cols*TILE_WIDTH,depth=rows*TILE_HEIGHT,u=Math.min(width,depth),surfaces:BuildingSurface[]=[];
 let height=0,deck:number|undefined,front=false,parapetAnchor:Point3D|undefined;
 // Navigation is opt-in. A decorative roof is not automatically a floor.
 let floor:((x:number,y:number)=>boolean)|undefined;
 const rectangle=(l:number,t:number,r:number,b:number)=>(x:number,y:number)=>x>=l&&x<=r&&y>=t&&y<=b;
 const p=(x:number,y:number,z:number):Point3D=>({x:(x-.5)*width,y:(y-.5)*depth,z});
 const poly=(kind:BuildingSurfaceKind,points:readonly (readonly [number,number,number])[],fill:number,topDown=false,stroke=E,line=.55,normal?:{x:number;y:number})=>{
   const vertices=points.map(([x,y,z])=>p(x,y,z));height=Math.max(height,...vertices.map(v=>v.z));
   surfaces.push({kind:parapetAnchor?"parapet":kind,vertices,fill,stroke,width:line,topDown,foreground:front,normal,parapetAnchor});
 };
 const top=(x:number,y:number,X:number,Y:number,z:number,c:number,kind:BuildingSurfaceKind="detail")=>poly(kind,[[x,y,z],[X,y,z],[X,Y,z],[x,Y,z]],c,true);
 const fy=(x:number,X:number,y:number,z:number,Z:number,c:number,kind:BuildingSurfaceKind="wall",sign=0)=>poly(kind,[[x,y,z],[X,y,z],[X,y,Z],[x,y,Z]],c,false,E,.55,sign?{x:0,y:sign}:undefined);
 const fx=(y:number,Y:number,x:number,z:number,Z:number,c:number,kind:BuildingSurfaceKind="wall",sign=0)=>poly(kind,[[x,y,z],[x,Y,z],[x,Y,Z],[x,y,Z]],c,false,E,.55,sign?{x:sign,y:0}:undefined);
 const box=(x:number,y:number,X:number,Y:number,z:number,Z:number,c:number,roof=shade(c,22))=>{
   fy(x,X,Y,z,Z,c,"wall",1);fy(x,X,y,z,Z,c,"wall",-1);fx(y,Y,X,z,Z,shade(c,-24),"wall",1);fx(y,Y,x,z,Z,shade(c,-24),"wall",-1);top(x,y,X,Y,Z,roof,"roof");
 };
 const coping=(x:number,y:number,X:number,Y:number,z:number,Z:number,c:number)=>{parapetAnchor=p((x+X)/2,(y+Y)/2,z);box(x,y,X,Y,z,Z,c);parapetAnchor=undefined;};
 const door=(x:number,X:number,y:number,h:number,z=0)=>poly("door",[[x,y,z],[X,y,z],[X,y,z+h*.75],[(x+X)/2,y,z+h],[x,y,z+h*.75]],D,false,E,.55,{x:0,y:1});
 const stone=(x:number,y:number,X:number,Y:number,h:number,z=0,joined=0)=>{
   if(!(joined&1))fx(y,Y,x,z,z+h,shade(S,-24),"wall",-1);
   if(!(joined&2))fx(y,Y,X,z,z+h,shade(S,-24),"wall",1);
   if(!(joined&4))fy(x,X,y,z,z+h,S,"wall",-1);
   if(!(joined&8))fy(x,X,Y,z,z+h,S,"wall",1);
   top(x,y,X,Y,z+h,shade(S,22),"roof");
   const courses=Math.max(2,Math.min(10,Math.round(h/9)));
   const masonry=(lo:number,hi:number,axis:boolean)=>{
     const n=Math.max(2,Math.min(9,Math.ceil((hi-lo)*(axis?depth:width)/15))),step=(hi-lo)/n;
     for(let i=0;i<courses;i++){
       const low=z+i*h/courses,high=z+(i+1)*h/courses;
       for(let j=0;j<=n;j++){
         const a=Math.max(lo,lo+(j-(i%2)*.5)*step),b=Math.min(hi,lo+(j+1-(i%2)*.5)*step);
         if(b-a<.00001)continue;
         const color=shade(S,(axis?-24:0)+((i*73+j*31)%17)-8);
         if(axis){
           if(!(joined&2))fx(a,b,X,low,high,color,"detail",1);
           if(!(joined&1))fx(a,b,x,low,high,color,"detail",-1);
         }else{
           if(!(joined&8))fy(a,b,Y,low,high,color,"detail",1);
           if(!(joined&4))fy(a,b,y,low,high,color,"detail",-1);
         }
       }
     }
   };
   masonry(x,X,false);masonry(y,Y,true);
 };
 const gable=(x:number,y:number,X:number,Y:number,z:number,Z:number,c=R)=>{
   const mid=(y+Y)/2;
   poly("roof",[[x,y,z],[X,y,z],[X,mid,Z],[x,mid,Z]],shade(c,16),true);
   poly("roof",[[x,mid,Z],[X,mid,Z],[X,Y,z],[x,Y,z]],c,true);
   poly("wall",[[X,y,z],[X,Y,z],[X,mid,Z]],shade(c,-25),false,E,.55,{x:1,y:0});
   poly("wall",[[x,y,z],[x,Y,z],[x,mid,Z]],shade(c,-25),false,E,.55,{x:-1,y:0});
   for(let i=1;i<5;i++){const a=x+(X-x)*i/5;poly("detail",[[a,mid,Z],[a+.006,mid,Z],[a+.006,Y,z],[a,Y,z]],shade(c,-20),true);poly("detail",[[a,y,z],[a+.006,y,z],[a+.006,mid,Z],[a,mid,Z]],shade(c,-20),true);}
 };
 const house=(x=.12,y=.13,X=.88,Y=.86,h=u*.32,roof=R,stoneWall=false)=>{
   if(stoneWall)stone(x,y,X,Y,h);else box(x,y,X,Y,0,h,W);
   door(x+(X-x)*.38,x+(X-x)*.62,Y,h*.68);
   gable(x,y,X,Y,h,h+u*.16,roof);
 };
 const post=(x:number,y:number,z:number,h:number,c=W)=>box(x,y,Math.min(.98,x+.055),Math.min(.98,y+.055),z,h,c);
 const shed=(x=.1,y=.12,X=.9,Y=.73,h=u*.38,c=T)=>{
   for(const a of [x,X-.055])for(const b of [y,Y-.055])post(a,b,0,h);
   gable(x,y,X,Y,h,h+u*.12,c);
 };
 const crate=(x:number,y:number,s=.14,z=0,h=u*.12,c=W)=>box(x,y,x+s,y+s,z,z+h,c);
 const chimney=(x=.67,y=.25,z=u*.36)=>box(x,y,x+.12,y+.12,z,z+u*.23,shade(S,-28));
 const fence=(x=.07,y=.08,X=.93,Y=.92)=>{
   for(const b of [y,Y-.04])for(let i=0;i<5;i++)post(x+(X-x-.06)*i/4,b,0,u*.15);
   fy(x,X,Y, u*.06,u*.10,W,"detail");fy(x,X,y,u*.06,u*.10,W,"detail");
   for(const a of [x,X-.04])fx(y,Y,a,u*.06,u*.10,W,"detail");
 };
 const circle=(cx:number,cy:number,rx:number,ry:number,z:number,c:number,n=12,kind:BuildingSurfaceKind="detail")=>poly(kind,Array.from({length:n},(_,i)=>[cx+rx*Math.cos(i*2*Math.PI/n),cy+ry*Math.sin(i*2*Math.PI/n),z] as const),c,true);
 const cylinder=(cx:number,cy:number,rx:number,ry:number,z:number,Z:number,c:number,n=12,phase=0)=>{
   for(let i=0;i<n;i++){const a=i*2*Math.PI/n+phase,b=(i+1)*2*Math.PI/n+phase;
     poly("wall",[[cx+rx*Math.cos(a),cy+ry*Math.sin(a),z],[cx+rx*Math.cos(b),cy+ry*Math.sin(b),z],[cx+rx*Math.cos(b),cy+ry*Math.sin(b),Z],[cx+rx*Math.cos(a),cy+ry*Math.sin(a),Z]],shade(c,Math.round(20*Math.sin((a+b)/2)-14)),false,E,.55,{x:Math.cos((a+b)/2)/(rx*width),y:Math.sin((a+b)/2)/(ry*depth)});}
   circle(cx,cy,rx,ry,Z,shade(c,22),n);
 };
 const beam=(x:number,y:number,X:number,Y:number,z:number,Z:number,c=W)=>{
   const q=.018,t=Math.max(.6,u*.023);
   // Three faces, not a coplanar zero-area polygon when the beam is horizontal.
   const ax=Math.min(.99,x+q),ay=Math.min(.99,y+q),bx=Math.min(.99,X+q),by=Math.min(.99,Y+q);
   poly("detail",[[x,y,z],[X,Y,Z],[X,Y,Z+t],[x,y,z+t]],c);
   poly("detail",[[x,y,z+t],[X,Y,Z+t],[bx,by,Z+t],[ax,ay,z+t]],shade(c,18),true);
   poly("detail",[[ax,ay,z],[bx,by,Z],[bx,by,Z+t],[ax,ay,z+t]],shade(c,-17));
   // End caps also make vertical ropes and supports visible.
   poly("detail",[[x,y,z],[ax,ay,z],[ax,ay,z+t],[x,y,z+t]],shade(c,-20));
 };
 const slit=(x:number,y:number,h:number,z:number)=>fy(x-.025,x+.025,y,z,z+h,D,"detail");
 const rim=(x:number,y:number,X:number,Y:number,z:number,h:number,c=S)=>{
   coping(x,y,X,y+.045,z,z+h,c);coping(x,y+.045,x+.045,Y-.045,z,z+h,c);
   front=true;coping(X-.045,y+.045,X,Y-.045,z,z+h,c);coping(x,Y-.045,X,Y,z,z+h,c);front=false;
 };
 const plankRoof=(x:number,y:number,X:number,Y:number,z:number)=>{
   top(x,y,X,Y,z,W,"roof");
   for(let i=0;i<9;i++){const a=x+(X-x)*i/9,b=x+(X-x)*(i+1)/9;top(a,y,b,Y,z+.12,shade(W,(i%3)*7));}
 };
 const hipRoof=(x:number,y:number,X:number,Y:number,z:number,Z:number,c=T)=>{
   const mx=(x+X)/2,my=(y+Y)/2,dx=(X-x)*.18,dy=(Y-y)*.15;
   poly("roof",[[x,y,z],[X,y,z],[mx+dx,my-dy,Z],[mx-dx,my-dy,Z]],shade(c,14),true);
   poly("roof",[[x,y,z],[mx-dx,my-dy,Z],[mx-dx,my+dy,Z],[x,Y,z]],shade(c,6),true);
   poly("roof",[[X,y,z],[X,Y,z],[mx+dx,my+dy,Z],[mx+dx,my-dy,Z]],shade(c,-18),true);
   poly("roof",[[x,Y,z],[mx-dx,my+dy,Z],[mx+dx,my+dy,Z],[X,Y,z]],c,true);
   top(mx-dx,my-dy,mx+dx,my+dy,Z,shade(c,10),"roof");
 };
 const tower=(round=false,h=42,x=.05,y=.05,X=.95,Y=.95)=>{
   if(round){cylinder(.5,.5,.44,.44,0,h,S,12,Math.PI/12);
     // A real south-facing door on the flat facet of the round tower.
     door(.442,.558,.5+.44*Math.cos(Math.PI/12)+.0001,Math.min(18,h*.35));circle(.5,.5,.34,.34,h,0xd4c19b,24,"roof");floor=(x,y)=>(x-.5)**2+(y-.5)**2<=.30**2;
     for(let i=0;i<10;i++){const a=i*Math.PI/5;const xx=.5+.36*Math.cos(a),yy=.5+.36*Math.sin(a);front=Math.cos(a)+Math.sin(a)>0;coping(xx-.045,yy-.045,xx+.045,yy+.045,h,h+5,S);}front=false;
   }else{floor=rectangle(x+.10,y+.10,X-.10,Y-.10);stone(x,y,X,Y,h);door(.43,.57,Y,Math.min(14,h*.55));top(x,y,X,Y,h,0xd4c19b,"roof");
     for(let i=0;i<4;i++){const a=x+(X-x-.12)*i/3,b=y+(Y-y-.12)*i/3;coping(a,y,a+.12,y+.10,h,h+5,S);coping(x,b,x+.10,b+.12,h,h+5,S);}
     front=true;for(let i=0;i<4;i++){const a=x+(X-x-.12)*i/3,b=y+(Y-y-.12)*i/3;coping(a,Y-.10,a+.12,Y,h,h+5,S);coping(X-.10,b,X,b+.12,h,h+5,S);}front=false;
   }deck=h;
 };
 const dome=(cx:number,cy:number,rx:number,ry:number,z:number,rise:number,c:number)=>{
   const n=16,levels=5;
   for(let j=0;j<levels;j++){
     const a=j*Math.PI/(2*levels),b=(j+1)*Math.PI/(2*levels);
     for(let i=0;i<n;i++){
       const t=i*2*Math.PI/n,T=(i+1)*2*Math.PI/n;
       const v=(q:number,s:number)=>[cx+rx*Math.cos(q)*Math.cos(s),cy+ry*Math.sin(q)*Math.cos(s),z+rise*Math.sin(s)] as const;
       poly("roof",[v(t,a),v(T,a),v(T,b),v(t,b)],shade(c,Math.round(16*Math.sin((t+T)/2)+j*3-12)),true);
     }
   }
 };
 const archFace=(x:number,X:number,y:number,z:number,h:number)=>{
   const mid=(x+X)/2,r=(X-x)/2;
   poly("door",[[x,y,z],[X,y,z],[X,y,z+h*.60],...Array.from({length:7},(_,i)=>[mid+r*Math.cos(i*Math.PI/6),y,z+h*.60+h*.40*Math.sin(i*Math.PI/6)] as const),[x,y,z+h*.60]],D,false,E,.55,{x:0,y:1});
 };
 const field=(c:number)=>{top(.04,.04,.96,.96,.2,shade(c,-30));for(let i=0;i<6;i++)top(.12,.12+i*.135,.88,.17+i*.135,.5,c);};
 const barrel=(x:number,y:number,z=0)=>cylinder(x,y,.075,.075,z,z+u*.13,W,8);

 const rack=(x=.12,y=.69,X=.88)=>{post(x,y,0,u*.25);post(X-.055,y,0,u*.25);fy(x,X,y,u*.18,u*.22,W,"detail");};
 const cross=(x:number,y:number,z:number)=>{box(x-.018,y-.018,x+.018,y+.018,z,z+u*.16,A);fy(x-.07,x+.07,y+.018,z+u*.095,z+u*.125,A,"detail");};
 top(0,0,1,1,0,0x897456,"foundation");
 switch(type){
 case "watchtower":{
   const h=u*1.72;floor=rectangle(.28,.28,.72,.72);stone(.33,.33,.67,.67,h);door(.43,.57,.67,Math.min(14,h*.3));slit(.50,.67,u*.16,h*.68);
   box(.25,.25,.75,.75,h-u*.10,h,S);top(.28,.28,.72,.72,h+.1,0xd4c19b,"roof");rim(.23,.23,.77,.77,h,u*.085);deck=h;break;}
 case "towers":tower(false,u*.93,.12,.12,.88,.88);slit(.50,.88,u*.15,u*.57);break;
 case "tower-defense":tower(false,u*.90,.08,.08,.92,.92);slit(.50,.92,u*.18,u*.54);break;
 case "tower-square":{
   const h=u*.72;floor=rectangle(.09,.09,.91,.91);stone(.04,.04,.96,.96,u*.11);stone(.095,.095,.905,.905,h-u*.11,u*.11);door(.43,.57,.905,Math.min(18,h*.3),u*.11);
   box(.055,.055,.945,.945,h-u*.075,h,S);top(.09,.09,.91,.91,h+.1,0xa99a7c,"roof");
   rim(.045,.045,.955,.955,h,u*.04);deck=h;break;}
 case "tower-round":tower(true,u*.72);break;
 case "barracks":{
   const h=u*.54;stone(.06,.08,.94,.92,h);door(.39,.60,.92,u*.29);plankRoof(.10,.12,.90,.88,h+.1);
   rim(.055,.075,.945,.925,h,u*.045);break;}
 case "armory":{
   const h=u*.57;stone(.08,.09,.92,.91,h);door(.40,.60,.91,u*.40);
   for(const a of [.18,.78])slit(a,.91,u*.18,h*.43);plankRoof(.12,.13,.88,.87,h+.1);
   rim(.075,.085,.925,.915,h,u*.035);break;}
 case "hovel":{
   const h=u*.48;box(.10,.11,.90,.91,0,h,0xc0ad8e);door(.38,.57,.91,u*.23);slit(.72,.91,u*.10,u*.25);
   box(.19,.17,.64,.59,h,h+u*.27,0xd0bea0);slit(.41,.59,u*.13,h+u*.07);
   top(.24,.22,.59,.54,h+u*.27+.15,0x9b896e);rim(.19,.17,.64,.59,h+u*.27,u*.035);break;}
 case "granary":{
   const z=u*.10,h=u*.49,Z=z+h;
   for(const a of [.11,.43,.75])for(const b of [.12,.74])crate(a,b,.12,0,z,S);
   stone(.08,.08,.92,.92,h,z);fy(.20,.80,.92,z,z+h*.90,W,"door");
   for(let i=1;i<8;i++){const x=.20+i*.60/8;fy(x-.004,x+.004,.92,z,z+h*.90,D,"detail");}
   for(const zz of [z+h*.24,z+h*.66])fy(.20,.80,.92,zz,zz+u*.018,0x4e3b2b,"detail");
   top(.12,.12,.88,.88,Z+.1,0xbda577,"roof");top(.23,.23,.77,.77,Z+.2,0xd1b47d);
   for(let i=0;i<15;i++){const x=.24+((i*37)%50)/100,y=.24+((i*19)%50)/100;top(x,y,x+.028,y+.022,Z+.3,shade(A,(i%3)*11));}
   rim(.075,.075,.925,.925,Z,u*.035);break;}

 case "stockpile":{
   // Storage contents are game state, not permanent decorative crates.
   // Sandstone floor matching the keep's muted masonry. The aisle is
   // expressed by paving, not a bright stripe or raised rectangular trays.
   const bay=stockpileBaySize(cols,rows),bx=bay.width/cols,by=bay.height/rows;
   const floorZ=1.1,base=0xb7a17e;
   box(0,0,1,1,0,1,0x927c5d,base);
   for(let j=0;j<rows*2;j++){
    const shift=j%2?.5:0;
    for(let i=-1;i<cols*2;i++){
     const x=Math.max(0,(i+shift)/(cols*2)),X=Math.min(1,(i+1+shift)/(cols*2));
     if(X-x<.001)continue;
     const y=j/(rows*2),Y=(j+1)/(rows*2),cx=(x+X)/2,cy=(y+Y)/2;
     const isBay=cols>=3&&rows>=3&&(cx<bx||cx>1-bx)&&(cy<by||cy>1-by);
     const c=shade(base,((i*17+j*31+71)%13+13)%13-6+(isBay?-7:4));
     poly("foundation",[[x,y,floorZ],[X,y,floorZ],[X,Y,floorZ],[x,Y,floorZ]],c,true,shade(c,-9),.18);
    }
   }
   if(cols>=3&&rows>=3){
    // Fine, flush inset joints mark the bay edges; no physical rim on the walkable cross.
    const inset=.014,stroke=0x9b8666;
    for(const x of [0,1-bx])for(const y of [0,1-by]){
     const l=x+inset,t=y+inset,r=x+bx-inset,b=y+by-inset,z=1.2;
     for(const [x0,y0,x1,y1] of [[l,t,r,t+.006],[l,b-.006,r,b],[l,t,l+.006,b],[r-.006,t,r,b]])poly("detail",[[x0,y0,z],[x1,y0,z],[x1,y1,z],[x0,y1,z]],stroke,true,stroke,.1);
    }
   }
   break;}

 case "chapel":{
   const h=u*.47,rx=.36,ry=.36;
   cylinder(.5,.5,rx,ry,0,h,S,16);archFace(.36,.64,.86,0,h*.78);
   cylinder(.5,.5,.40,.40,h,h+u*.065,S,16);
   dome(.5,.5,.39,.39,h+u*.065,u*.29,0xbfb5a0);cross(.50,.50,h+u*.355);break;}
 case "church":{
   const h=u*.47;
   stone(.15,.08,.85,.82,h);gable(.12,.06,.88,.84,h,h+u*.25,R);
   cylinder(.5,.69,.34,.25,0,h*.89,S);archFace(.36,.64,.94,0,h*.69);
   dome(.5,.69,.34,.25,h*.89,u*.25,0xbba465);
   for(const x of [.13,.71]){box(x,.36,x+.16,.90,0,h*.48,S);gable(x,.36,x+.16,.90,h*.48,h*.65,R);}
   cross(.50,.69,h*.89+u*.25);break;}
 case "cathedral":{
   const h=u*.54;
   stone(.23,.10,.77,.91,h);stone(.08,.27,.92,.73,h);
   gable(.20,.08,.80,.93,h,h+u*.20,R);
   gable(.06,.25,.94,.75,h,h+u*.17,R);
   cylinder(.5,.48,.28,.28,h,h+u*.07,S,16);
   dome(.5,.48,.29,.29,h+u*.07,u*.26,0xbda667);cross(.50,.48,h+u*.33);
   cylinder(.5,.77,.25,.19,0,h*.73,S,16);archFace(.40,.60,.96,0,h*.60);
   dome(.5,.77,.25,.19,h*.73,u*.17,0xbda667);
   cylinder(.77,.48,.20,.20,0,h*.78,S,12);archFace(.70,.84,.68,0,h*.62);
   dome(.77,.48,.20,.20,h*.78,u*.15,0xbda667);break;}

 case "inn":{
   const h=u*.50;stone(.10,.12,.90,.90,h);door(.16,.33,.90,u*.25);
   for(const x of [.43,.59,.75])fy(x,x+.09,.90,u*.20,u*.33,D,"detail");
   for(const x of [.13,.82])for(const y of [.15,.82])post(x,y,h,h+u*.17);
   hipRoof(.055,.07,.945,.95,h+u*.16,h+u*.39,T);break;}

 case "woodcutter":shed(.08,.09,.63,.66,u*.31);for(let i=0;i<3;i++)box(.67,.14+i*.23,.94,.24+i*.23,0,u*.10,W);crate(.24,.76,.14);break;
 case "hunter":house(.08,.10,.65,.70,u*.29,T);rack(.68,.75,.93);fy(.75,.85,.75,u*.05,u*.20,0xa96850,"detail");break;
 case "quarry":{
   const z=u*.09,h=u*.86;
   for(const x of [.12,.40,.73])for(const y of [.13,.76])post(x,y,0,z);
   for(const [x,y,X,Y] of [[.06,.08,.94,.23],[.06,.23,.24,.79],[.76,.23,.94,.79],[.06,.79,.94,.95]]){
     box(x,y,X,Y,z*.72,z,W);for(let i=0;i<5;i++){const a=x+(X-x)*i/5;top(a,y,a+(X-x)/5,Y,z+.1,shade(W,(i%3)*8));}
   }
   top(.24,.23,.76,.79,.1,0x60533e);
   post(.22,.24,z,h);post(.72,.24,z,h);beam(.22,.26,.72,.26,h,h*.80);
   beam(.22,.26,.72,.26,z,h*.80);beam(.72,.26,.79,.73,h*.80,h*.55);
   beam(.79,.73,.79,.73,h*.55,z,D);beam(.22,.24,.22,.79,h,z);beam(.72,.24,.72,.79,h,z);
   crate(.42,.51,.18,0,u*.11,S);break;}

 case "iron-mine":{
   box(.06,.06,.94,.94,0,u*.07,W);
   for(let i=0;i<9;i++)top(.07+i*.095,.07,.16+i*.095,.93,u*.07+.1,shade(W,(i%3)*6));
   cylinder(.54,.42,.25,.25,u*.07,u*.26,S);
   cylinder(.54,.42,.20,.20,u*.26,u*.50,S);
   cylinder(.54,.42,.135,.135,u*.50,u*.74,shade(S,-13));
   circle(.54,.42,.105,.105,u*.74+.1,D);
   for(const x of [.18,.72]){post(x,.72,u*.07,u*.30);beam(x,.72,x,.38,u*.30,u*.10);}
   break;}

 case "pitch-worker":{
   top(.08,.10,.92,.91,.1,0x3e4940);box(.10,.14,.90,.84,0,u*.04,W);
   top(.26,.26,.74,.72,u*.04+.1,D);
   for(const x of [.15,.79])for(const y of [.19,.76])post(x,y,0,u*.20);
   box(.43,.36,.57,.51,u*.04,u*.49,W);
   for(let i=0;i<6;i++)fy(.43,.57,.51,u*.07+i*u*.065,u*.09+i*u*.065,A,"detail");
   barrel(.72,.76);break;}

 case "ox-tether":fence(.14,.12,.86,.88);post(.5,.5,0,u*.27);box(.33,.56,.70,.73,0,u*.16,0x78563c);box(.62,.49,.79,.66,0,u*.18,0x8c694b);break;
 case "market":{
   const h=u*.43;box(.14,.08,.90,.61,0,h,0xc8b89a);door(.66,.83,.61,u*.24);
   rim(.14,.08,.90,.61,h,u*.035);top(.20,.14,.84,.55,h+.1,0xc2b395);
   for(const x of [.12,.83])post(x,.89,0,u*.20);
   poly("roof",[[.10,.58,h*.77],[.90,.58,h*.77],[.90,.92,u*.24],[.10,.92,u*.24]],W,true);
   for(let i=0;i<6;i++){const a=.10+i*.80/6;poly("detail",[[a,.58,h*.77],[a+.018,.58,h*.77],[a+.018,.92,u*.24],[a,.92,u*.24]],A,true);}
   for(let i=0;i<3;i++)crate(.19+i*.22,.72,.15,0,u*.12,A);break;}

 case "apple-orchard":field(0x567743);for(const y of [.24,.54,.79])for(const x of [.24,.52,.79]){post(x,y,0,u*.13);cylinder(x,y,.105,.105,u*.08,u*.24,G,8);circle(x+.025,y,.018,.018,u*.24+.1,0xb8543c,6);}break;
 case "wheat-farm":field(0xc5a654);house(.09,.09,.32,.32,u*.17,T);break;
 case "hop-farm":field(G);for(const x of [.17,.43,.69,.86]){post(x,.20,0,u*.23);post(x,.78,0,u*.23);beam(x,.20,x,.78,u*.23,u*.23,G);}break;
 case "dairy-farm":top(.05,.05,.95,.95,.1,G);shed(.08,.08,.88,.42,u*.23);fence();for(const x of [.25,.63]){box(x,.56,x+.18,.70,0,u*.11,0xd4c8ad);box(x+.13,.53,x+.22,.64,0,u*.14,W);}break;
 case "mill":{
   const h=u*.79;
   for(const x of [.28,.66])for(const y of [.25,.65])post(x,y,0,h);
   for(const [low,high] of [[0,h*.5],[h*.5,h]]){
     beam(.28,.68,.66,.68,low,high);beam(.66,.68,.28,.68,low,high);
     beam(.69,.25,.69,.65,high,low);beam(.69,.65,.69,.25,high,low);
   }
   box(.25,.23,.75,.74,h,h+u*.32,W);
   for(let i=0;i<5;i++)fy(.25,.75,.74,h+i*u*.06,h+i*u*.06+.7,shade(W,-25),"detail");
   door(.40,.58,.74,u*.18,h);
   gable(.24,.22,.76,.75,h+u*.32,h+u*.44,T);
   // Narrow sails on the side face, as on the reference windmill.
   const cx=.76,cy=.49,z=h+u*.23;
   for(const [dy,dz] of [[-.40,0],[.40,0],[0,u*.58],[0,-u*.58]]){
     const by=dz===0?0:.036,bz=dy===0?0:u*.037;
     poly("detail",[[cx,cy-by,z-bz],[cx,cy+dy-by,z+dz-bz],[cx,cy+dy+by,z+dz+bz],[cx,cy+by,z+bz]],A);
   }
   fx(.45,.53,cx,z-2,z+2,D,"detail");break;}
 case "bakery":{
   const h=u*.39;shed(.08,.10,.92,.88,h,T);stone(.56,.25,.84,.56,u*.22);
   door(.62,.77,.56,u*.15);box(.12,.66,.44,.84,0,u*.13,W);
   for(let i=0;i<3;i++)circle(.18+i*.10,.73,.039,.037,u*.13+.1,A,8);
   break;}
 case "brewery":{
   const h=u*.40;shed(.08,.10,.92,.88,h,T);
   barrel(.25,.70);barrel(.48,.70);barrel(.72,.70);chimney(.60,.24,h+u*.08);
   break;}

 case "bowyer":{
   shed(.07,.08,.93,.91,u*.40,0x829049);box(.10,.62,.40,.81,0,u*.13,W);
   // Bow limb and string on the visible front.
   poly("detail",[[.42,.84,u*.12],[.57,.84,u*.34],[.72,.84,u*.12],[.57,.84,u*.29]],A);
   fy(.43,.71,.84,u*.12,u*.13,D,"detail");break;}
 case "poleturner":{
   shed(.07,.08,.93,.91,u*.40,0x788746);
   box(.13,.62,.52,.78,0,u*.15,W);
   for(let i=0;i<3;i++)beam(.17+i*.22,.83,.31+i*.22,.83,0,u*.34,A);break;}
 case "blacksmith":{
   shed(.07,.08,.93,.91,u*.40,0x7d8643);stone(.14,.20,.42,.49,u*.25);
   door(.20,.36,.49,u*.17);chimney(.23,.30,u*.41);
   box(.56,.64,.81,.82,0,u*.11,M);box(.61,.67,.76,.79,u*.11,u*.16,shade(M,-25));
   circle(.29,.44,.07,.07,u*.25+.1,0xb35e35);break;}
 case "armourer":{
   shed(.07,.08,.93,.91,u*.40,0x888943);
   rack(.14,.83,.86);
   for(const x of [.29,.50,.71])poly("detail",[[x-.06,.83,u*.21],[x+.06,.83,u*.21],[x+.05,.83,u*.12],[x,.83,u*.07],[x-.05,.83,u*.12]],M);
   for(const x of [.10,.76])beam(x,.87,x+.10,.87,0,u*.39,W);
   break;}
 case "tanner":{
   shed(.07,.08,.93,.91,u*.40,0x4c743f);
   rack(.13,.83,.85);fy(.22,.76,.83,u*.07,u*.23,0x9c7047,"detail");
   cylinder(.24,.57,.10,.10,0,u*.13,W);circle(.24,.57,.08,.08,u*.13+.1,0x66503c);break;}

 case "mercenary-post":case "mercenary-camp":{
   hipRoof(.07,.08,.93,.91,u*.06,u*.46,0x896a4d);
   for(const x of [.11,.86])for(const y of [.12,.84])beam(x,y,.5,.5,0,u*.41,A);
   for(let i=0;i<3;i++)crate(.22+i*.22,.78,.13,0,u*.10,W);break;}

 case "engineer-guild":shed(.08,.09,.92,.69,u*.32);post(.20,.78,0,u*.36);post(.78,.78,0,u*.36);beam(.20,.78,.78,.78,0,u*.36);beam(.78,.78,.20,.78,0,u*.36);break;
 case "diggers-guild":{
   const h=u*.47;stone(.08,.09,.92,.70,h);door(.39,.60,.70,u*.29);plankRoof(.13,.14,.87,.65,h+.1);
   rim(.08,.09,.92,.70,h,u*.06);
   for(const x of [.10,.32,.54,.76])box(x,.09,x+.13,.17,h,h+u*.10,S);
   for(const x of [.12,.82])post(x,.91,0,u*.19);
   poly("roof",[[.08,.67,h*.75],[.92,.67,h*.75],[.92,.94,u*.22],[.08,.94,u*.22]],T,true);
   break;}
 case "stables":{
   const h=u*.37;box(.10,.11,.90,.86,0,h,W);
   fy(.21,.43,.86,0,h*.78,D,"door");fy(.57,.79,.86,0,h*.78,D,"door");
   for(const x of [.11,.43,.76])post(x,.86,0,h);
   gable(.07,.08,.93,.93,h,h+u*.25,0xc0ad8e);
   for(let i=0;i<4;i++){const x=.08+i*.21;beam(x,.89,x+.16,.89,0,h*.55,W);}
   break;}
 case "dog-kennel":{
   const h=u*.44;
   for(const x of [.12,.83])for(const y of [.12,.83])post(x,y,0,h);
   for(let i=0;i<7;i++){const x=.12+i*.115;post(x,.84,0,h,M);post(.84,x,0,h,M);}
   for(let i=0;i<5;i++){const x=.09+i*.17;box(x,.08,x+.15,.92,h,h+u*.035,W);}
   break;}
 case "apothecary":{
   const h=u*.45;stone(.08,.10,.92,.79,h);
   box(.15,.14,.45,.44,h,h+u*.22,0xc2af8b);box(.55,.21,.79,.49,h,h+u*.18,0xc2af8b);
   door(.22,.40,.79,u*.26);for(const x of [.52,.75])crate(x,.82,.13,0,u*.08,G);
   barrel(.18,.86);post(.57,.87,0,u*.27);
   poly("roof",[[.50,.79,u*.32],[.87,.79,u*.32],[.87,.94,u*.23],[.50,.94,u*.23]],T,true);
   break;}

 case "well":cylinder(.5,.5,.31,.31,0,u*.19,S);circle(.5,.5,.23,.23,u*.19+.1,0x315563);post(.15,.44,0,u*.46);post(.79,.44,0,u*.46);beam(.15,.44,.79,.44,u*.46,u*.46);break;
 case "water-pot":{
   cylinder(.5,.5,.37,.37,0,u*.54,0x996c49);circle(.5,.5,.29,.29,u*.54+.1,0x416b7a);
   for(const [x,y] of [[.11,.16],[.80,.16],[.80,.80]])post(x,y,0,u*.69,W);
   post(.13,.78,0,u*.60);post(.31,.78,0,u*.60);
   for(let i=0;i<6;i++)fy(.13,.36,.81,u*.06+i*u*.085,u*.085+i*u*.085,W,"detail");
   break;}
 case "oil-cauldron":case "braizer":cylinder(.5,.5,.30,.30,0,u*.24,M);circle(.5,.5,.24,.24,u*.24+.1,type==="braizer"?0xc76632:D);break;
 case "good":case "good-things":top(.07,.07,.93,.93,.1,G);top(.43,.08,.57,.92,.2,S);top(.08,.43,.92,.57,.2,S);for(const x of [.22,.78])for(const y of [.22,.78])cylinder(x,y,.12,.12,0,u*.15,G,8);break;
 case "bad":case "bad-things":post(.25,.32,0,u*.65);post(.72,.32,0,u*.65);beam(.25,.32,.72,.32,u*.65,u*.65);beam(.52,.32,.52,.32,u*.65,u*.40,D);break;
 case "stairs":for(let i=0;i<5;i++)box(.13,.10+i*.16,.87,.26+i*.16,0,(5-i)*u*.10,S);break;
 case "wolf-pit":case "tar-pit":top(.08,.08,.92,.92,.1,type==="tar-pit"?D:0x6a5842);if(type==="wolf-pit")for(let i=0;i<3;i++)top(.12+i*.27,.10,.18+i*.27,.90,.2,W);break;
 case "wall-high":case "wall-low":{
   const high=type==="wall-high",h=u*(high?1.0:.52);
   // The standard wall is a clean, continuous stone run. Blank crenellations
   // are a separate paid wall upgrade and appear only when that upgrade exists.
   const joined=variant&15,damage=variant>>4;
   stone(0,0,1,1,h,0,joined);deck=h;floor=rectangle(0,0,1,1);
   if(damage){
     const crack=[[.18,.18,h+.1],[.5,.42,h+.1],[.43,.67,h+.1],[.77,.84,h+.1],[.39,.69,h+.1],[.47,.44,h+.1]] as const;
     poly("detail",crack,damage===1?0x9b8464:0x594a38,true,damage===1?0x9b8464:0x594a38,.6);
   }
   if(crenellated){
     const step=high?.25:.34,merlon=high?.12:.16;
     const topZ=h+u*(high?.13:.06);
     for(let t=0;t<1-1e-6;t+=step){
       const end=Math.min(1,t+merlon);
       if(!(joined&1))coping(0,t,.15,end,h,topZ,S);
       if(!(joined&2))coping(.85,t,1,end,h,topZ,S);
       if(!(joined&4))coping(t,0,end,.15,h,topZ,S);
       if(!(joined&8))coping(t,.85,end,1,h,topZ,S);
     }
   }
   break;
 }
 case "crenellations":{
   // One equal-height stone merlon per tile leaves a regular gap between teeth.
   const base=u,merlon=u*.52,vertical=((variant>>1)&3)===2;
   stone(0,0,1,1,base);
   if(vertical)stone(0,.25,1,.75,merlon,base);
   else stone(.25,0,.75,1,merlon,base);
   break;
 }
 case "gate-small":case "gate-large":{
   const h=u*(type==="gate-large"?1.17:1.04);deck=h;floor=rectangle(.08,.10,.92,.90);
   stone(.03,.05,.27,.95,h);stone(.73,.05,.97,.95,h);
   box(.27,.05,.73,.95,h*.70,h,S);
   if(!open){for(const [y,sign] of [[.95,1],[.05,-1]]){poly("door",[[.27,y,0],[.73,y,0],[.73,y,h*.53],[.64,y,h*.70],[.36,y,h*.70],[.27,y,h*.53]],W,false,E,.55,{x:0,y:sign});
     for(const x of [.37,.46,.55,.64])fy(x-.008,x+.008,y,0,h*.50,D,"detail",sign);}
   }else{box(.27,.13,.32,.72,0,h*.52,W);box(.68,.13,.73,.72,0,h*.52,W);}
   top(.04,.06,.96,.94,h+.1,0xd4c19b,"roof");
   rim(.03,.05,.97,.95,h,u*.05);
   if(type==="gate-large")for(const x of [.06,.78])for(const y of [.08,.76])coping(x,y,x+.15,y+.15,h,h+u*.15,S);
   break;}

 case "bridge":case "drawbridge":{if(type==="drawbridge"&&!open){fy(.12,.88,.14,0,u*.75,W,"door");}else{box(.06,.01,.94,.99,0,u*.06,W);for(let i=0;i<7;i++)top(.06,.04+i*.13,.94,.10+i*.13,u*.06+.1,shade(W,15));}break;}
 case "moat":case "moat-plan":top(.02,.02,.98,.98,.1,type==="moat"?0x365966:0x557378);for(let i=0;i<3;i++)top(.12,.18+i*.29,.88,.21+i*.29,.2,0x799aa0);break;
 }
 // Cells are defined in the same local coordinate system as the visible deck.
 // Require the whole tile to fit on the deck; very narrow one-cell structures
 // retain a centre cell, since their logical footprint is one map tile.
 const cells:Point3D[]=[];
 if(NAVIGABLE_ARCHITECTURAL_TYPES.has(type)&&floor&&deck!==undefined){
  for(let row=0;row<rows;row++)for(let col=0;col<cols;col++){
   const x=(col+.5)/cols,y=(row+.5)/rows;
   if([[-.499,-.499],[.499,-.499],[-.499,.499],[.499,.499]].every(([dx,dy])=>floor!(x+dx/cols,y+dy/rows)))cells.push(p(x,y,deck));
  }
  if(!cells.length){for(let row=0;row<rows;row++)for(let col=0;col<cols;col++)if(floor((col+.5)/cols,(row+.5)/rows))cells.push(p((col+.5)/cols,(row+.5)/rows,deck));}
  if(!cells.length)cells.push(p((Math.floor((cols-1)/2)+.5)/cols,(Math.floor((rows-1)/2)+.5)/rows,deck));
 }
 const entranceX=(Math.floor((cols-1)/2)+.5)/cols;
 const landing=[...cells].sort((a,b)=>b.y-a.y||Math.abs(a.x-p(entranceX,.5,0).x)-Math.abs(b.x-p(entranceX,.5,0).x))[0];
 const platforms=landing&&deck!==undefined?[{id:"roof",height:deck,cells,entrance:{width:TILE_WIDTH,approach:p(entranceX,1+.5/rows,0),gate:p(entranceX,1,0),landing}}]:[];
 const model:BuildingGeometrySpec={width,depth,height:deck??height,surfaces,platforms};
 cache.set(key,model);return model;
}
