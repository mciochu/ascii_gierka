/** The same tile geometry is used by construction, navigation, inventory and art.
 * A new 5×5 stockpile is four 2×2 bays around one open cross.
 * A saved even-sized module keeps a symmetric two-cell aisle, never expands over neighbours.
 */
export const STOCKPILE_FOOTPRINT={width:5,height:5} as const;
export function stockpileBaySize(width:number,height:number){return {width:Math.max(1,Math.floor((width-1)/2)),height:Math.max(1,Math.floor((height-1)/2))};}
export function stockpileBayAt(width:number,height:number,x:number,y:number):number|undefined{
 if(width<3||height<3)return undefined;
 const b=stockpileBaySize(width,height),left=x<b.width,right=x>=width-b.width,top=y<b.height,bottom=y>=height-b.height;
 return (left||right)&&(top||bottom)?(right?1:0)+(bottom?2:0):undefined;
}
export function stockpileBayCenter(width:number,height:number,slot:number){
 const b=stockpileBaySize(width,height);
 return {x:(slot%2?1:-1)*(width-b.width)*12.5,y:(slot>=2?1:-1)*(height-b.height)*12.5};
}
export function stockpileAisle(width:number,height:number,x:number,y:number):boolean{
 return width>=3&&height>=3&&stockpileBayAt(width,height,x,y)===undefined;
}
