/** Original, footprint-relative architectural models. No source sprites or simulation rules. */
import {TILE_WIDTH,TILE_HEIGHT} from "./grid.ts";
import type {BuildingGeometrySpec,BuildingSurface,BuildingSurfaceKind,Point3D} from "./building-geometry.ts";

const S=0xb9a17c, W=0x8d6743, R=0x8b513a, T=0xbda16b, E=0x69543e, D=0x382d24, G=0x68834c, M=0x82919a, A=0xceae72;
const types=["watchtower","towers","tower-defense","tower-square","tower-round","barracks","mercenary-post","mercenary-camp","engineer-guild","diggers-guild","stables","armory","dog-kennel","tar-pit","wolf-pit","braizer","oil-cauldron","stairs","stockpile","woodcutter","quarry","ox-tether","iron-mine","pitch-worker","market","granary","hunter","apple-orchard","dairy-farm","wheat-farm","hop-farm","hovel","chapel","church","cathedral","apothecary","well","water-pot","good","bad","good-things","bad-things","bowyer","poleturner","blacksmith","tanner","armourer","mill","bakery","brewery","inn","wall-high","wall-low","gate-small","gate-large","bridge","drawbridge","moat","moat-plan"] as const;
export const ARCHITECTURAL_TYPES:readonly string[]=Object.freeze([...types]);
const known=new Set<string>(types);
const cache=new Map<string,BuildingGeometrySpec>();
const shade=(c:number,n:number)=>[16,8,0].reduce((v,s)=>v|(Math.max(0,Math.min(255,((c>>s)&255)+n))<<s),0);

export function architecturalGeometry(raw:string,cols:number,rows:number,open=false):BuildingGeometrySpec|undefined{
 const type=raw.replace(/-module$/,"");
 if(!known.has(type)||!Number.isFinite(cols)||!Number.isFinite(rows)||cols<=0||rows<=0)return;
 const key=type+":"+cols+":"+rows+":"+open,old=cache.get(key);if(old)return old;
 const width=cols*TILE_WIDTH,depth=rows*TILE_HEIGHT,u=Math.min(width,depth),surfaces:BuildingSurface[]=[];
 let height=0,deck:number|undefined,front=false;
 const p=(x:number,y:number,z:number):Point3D=>({x:(x-.5)*width,y:(y-.5)*depth,z});
 const poly=(kind:BuildingSurfaceKind,points:readonly (readonly [number,number,number])[],fill:number,topDown=false,stroke=E,line=.55)=>{
   const vertices=points.map(([x,y,z])=>p(x,y,z));height=Math.max(height,...vertices.map(v=>v.z));
   surfaces.push({kind,vertices,fill,stroke,width:line,topDown,foreground:front});
 };
 const top=(x:number,y:number,X:number,Y:number,z:number,c:number,kind:BuildingSurfaceKind="detail")=>poly(kind,[[x,y,z],[X,y,z],[X,Y,z],[x,Y,z]],c,true);
 const fy=(x:number,X:number,y:number,z:number,Z:number,c:number,kind:BuildingSurfaceKind="wall")=>poly(kind,[[x,y,z],[X,y,z],[X,y,Z],[x,y,Z]],c);
 const fx=(y:number,Y:number,x:number,z:number,Z:number,c:number,kind:BuildingSurfaceKind="wall")=>poly(kind,[[x,y,z],[x,Y,z],[x,Y,Z],[x,y,Z]],c);
 const box=(x:number,y:number,X:number,Y:number,z:number,Z:number,c:number,roof=shade(c,22))=>{
   fy(x,X,Y,z,Z,c);fx(y,Y,X,z,Z,shade(c,-24));top(x,y,X,Y,Z,roof,"roof");
 };
 const door=(x:number,X:number,y:number,h:number,z=0)=>poly("door",[[x,y,z],[X,y,z],[X,y,z+h*.75],[(x+X)/2,y,z+h],[x,y,z+h*.75]],D);
 const stone=(x:number,y:number,X:number,Y:number,h:number,z=0)=>{
   box(x,y,X,Y,z,z+h,S);
   for(let i=1;i<Math.min(7,Math.ceil(h/8));i++){
     const zz=z+i*h/Math.min(7,Math.ceil(h/8));
     fy(x,X,Y,zz,zz+.45,shade(S,-21),"detail");fx(y,Y,X,zz,zz+.45,shade(S,-45),"detail");
   }
 };
 const gable=(x:number,y:number,X:number,Y:number,z:number,Z:number,c=R)=>{
   const mid=(y+Y)/2;
   poly("roof",[[x,y,z],[X,y,z],[X,mid,Z],[x,mid,Z]],shade(c,16),true);
   poly("roof",[[x,mid,Z],[X,mid,Z],[X,Y,z],[x,Y,z]],c,true);
   poly("wall",[[X,y,z],[X,Y,z],[X,mid,Z]],shade(c,-25));
   for(let i=1;i<5;i++){const a=x+(X-x)*i/5;poly("detail",[[a,mid,Z],[a+.006,mid,Z],[a+.006,Y,z],[a,Y,z]],shade(c,-20),true);}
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
 const circle=(cx:number,cy:number,rx:number,ry:number,z:number,c:number,n=12)=>poly("detail",Array.from({length:n},(_,i)=>[cx+rx*Math.cos(i*2*Math.PI/n),cy+ry*Math.sin(i*2*Math.PI/n),z] as const),c,true);
 const cylinder=(cx:number,cy:number,rx:number,ry:number,z:number,Z:number,c:number,n=12)=>{
   for(let i=0;i<n;i++){const a=i*2*Math.PI/n,b=(i+1)*2*Math.PI/n;if(Math.cos((a+b)/2)+Math.sin((a+b)/2)<-1e-8)continue;
     poly("wall",[[cx+rx*Math.cos(a),cy+ry*Math.sin(a),z],[cx+rx*Math.cos(b),cy+ry*Math.sin(b),z],[cx+rx*Math.cos(b),cy+ry*Math.sin(b),Z],[cx+rx*Math.cos(a),cy+ry*Math.sin(a),Z]],shade(c,Math.round(20*Math.sin((a+b)/2)-14)));}
   circle(cx,cy,rx,ry,Z,shade(c,22),n);
 };
 const beam=(x:number,y:number,X:number,Y:number,z:number,Z:number,c=W)=>poly("detail",[[x,y,z],[X,Y,Z],[Math.min(.99,X+.025),Y,Z],[Math.min(.99,x+.025),y,z]],c);
 const tower=(round=false,h=42,x=.05,y=.05,X=.95,Y=.95)=>{
   if(round){cylinder(.5,.5,.44,.44,0,h,S);circle(.5,.5,.34,.34,h,0xd4c19b);
     for(let i=0;i<10;i++){const a=i*Math.PI/5;const xx=.5+.36*Math.cos(a),yy=.5+.36*Math.sin(a);front=Math.cos(a)+Math.sin(a)>0;box(xx-.045,yy-.045,xx+.045,yy+.045,h,h+5,S);}front=false;
   }else{stone(x,y,X,Y,h);door(.43,.57,Y,Math.min(14,h*.55));top(x,y,X,Y,h,0xd4c19b,"roof");
     for(let i=0;i<4;i++){const a=x+(X-x-.12)*i/3,b=y+(Y-y-.12)*i/3;box(a,y,a+.12,y+.10,h,h+5,S);box(x,b,x+.10,b+.12,h,h+5,S);}
     front=true;for(let i=0;i<4;i++){const a=x+(X-x-.12)*i/3,b=y+(Y-y-.12)*i/3;box(a,Y-.10,a+.12,Y,h,h+5,S);box(X-.10,b,X,b+.12,h,h+5,S);}front=false;
   }deck=h;
 };
 const field=(c:number)=>{top(.04,.04,.96,.96,.2,shade(c,-30));for(let i=0;i<6;i++)top(.12,.12+i*.135,.88,.17+i*.135,.5,c);};
 const barrel=(x:number,y:number,z=0)=>cylinder(x,y,.075,.075,z,z+u*.13,W,8);
 const tent=(x:number,y:number,X:number,Y:number,h=u*.32,c=A)=>{gable(x,y,X,Y,0,h,c);};
 const rack=(x=.12,y=.69,X=.88)=>{post(x,y,0,u*.25);post(X-.055,y,0,u*.25);fy(x,X,y,u*.18,u*.22,W,"detail");};
 const cross=(x:number,y:number,z:number)=>{box(x-.018,y-.018,x+.018,y+.018,z,z+u*.16,A);fy(x-.07,x+.07,y+.018,z+u*.095,z+u*.125,A,"detail");};
 top(0,0,1,1,0,0x897456,"foundation");
 switch(type){
 case "watchtower":tower(false,Math.max(34,u*.88),.17,.17,.83,.83);break;
 case "towers":tower(false,u*.49);break;
 case "tower-defense":tower(false,u*.55);break;
 case "tower-square":tower(false,u*.58);break;
 case "tower-round":tower(true,u*.56);break;
 case "barracks":stone(.06,.08,.94,.92,u*.38);door(.34,.66,.92,u*.23);for(let i=0;i<6;i++)top(.12+i*.13,.14,.22+i*.13,.85,u*.38+.15,W);break;
 case "armory":stone(.08,.09,.92,.91,u*.43);door(.42,.58,.91,u*.30);gable(.08,.09,.92,.91,u*.43,u*.54,W);break;
 case "hovel":stone(.08,.08,.92,.92,u*.33);door(.28,.46,.92,u*.24);stone(.18,.16,.68,.60,u*.19,u*.33);break;
 case "granary":for(const a of [.13,.72])for(const b of [.13,.72])crate(a,b,.12,0,u*.09,S);stone(.08,.08,.92,.92,u*.40,u*.09);door(.22,.78,.92,u*.36,u*.09);top(.14,.14,.86,.86,u*.49+.2,0xd1b47d);break;
 case "stockpile":top(.04,.04,.96,.96,.2,0x77694e);for(let j=0;j<3;j++)for(let i=0;i<3;i++)crate(.12+i*.28,.12+j*.28,.18,0,u*(.08+((i+j)%3)*.035),[W,S,M][(i+j)%3]);break;
 case "chapel":case "church":case "cathedral":{
   const h=u*(type==="cathedral"?.43:.34);
   house(.13,.12,.87,.79,h,R,true);door(.40,.60,.79,h*.76);
   if(type!=="chapel"){stone(.37,.68,.63,.94,h*1.35);gable(.37,.68,.63,.94,h*1.35,h*1.65,R);cross(.50,.81,h*1.65);}
   else cross(.50,.45,h+u*.16);
   if(type==="cathedral"){stone(.08,.66,.29,.94,h*1.10);stone(.71,.66,.92,.94,h*1.10);gable(.08,.66,.29,.94,h*1.10,h*1.44,R);gable(.71,.66,.92,.94,h*1.10,h*1.44,R);}
   break;}
 case "inn":house(.08,.08,.92,.65,u*.40,R,true);for(const x of [.18,.66]){post(x,.72,0,u*.25);top(x,.72,x+.16,.91,u*.25,W);}fy(.58,.78,.65,u*.28,u*.38,A,"detail");break;
 case "woodcutter":shed(.08,.09,.63,.66,u*.31);for(let i=0;i<3;i++)box(.67,.14+i*.23,.94,.24+i*.23,0,u*.10,W);crate(.24,.76,.14);break;
 case "hunter":house(.08,.10,.65,.70,u*.29,T);rack(.68,.75,.93);fy(.75,.85,.75,u*.05,u*.20,0xa96850,"detail");break;
 case "quarry":top(.05,.06,.95,.94,.1,0xa18e72);for(let i=0;i<3;i++)crate(.12+i*.22,.67,.16,0,u*.15,S);
   post(.22,.27,0,u*.65);post(.72,.27,0,u*.65);beam(.22,.29,.72,.29,u*.65,u*.65);beam(.22,.29,.72,.29,u*.20,u*.65);beam(.52,.30,.83,.65,u*.65,u*.50);beam(.83,.65,.83,.65,u*.50,u*.18,D);break;
 case "iron-mine":stone(.10,.12,.85,.72,u*.24);door(.23,.66,.72,u*.22);post(.14,.73,0,u*.41);post(.70,.73,0,u*.41);beam(.14,.73,.70,.73,u*.40,u*.40);for(let i=0;i<3;i++)crate(.12+i*.23,.82,.12,0,u*.10,M);break;
 case "pitch-worker":circle(.53,.56,.40,.34,.2,D);post(.15,.16,0,u*.36);post(.79,.16,0,u*.36);beam(.15,.16,.79,.16,u*.36,u*.36);barrel(.22,.77);barrel(.81,.77);break;
 case "ox-tether":fence(.14,.12,.86,.88);post(.5,.5,0,u*.27);box(.33,.56,.70,.73,0,u*.16,0x78563c);box(.62,.49,.79,.66,0,u*.18,0x8c694b);break;
 case "market":house(.12,.09,.86,.58,u*.33,S,true);shed(.08,.58,.92,.92,u*.23,0xb27755);for(let i=0;i<3;i++)crate(.15+i*.26,.70,.15,0,u*.12,A);break;
 case "apple-orchard":field(0x567743);for(const y of [.24,.54,.79])for(const x of [.24,.52,.79]){post(x,y,0,u*.13);cylinder(x,y,.105,.105,u*.08,u*.24,G,8);circle(x+.025,y,.018,.018,u*.24+.1,0xb8543c,6);}break;
 case "wheat-farm":field(0xc5a654);house(.09,.09,.32,.32,u*.17,T);break;
 case "hop-farm":field(G);for(const x of [.17,.43,.69,.86]){post(x,.20,0,u*.23);post(x,.78,0,u*.23);beam(x,.20,x,.78,u*.23,u*.23,G);}break;
 case "dairy-farm":top(.05,.05,.95,.95,.1,G);shed(.08,.08,.88,.42,u*.23);fence();for(const x of [.25,.63]){box(x,.56,x+.18,.70,0,u*.11,0xd4c8ad);box(x+.13,.53,x+.22,.64,0,u*.14,W);}break;
 case "mill":{
   const h=u*.70;for(const x of [.22,.72])for(const y of [.20,.72])post(x,y,0,h);
   beam(.22,.74,.72,.74,0,h);beam(.72,.74,.22,.74,0,h);beam(.74,.20,.74,.74,h,0);
   box(.22,.20,.78,.78,h,h+u*.22,W);gable(.20,.20,.80,.80,h+u*.22,h+u*.34,T);
   const cx=.5,cy=.81,z=h+u*.15;for(const [dx,dz] of [[-.40,0],[.40,0],[0,u*.43],[0,-u*.43]]){const bx=dz===0?0:.027,bz=dx===0?0:u*.035;poly("detail",[[cx-bx,cy,z-bz],[cx+dx-bx,cy,z+dz-bz],[cx+dx+bx,cy,z+dz+bz],[cx+bx,cy,z+bz]],A);}
   fy(.46,.54,cy,z-2,z+2,D,"detail");break;}
 case "bakery":shed(.08,.10,.92,.78,u*.34,T);stone(.55,.18,.85,.55,u*.24);door(.62,.77,.55,u*.15);chimney(.63,.24,u*.24);crate(.15,.72,.18,0,u*.12,A);break;
 case "brewery":house(.08,.08,.88,.65,u*.31,T);barrel(.23,.78);barrel(.50,.78);barrel(.77,.78);break;
 case "bowyer":shed(.09,.09,.90,.70,u*.31);rack();poly("detail",[[.22,.71,u*.08],[.36,.71,u*.24],[.50,.71,u*.08],[.36,.71,u*.19]],A);break;
 case "poleturner":shed(.09,.09,.88,.67,u*.31);rack();for(let i=0;i<3;i++)beam(.17+i*.20,.79,.30+i*.20,.79,0,u*.34,A);break;
 case "blacksmith":stone(.08,.08,.61,.66,u*.29);gable(.08,.08,.61,.66,u*.29,u*.45,R);chimney(.39,.20,u*.34);crate(.66,.62,.18,0,u*.10,M);circle(.77,.33,.13,.13,.1,0xb35e35);break;
 case "armourer":house(.08,.08,.88,.68,u*.32,R,true);rack();for(const x of [.25,.50,.75])poly("detail",[[x-.06,.72,u*.21],[x+.06,.72,u*.21],[x+.05,.72,u*.12],[x,.72,u*.07],[x-.05,.72,u*.12]],M);break;
 case "tanner":shed(.09,.09,.91,.62,u*.31);rack(.13,.76,.85);fy(.22,.76,.76,u*.07,u*.23,0x9c7047,"detail");break;
 case "mercenary-post":case "mercenary-camp":tent(.08,.10,.58,.80,u*.34,0xb78d63);tent(.61,.20,.92,.68,u*.25,0xd4b478);post(.76,.80,0,u*.43);fy(.78,.93,.80,u*.29,u*.42,R,"detail");break;
 case "engineer-guild":shed(.08,.09,.92,.69,u*.32);post(.20,.78,0,u*.36);post(.78,.78,0,u*.36);beam(.20,.78,.78,.78,0,u*.36);beam(.78,.78,.20,.78,0,u*.36);break;
 case "diggers-guild":house(.10,.08,.68,.69,u*.30,T);circle(.77,.77,.15,.13,.15,D);beam(.67,.76,.87,.76,0,u*.30,W);break;
 case "stables":shed(.08,.08,.92,.55,u*.34);fence(.08,.56,.92,.94);for(const x of [.20,.42,.64,.82])post(x,.58,0,u*.16);break;
 case "dog-kennel":fence();shed(.12,.13,.86,.49,u*.25);for(let i=0;i<5;i++)post(.15+i*.17,.87,0,u*.23);break;
 case "apothecary":house(.09,.09,.90,.69,u*.33,G,true);for(const x of [.20,.45,.70])crate(x,.76,.15,0,u*.07,G);cross(.76,.70,u*.22);break;
 case "well":cylinder(.5,.5,.31,.31,0,u*.19,S);circle(.5,.5,.23,.23,u*.19+.1,0x315563);post(.15,.44,0,u*.46);post(.79,.44,0,u*.46);beam(.15,.44,.79,.44,u*.46,u*.46);break;
 case "water-pot":cylinder(.5,.5,.37,.37,0,u*.44,0x996c49);circle(.5,.5,.27,.27,u*.44+.1,0x416b7a);break;
 case "oil-cauldron":case "braizer":cylinder(.5,.5,.30,.30,0,u*.24,M);circle(.5,.5,.24,.24,u*.24+.1,type==="braizer"?0xc76632:D);break;
 case "good":case "good-things":top(.07,.07,.93,.93,.1,G);top(.43,.08,.57,.92,.2,S);top(.08,.43,.92,.57,.2,S);for(const x of [.22,.78])for(const y of [.22,.78])cylinder(x,y,.12,.12,0,u*.15,G,8);break;
 case "bad":case "bad-things":post(.25,.32,0,u*.65);post(.72,.32,0,u*.65);beam(.25,.32,.72,.32,u*.65,u*.65);beam(.52,.32,.52,.32,u*.65,u*.40,D);break;
 case "stairs":for(let i=0;i<5;i++)box(.13,.10+i*.16,.87,.26+i*.16,0,(5-i)*u*.10,S);break;
 case "wolf-pit":case "tar-pit":top(.08,.08,.92,.92,.1,type==="tar-pit"?D:0x6a5842);if(type==="wolf-pit")for(let i=0;i<3;i++)top(.12+i*.27,.10,.18+i*.27,.90,.2,W);break;
 case "wall-high":case "wall-low":{const h=u*(type==="wall-high"?1.0:.52);stone(.02,.02,.98,.98,h);for(const x of [.08,.40,.72])box(x,.78,x+.20,.97,h,h+u*.15,S);break;}
 case "gate-small":case "gate-large":{const h=u*(type==="gate-large"?1.15:.88);stone(.02,.06,.24,.94,h);stone(.76,.06,.98,.94,h);box(.24,.06,.76,.94,h*.76,h,S);if(!open)fy(.24,.76,.92,0,h*.76,W,"door");else{box(.24,.12,.30,.65,0,h*.72,W);box(.70,.12,.76,.65,0,h*.72,W);}break;}
 case "bridge":case "drawbridge":{if(type==="drawbridge"&&!open){fy(.12,.88,.14,0,u*.75,W,"door");}else{box(.06,.01,.94,.99,0,u*.06,W);for(let i=0;i<7;i++)top(.06,.04+i*.13,.94,.10+i*.13,u*.06+.1,shade(W,15));}break;}
 case "moat":case "moat-plan":top(.02,.02,.98,.98,.1,type==="moat"?0x365966:0x557378);for(let i=0;i<3;i++)top(.12,.18+i*.29,.88,.21+i*.29,.2,0x799aa0);break;
 }
 const model:BuildingGeometrySpec={width,depth,height:deck??height,surfaces,platforms:[]};
 cache.set(key,model);return model;
}
