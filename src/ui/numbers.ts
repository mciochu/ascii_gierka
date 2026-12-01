/** Display numbers only. Never feed these rounded values into the simulation. */
const integerFormat=new Intl.NumberFormat("pl-PL",{maximumFractionDigits:0});
function format(value:number):string {
  return Number.isFinite(value)?integerFormat.format(value===0?0:value):"—";
}
/** Available resources are whole spendable units, not a rounded-up promise. */
export function wholeStock(value:number):string {
  return format(Math.floor(Math.max(0,value)));
}
export function wholeNumber(value:number):string {
  return format(Math.sign(value)*Math.round(Math.abs(value)));
}
export function signedWhole(value:number):string {
  const rounded=Math.sign(value)*Math.round(Math.abs(value));
  return (rounded>0?"+":"")+format(rounded);
}
/** Keep injured and living objects distinguishable from full health and death. */
export function healthPercent(percent:number):string {
  return format(percent<=0?0:percent>=100?100:Math.max(1,Math.min(99,Math.round(percent))));
}
export function wholeProgress(percent:number):string {
  return format(Math.floor(Math.max(0,Math.min(100,percent))));
}
export function displaySaveDate(value:unknown):string {
  if(typeof value!=="string")return "nieznanej daty";
  const date=new Date(value);
  return Number.isFinite(date.getTime())?date.toLocaleString("pl-PL",{year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit"}):"nieznanej daty";
}
