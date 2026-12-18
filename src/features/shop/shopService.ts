import { playerManager } from '../player/playerManager';
import { itemOffers } from './shopCatalog';
export function exchangeOffer(id:string):boolean {
 const offer=itemOffers.find(o=>o.id===id);
 if(!offer)throw Error('Unknown offer');
 return playerManager.exchangePack(offer.items,offer.cost);
}
