export type PublicKey={kty:'EC';crv:'P-256';x:string;y:string};
export type SigningKey={publicKey:PublicKey;sign:(payload:string)=>Promise<string>};
