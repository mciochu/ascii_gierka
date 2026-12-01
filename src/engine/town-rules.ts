export const TOWN_BUILD_COSTS = {
  hovel: { wood: 6, gold: 0 }, chapel: { wood: 0, gold: 250 },
  church: { wood: 0, gold: 500 }, cathedral: { wood: 0, gold: 1000 },
  inn: { wood: 20, gold: 100 }, good: { wood: 0, gold: 20 }, bad: { wood: 0, gold: 40 },
  "mercenary-camp": { wood: 0, gold: 150 }
};

export const WATCHTOWER_COST = {wood:70,stone:30,gold:0};
export const WATCHTOWER_HEALTH=100;
export function calculateRepairCost(construction:{wood:number;stone:number;gold:number},health:number,maxHealth:number){
 if(!Number.isFinite(health)||!Number.isFinite(maxHealth)||health<=0||health>=maxHealth)return;
 const damage=1-health/maxHealth;
 const cost={wood:Math.ceil(construction.wood*damage/2),stone:Math.ceil(construction.stone*damage/2),gold:Math.ceil(construction.gold*damage/2)};
 if(!cost.wood&&!cost.stone&&!cost.gold)cost.stone=1;
 return cost;
}
