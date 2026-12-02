import { Container, Graphics } from "pixi.js";

/** Geometry is expressed in world units; a keep occupies 5 x 25 cells.
 * The camera supplies the dimetric projection. Raising both world axes by the
 * same amount projects vertically in 2.5D, and remains legible in flat mode.
 */
export function drawVectorKeep(parent: Container, enemy: boolean): Graphics {
  const art = new Graphics();
  art.label = "keep-vector-geometry";
  art.eventMode = "none";
  const edge = 0xa6a59a, detail = 0x777a72;
  const roof = 0x303630, south = 0x202520, east = 0x151b18;
  const accent = enemy ? 0xc47667 : 0xd8bc80;
  const face = (points: number[], fill: number, outline = edge, width = 1.15) => {
    art.poly(points).fill(fill).stroke({color:outline,width,join:"round"});
  };
  const line = (points: number[], color = detail, width = 0.8) => {
    art.moveTo(points[0]!,points[1]!);
    for(let i=2;i<points.length;i+=2) art.lineTo(points[i]!,points[i+1]!);
    art.stroke({color,width,cap:"round",join:"round"});
  };
  const block = (x:number,y:number,w:number,d:number,h:number,top=roof) => {
    const a=x-h,b=y-h,c=x+w-h,e=y+d-h;
    face([a,e,c,e,x+w,y+d,x,y+d],south);
    face([c,b,c,e,x+w,y+d,x+w,y],east);
    face([a,b,c,b,c,e,a,e],top);
    // A restrained course line on each exposed stone face.
    if(h>=8){
      line([a+h/2,e+h/2,c+h/2,e+h/2]);
      line([c+h/2,b+h/2,c+h/2,e+h/2]);
    }
  };
  const crown = (x:number,y:number,w:number,d:number,h:number) => {
    const a=x-h,b=y-h;
    for(let i=0;i<3;i++){
      const p=i*(w-5)/2;
      block(a+p,b,w>=30?6:5,5,3);
      block(a+p,b+d-5,w>=30?6:5,5,3);
    }
    block(a,b+(d-5)/2,5,5,3);
    block(a+w-5,b+(d-5)/2,5,5,3);
    block(a+w-5,b,5,5,3);
    block(a+w-5,b+d-5,5,5,3);
  };
  const tower = (x:number,y:number) => {
    block(x,y,21,21,11);
    crown(x,y,21,21,11);
    const a=x-11,b=y+21-11;
    face([a+9,b+3,a+12,b+3,a+15,b+6,a+12,b+6],0x080c0a,detail,0.65);
  };
  // Foundation, rear curtain wall and rear towers.
  face([-45,-41,55,-41,55,55,-45,55],0x101712,0x697168,1.15);
  face([-37,-33,47,-33,47,47,-37,47],0x1b221c,0x515e50,0.8);
  block(-34,-33,68,9,7);
  block(-35,-29,9,66,7);
  tower(-42,-33);
  tower(31,-33);
  // High rectangular donjon, parapet and roof inset.
  block(-16,-11,48,46,19,0x3e4540);
  face([-30,-25,7,-25,7,10,-30,10],0x262e29,detail,0.85);
  crown(-16,-11,48,46,19);
  // Narrow windows on the two exposed faces.
  for(const p of [0,14,28]){
    const x=-29+p,y=20;
    face([x,y,x+3,y,x+9,y+6,x+6,y+6],0x080c0a,detail,0.65);
  }
  for(const p of [0,13,26]){
    const x=17,y=-23+p;
    face([x,y,x,y+3,x+6,y+9,x+6,y+6],0x080c0a,detail,0.65);
  }
  // Banner is the only strong faction accent, not a full recolour.
  face([-17,23,-7,23,2,32,-3,34,-8,32],accent,accent,0.65);
  line([-12,24,-3,33],0x35362d,1.1);
  // Near curtain walls and corner towers, drawn in depth order.
  block(37,-15,9,57,7);
  block(-22,38,28,8,7);
  block(13,38,22,8,7);
  // Recessed gate and stone lintel.
  face([0,31,13,31,20,38,20,46,7,46,0,39],0x080c0a,edge,1);
  line([3,35,13,35,17,39],detail,0.9);
  tower(-42,30);
  tower(31,30);
  parent.addChild(art);
  return art;
}
