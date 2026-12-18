const animals = ['dog','cat','rabbit','fox','bear','panda','koala','tiger','lion','wolf','penguin','owl','frog','hamster','monkey','raccoon','cow','pig','elephant','otter'] as const;
export const avatarIds = [...animals];
const colors=['#c99563','#e7b57b','#eee3ec','#ef9650','#a47759','#fafafa','#aab5c6','#efad55','#dba54d','#a1a9bb','#e6edf5','#c59a70','#92ce81','#e6b88b','#b88863','#a6a8b6','#f5eee5','#efa6bb','#a6b4cc','#a77b60'];
export function avatarSvg(id:string):string {
 const legacy=['default','triangle','orbit','star','hexagon'];
 const found=animals.findIndex(a=>a===id);const i=found>=0?found:Math.max(0,legacy.indexOf(id));
 const c=colors[i];const point=[1,3,7,9].includes(i);const ear=i===2?'<ellipse cx="14" cy="10" rx="5" ry="10"/><ellipse cx="26" cy="10" rx="5" ry="10"/>':point?'<path d="M5 19 5 3 17 13M23 13 35 3 35 19Z"/>':i===10? '': '<circle cx="8" cy="13" r="7"/><circle cx="32" cy="13" r="7"/>';
 const marks=i===5||i===15?'<ellipse cx="13" cy="21" rx="6" ry="5" fill="#454052"/><ellipse cx="27" cy="21" rx="6" ry="5" fill="#454052"/>':i===7?'<path d="M15 8l5 8 5-8M5 19l7 3M35 19l-7 3" stroke="#70432c" stroke-width="2" fill="none"/>':i===16?'<path d="M5 13Q17 8 16 18T5 25Z" fill="#635b60"/>':'';
 const muzzle=i===18?'<path d="M17 25v10q3 6 8 0" stroke="#78869e" stroke-width="5" fill="none" stroke-linecap="round"/>':i===10||i===11?'<path d="M16 25h8l-4 5Z" fill="#e8aa51"/>':i===17||i===16?'<ellipse cx="20" cy="28" rx="9" ry="5" fill="#e997ad"/><circle cx="17" cy="28" r="1"/><circle cx="23" cy="28" r="1"/>':'<ellipse cx="20" cy="28" rx="8" ry="6" fill="#fff1df"/><path d="M17 25h6l-3 3Z" fill="#493943"/><path d="M16 30q4 4 8 0" fill="none" stroke="#493943" stroke-linecap="round"/>';
 return `<svg viewBox="0 0 40 40" aria-hidden="true"><g fill="${i===5?'#454052':c}">${ear}</g>${i===8?'<circle cx="20" cy="22" r="19" fill="#a46b36"/>':''}<ellipse cx="20" cy="23" rx="16" ry="15" fill="${c}"/>${marks}<g fill="#30283a"><circle cx="13" cy="21" r="2"/><circle cx="27" cy="21" r="2"/></g>${muzzle}</svg>`;
}
