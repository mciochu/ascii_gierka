/** Deterministic AI participant. Every effect is produced by a normal player
 * command; no resources, population or units can be granted here. */
export function advanceSessionAI(view,submit){
 const own=view.players[view.self],entities=view.entities.filter(e=>e.side===view.self);
 const buildings=entities.filter(e=>e.kind==="building"),units=entities.filter(e=>e.kind==="unit"&&e.type!=="lord");
 const keep=buildings.find(e=>e.type==="keep");if(!keep)return;
 const enemy=view.entities.find(e=>e.side!==view.self&&e.type==="lord");
 if(own.economy&&own.economy.tax!=="none"&&own.popularity<55)submit({type:"set-tax",tax:"none"});
 if(own.economy&&own.economy.ration!==1&&own.stock.apples>30)submit({type:"set-ration",ration:1});
 let type;
 if(own.housing-own.population<3)type="hovel";
 else if(!buildings.some(b=>b.type==="woodcutter"))type="woodcutter";
 else if(!buildings.some(b=>b.type==="apple-orchard"))type="apple-orchard";
 else if(!buildings.some(b=>b.type==="bowyer"))type="bowyer";
 else if(!buildings.some(b=>b.type==="poleturner"))type="poleturner";
 else if(!buildings.some(b=>b.type==="market"))type="market";
 else if(!buildings.some(b=>b.type==="watchtower"))type="watchtower";
 else if(!buildings.some(b=>b.type==="engineer-guild")&&own.stock.gold>=180&&own.stock.wood>=100)type="engineer-guild";
 if(type){
  let built=false;
  for(let r=125;r<=575&&!built;r+=50)for(let i=0;i<16&&!built;i++){
   const a=i*Math.PI/8;
   built=submit({type:"build",building:type,x:keep.x+Math.cos(a)*r,y:keep.y+Math.sin(a)*r});
  }
 }
 const barracks=buildings.find(b=>b.type==="barracks");
 if(barracks&&own.population>own.employed&&units.length<36){
  if(own.stock.bow>=1&&own.stock.gold>=12)submit({type:"recruit",building:barracks.id,unit:"archers"});
  else if(own.stock.spear>=1)submit({type:"recruit",building:barracks.id,unit:"spearmen"});
 }
 const guild=buildings.find(b=>b.type==="engineer-guild");
 const engineer=units.find(u=>u.type==="engineers"&&!u.siegeJobId);
 if(engineer&&own.stock.wood>=60&&own.stock.gold>=100)submit({type:"construct-siege",engineer:engineer.id,machine:"catapult"});
 else if(guild&&own.population-own.employed>=2&&own.stock.gold>=130&&!units.some(u=>u.type==="engineers"||u.type==="catapult"))submit({type:"recruit",building:guild.id,unit:"engineers"});
 const threat=view.entities.find(e=>e.side!==view.self&&e.kind==="unit"&&Math.hypot(e.x-keep.x,e.y-keep.y)<350);
 if(threat&&units.length)submit({type:"attack",ids:units.map(u=>u.id),target:threat.id});
 else if(enemy&&units.length>=15&&view.tick%300===0){const ready=units.filter(u=>!u.siegeJobId&&!u.siegeBuildRemaining&&u.type!=="engineers");const siege=ready.filter(u=>["catapult","trebuchet","ram"].includes(u.type)),army=ready.filter(u=>!siege.includes(u));if(army.length)submit({type:"attack",ids:army.map(u=>u.id),target:enemy.id});const keepTarget=view.entities.find(e=>e.side===enemy.side&&e.type==="keep");if(siege.length&&keepTarget)submit({type:"attack",ids:siege.map(u=>u.id),target:keepTarget.id});}
 const damaged=buildings.find(e=>e.hp<e.maxHp*0.75);if(damaged)submit({type:"repair",building:damaged.id});
}
