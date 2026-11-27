import {lesson,type Experiment,type Hop} from './unit.ts'
import type {Exercise} from '../exercises'
export interface Worked {
 slug:string;title:string;overview:string;why:string;inside:string;operate:string;failure:string;trade:string;terms:string[];
 goals:string[];actors:string[];normal:Hop[];variation:string;alternate:Hop[];
 experiment:Experiment;quiz:[string,string[],number,string];exercise:Exercise;challenge:string;summary:string;supplement?:[string,string]
}
export function worked(w:Worked){return lesson({...w,internal:w.inside,production:w.operate,tradeoff:w.trade,takeaway:w.summary,mechanism:{actors:w.actors,normal:w.normal,variation:w.variation,changed:w.alternate}})}
