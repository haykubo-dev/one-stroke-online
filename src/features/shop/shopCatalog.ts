export type ItemType = 'stamina' | 'hint' | 'undo';
export type ItemOffer = { id:string; cost:number; items:Partial<Record<ItemType,number>> };
export const itemOffers: readonly ItemOffer[] = [
 {id:'stamina_1',cost:5,items:{stamina:1}}, {id:'hint_1',cost:10,items:{hint:1}}, {id:'undo_1',cost:5,items:{undo:1}},
];
// Preview target prices only; StoreKit localized prices take precedence in the signed app.
export const luxOffers = [
 {id:'lux_pack_100',base:100,bonus:0,previewYen:500}, {id:'lux_pack_210',base:200,bonus:10,previewYen:1000}, {id:'lux_pack_440',base:400,bonus:40,previewYen:2000},
] as const;
export const adOffers = [{id:'remove_ads',days:null,previewYen:1000}] as const;
