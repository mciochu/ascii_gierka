import {createActionIcon} from "./action-icons";
import {amount,costRows,type ActionCost} from "../engine/action-costs";
import {STOCK_LABELS,type Stock} from "../engine/game-definitions";
export function renderCost(container:HTMLElement,cost:ActionCost,stock:Stock,detail=false,count=1){
 const rows=costRows(cost,stock,count);container.replaceChildren();container.className=detail?"cost-details":"cost-strip";
 if(!rows.length){container.textContent="Bez kosztu";return;}
 for(const r of rows){const chip=document.createElement("span");chip.className="cost-chip";chip.classList.toggle("missing",r.missing>1e-8);
 chip.dataset.resource=r.resource;chip.dataset.required=String(r.required);chip.dataset.missing=String(r.missing);
 const text=document.createElement("span");text.textContent=detail?STOCK_LABELS[r.resource]+" "+amount(r.available)+"/"+amount(r.required)+(r.missing>0?" (−"+amount(r.missing)+")":""):amount(r.required)+(r.missing>0?" (−"+amount(r.missing)+")":"");
 chip.title=STOCK_LABELS[r.resource]+": "+amount(r.required)+" · masz "+amount(r.available)+(r.missing>0?" · brakuje "+amount(r.missing):"");
 chip.append(createActionIcon("res:"+r.resource),text);container.append(chip);}
}
