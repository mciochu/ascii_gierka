const PREFIXES=["Srebrny","Złoty","Żelazny","Czarny","Biały","Dzielny","Mężny","Cichy","Pustynny","Północny"];
const TITLES=["Rycerz","Kruk","Sokół","Wilk","Hrabia","Strażnik","Łucznik","Wędrowiec","Kasztelan","Giermek"];
export const NICK_KEY="dominium.multiplayer.nickname.v1";
export function validNickname(value:string):boolean{
  const nick=value.trim().replace(/\s+/gu," ");
  return nick.length>=2&&nick.length<=24&&!/[\p{Cc}\p{Cf}]/u.test(nick);
}
export function generateNickname(random:()=>number=Math.random):string{
  return PREFIXES[Math.floor(random()*PREFIXES.length)]+" "+TITLES[Math.floor(random()*TITLES.length)]+(100+Math.floor(random()*900));
}
export function saveNickname(storage:Pick<Storage,"setItem">|undefined,value:string):boolean{
  if(!validNickname(value))return false;
  try{storage?.setItem(NICK_KEY,value.trim().replace(/\s+/gu," "));}catch{/* Private browsing/storage disabled. */}
  return true;
}
export function loadNickname(storage:Pick<Storage,"getItem"|"setItem">|undefined):string{
  try{const saved=storage?.getItem(NICK_KEY);if(saved&&validNickname(saved))return saved;}catch{/* Storage disabled. */}
  const nick=generateNickname();saveNickname(storage,nick);return nick;
}
