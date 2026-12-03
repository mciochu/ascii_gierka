const balanced = Object.freeze({
 id:"balanced-v1", name:"Lord zrównoważony", version:1,
 personality:Object.freeze({aggression:.5,defensiveness:.6,economicFocus:.7,riskTolerance:.4,expansion:.5,siegePreference:.5,tradePreference:.4,retreatThreshold:.35}),
 army:Object.freeze({light:.20,heavy:.25,archer:.20,crossbow:.15,cavalry:.15,special:.05}),
 workers:3,
});

export const profiles = Object.freeze({[balanced.id]:balanced});
export const difficulties = Object.freeze(Object.fromEntries([
 ["easy",12,28,58,150,12,2], ["normal",5,15,32,110,24,3],
 ["hard",5,12,26,95,32,4], ["expert",4,10,23,85,40,5], ["master",3,8,19,75,48,6],
].map(([id,threat,tactics,economy,strategy,placement,attempts]) =>
 [id,Object.freeze({threat,tactics,economy,strategy,placement,attempts,routeProbes:attempts-1,adaptive:id!=="easy"})])));

export function createAIState(config={},seat=0){
 const profile=config.profile??"balanced-v1",difficulty=config.difficulty??"normal";
 const workerReserve=config.workerReserve??profiles[profile]?.workers;
 if(!Object.hasOwn(profiles,profile)||!Object.hasOwn(difficulties,difficulty)||!Number.isSafeInteger(workerReserve)||workerReserve<1||workerReserve>24)throw new RangeError("Nieobsługiwany profil lub poziom AI.");
 return {profile,version:profiles[profile].version,difficulty,workerReserve,goal:"develop",threat:0,tasks:[],sequence:0,
  next:{threat:1,tactics:1+seat,economy:1+seat*3,strategy:1+seat*5},operations:{}};
}

export function validAIState(state){
 const number=n=>Number.isSafeInteger(n)&&n>=0;
 const point=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y);
 const finiteRecord=o=>o&&typeof o==="object"&&!Array.isArray(o)&&Object.values(o).every(Number.isFinite);
 const ids=a=>Array.isArray(a)&&a.length<=500&&a.every(id=>typeof id==="string");
 return state&&Object.hasOwn(profiles,state.profile)&&state.version===profiles[state.profile].version&&
  Object.hasOwn(difficulties,state.difficulty)&&["develop","defend","prepare","attack","battle","fortify","regroup","siege"].includes(state.goal)&&
  (state.workerReserve===undefined||number(state.workerReserve)&&state.workerReserve>=1&&state.workerReserve<=24)&&
  number(state.threat)&&state.threat<=5&&number(state.sequence)&&
  ["threat","tactics","economy","strategy"].every(key=>number(state.next?.[key]))&&
  Array.isArray(state.tasks)&&state.tasks.length<=72&&state.tasks.every(t=>t&&typeof t.key==="string"&&number(t.id)&&
   ["queued","blocked","running","done","failed"].includes(t.status)&&typeof t.lane==="string"&&Number.isFinite(t.priority)&&number(t.attempts)&&
   number(t.ready)&&number(t.updated)&&t.command&&typeof t.command.type==="string")&&
  (state.castleFront===undefined||point(state.castleFront))&&
  (state.castleLayout===undefined||[-11,-14,-15,-16,-17].includes(state.castleLayout?.rear)&&[-5,-6,-7].includes(state.castleLayout?.north)&&[5,6,7,9,12].includes(state.castleLayout?.south))&&
  (state.attackAgain===undefined||number(state.attackAgain))&&(state.nextCastle===undefined||number(state.nextCastle))&&
  (state.economySample===undefined||number(state.economySample?.tick)&&finiteRecord(state.economySample.stock)&&finiteRecord(state.economySample.produced))&&
  state.operations&&Object.entries(state.operations).every(([role,op])=>["raid","guard","screen","platform","scout"].includes(role)&&
   op&&ids(op.ids)&&["rally","march","engage","retreat","hold"].includes(op.phase)&&number(op.since)&&
   (op.home===undefined||point(op.home))&&(op.initial===undefined||Number.isFinite(op.initial)&&op.initial>=0)&&
   (op.point===undefined||point(op.point))&&(op.target===undefined||typeof op.target==="string"));
}
