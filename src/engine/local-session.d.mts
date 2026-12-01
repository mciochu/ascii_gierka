import type {MatchSnapshot,MatchCommand} from "./game-definitions.ts";
import type {ScenarioConfig} from "../maps/session-scenarios.ts";
export interface SessionParticipant {id:string;nick:string;controller?:"human"|"ai"}
export interface LocalSession {snapshot():MatchSnapshot;advance(timestamp:number):void;command(command:MatchCommand):MatchSnapshot;commandFor(side:number,command:MatchCommand):void;checkpoint():unknown}
export function createLocalSession(players:SessionParticipant[],options?:{self?:number;now?:number;scenario?:ScenarioConfig;checkpoint?:unknown}):LocalSession;
