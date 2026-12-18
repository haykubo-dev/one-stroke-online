/** Native select remains the value source; custom menu supplies presentation. */
export function enhanceSelect(select: HTMLSelectElement, category = ''): void {
 const wrap=document.createElement('div'); wrap.className='rec-select'+(category?' rec-select-feature':'');
 select.before(wrap); wrap.append(select); select.hidden=true;
 const trigger=document.createElement('button'); trigger.type='button'; trigger.className='rec-select-trigger'; trigger.setAttribute('aria-label',select.getAttribute('aria-label')||'Select'); trigger.setAttribute('aria-expanded','false');
 const menu=document.createElement('div'); menu.className='rec-select-menu'; menu.hidden=true;
 wrap.append(trigger,menu);
 const colors:Record<string,string>={ALL:'#ff80b6',VECTOR:'#ff80b6',SEQUENCE:'#ffd166',ACCESS:'#8de0c2',PORTAL:'#63e6dc',NEXUS:'#c4a1ff',DAILY:'#ffe2a3',ENDLESS:'#ffe2a3'};
 const close=()=>{menu.hidden=true;trigger.setAttribute('aria-expanded','false');};
 const sync=()=>{const label=select.selectedOptions[0]?.textContent||'';trigger.replaceChildren();if(category){const caption=document.createElement('small');caption.textContent=category;trigger.append(caption);}const text=document.createElement('span');text.textContent=label;trigger.append(text);const arrow=document.createElement('i');arrow.className='rec-chevron';trigger.append(arrow);wrap.style.setProperty('--select-tone',colors[select.value]||'#c5a0f5');menu.querySelectorAll('button').forEach((b,i)=>b.setAttribute('aria-pressed',String(i===select.selectedIndex)));};
 Array.from(select.options).forEach((option,i)=>{const b=document.createElement('button');b.type='button';b.textContent=option.textContent;b.onclick=()=>{select.selectedIndex=i;select.dispatchEvent(new Event('change',{bubbles:true}));close();trigger.focus();};menu.append(b);});
 trigger.onclick=()=>{if(!menu.hidden){close();return;}wrap.closest('.records-panel')?.querySelectorAll<HTMLButtonElement>('.rec-select-trigger[aria-expanded="true"]').forEach(b=>{if(b!==trigger)b.click();});menu.hidden=false;trigger.setAttribute('aria-expanded','true');};
 wrap.addEventListener('focusout',e=>{if(!wrap.contains(e.relatedTarget as Node))close();});
 wrap.addEventListener('keydown',e=>{if(e.key==='Escape'){close();trigger.focus();}if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();if(menu.hidden)trigger.click();const buttons=Array.from(menu.querySelectorAll('button'));const i=buttons.indexOf(document.activeElement as HTMLButtonElement);buttons[(i+(e.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length]?.focus();}});
 select.addEventListener('change',sync);sync();
}
