// Formal LUX exchange must use the authenticated server API. Preview cannot exchange.
export function exchangeOffer(_id:string):boolean { throw Error('ONLINE_EXCHANGE_NOT_ENABLED'); }
