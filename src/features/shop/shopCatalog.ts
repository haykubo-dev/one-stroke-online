export type ItemType = 'stamina' | 'hint' | 'undo';
export type ItemOffer = { id:string; cost:number; items:Partial<Record<ItemType,number>> };
export const itemOffers: readonly ItemOffer[] = [
 {id:'stamina',cost:50,items:{stamina:5}}, {id:'hint',cost:100,items:{hint:5}}, {id:'undo',cost:100,items:{undo:5}},
 {id:'boost',cost:400,items:{stamina:10,hint:10,undo:10}},
];
// Preview prices only. Replace with localized store prices when billing is connected.
export const gemOffers = [
 {id:'gem_100',base:100,bonus:0,previewYen:160}, {id:'gem_300',base:300,bonus:30,previewYen:480},
 {id:'gem_600',base:600,bonus:90,previewYen:960}, {id:'gem_1000',base:1000,bonus:200,previewYen:1600},
 {id:'gem_2000',base:2000,bonus:600,previewYen:3200}, {id:'gem_5000',base:5000,bonus:2000,previewYen:8000},
] as const;
export const adOffers = [{id:'ad_7',days:7,previewYen:160},{id:'ad_30',days:30,previewYen:480},{id:'ad_lifetime',days:null,previewYen:1200}] as const;
