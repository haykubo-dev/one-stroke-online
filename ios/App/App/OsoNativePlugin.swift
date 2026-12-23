import Foundation
import Capacitor
import Security
import CryptoKit
import Darwin
import StoreKit
import AuthenticationServices

// Production bridge for the current DEV build. No token or private key crosses the JS bridge.
@objc(OsoNativePlugin)
public final class OsoNativePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "OsoNativePlugin"
    public let jsName = "OsoNative"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "configure", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "prepareStorage", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "verifyStorage", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "readPreferences", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "writePreferences", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "key", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "sign", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "appleAuthorize", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "readAccountJournal", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "beginAccountJournal", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cancelAccountJournal", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "finishAccountJournal", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "refresh", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "beginAuth", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "completeAuth", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "invalidateAccess", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "request", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "fetchRankingPack", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "competitionClock", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "storeProducts", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "storePurchase", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "storeUnfinished", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "storeRestore", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "storeFinish", returnType: CAPPluginReturnPromise)
    ]
    private struct Failure: Error { let code: String }
    private struct Configuration: Equatable {
        let api: String
        let pool: String
        let client: String
        let rankingBucket: String?
        let economyEnabled: Bool
        let purchaseEnabled: Bool
        let accountEnabled: Bool
        var namespace: String {
            SHA256.hash(data: Data("\(api)|\(pool)|\(client)".utf8)).map { String(format:"%02x", $0) }.joined()
        }
    }
    private struct Pending {
        let playerId: String
        let username: String
        let session: String
        let payload: String
    }
    private final class NoRedirect: NSObject, URLSessionTaskDelegate {
        func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
            completionHandler(nil)
        }
    }
    private final class HTTPResult: @unchecked Sendable {
        var data: Data?
        var response: URLResponse?
        var error: Error?
    }
    private let queue = DispatchQueue(label: "com.onestrokeonline.native")
    private lazy var http: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 5
        config.timeoutIntervalForResource = 6
        config.httpShouldSetCookies = false
        config.httpCookieStorage = nil
        config.urlCache = nil
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        return URLSession(configuration: config, delegate: NoRedirect(), delegateQueue: nil)
    }()
    private var configuration: Configuration?
    private var pending: Pending?
    private var access: String?
    private var accessPlayerId: String?
    private var accessExpiry: Date?
    private let cognito = "https://cognito-idp.ap-northeast-1.amazonaws.com/"
    private let folderName = "OneStrokeSQLite"
    private let dbNames = Set(["oso_dev_v1SQLite.db","oso_dev_v1.db"])
    private let prefsKey = "oso.dev.preferences.v1"

    private func perform(_ call: CAPPluginCall, _ action: @escaping () throws -> [String: Any]) {
        queue.async {
            do { call.resolve(try action()) }
            catch let e as Failure { call.reject(e.code, e.code) }
            catch { call.reject("NATIVE_PROTOCOL_ERROR", "NATIVE_PROTOCOL_ERROR") }
        }
    }
    private func require(_ condition: Bool, _ error: String = "NATIVE_PROTOCOL_ERROR") throws {
        if !condition { throw Failure(code: error) }
    }
    private func match(_ value: String, _ pattern: String) -> Bool {
        value.range(of: pattern, options: .regularExpression) != nil
    }
    private func config() throws -> Configuration {
        guard let c = configuration else { throw Failure(code: "NATIVE_CONFIG_INVALID") }
        return c
    }
    private func player(_ call: CAPPluginCall) throws -> String {
        guard let id = call.getString("playerId"), match(id, "^[A-Za-z0-9_-]{12}$") else { throw Failure(code:"NATIVE_PROTOCOL_ERROR") }
        return id
    }
    @objc public func configure(_ call: CAPPluginCall) {
        perform(call) {
            guard let api = call.getString("apiOrigin"), self.match(api,"^https://[a-z0-9]+\\.execute-api\\.ap-northeast-1\\.amazonaws\\.com$"),
                  let pool = call.getString("poolId"), self.match(pool,"^ap-northeast-1_[A-Za-z0-9]+$"), pool.count <= 64,
                  let client = call.getString("clientId"), self.match(client,"^[a-z0-9]{20,128}$") else { throw Failure(code:"NATIVE_CONFIG_INVALID") }
            let bucket=call.getString("rankingBucket")
            if let bucket=bucket {try self.require(self.match(bucket,"^oso-dev-ranking-packs-[0-9]{12}-ap-northeast-1$"),"NATIVE_CONFIG_INVALID")}
            let proposed = Configuration(api:api,pool:pool,client:client,rankingBucket:bucket,economyEnabled:call.getBool("economyEnabled") ?? false,purchaseEnabled:call.getBool("purchaseEnabled") ?? false,accountEnabled:call.getBool("accountEnabled") ?? false)
            if let existing = self.configuration { try self.require(existing == proposed,"NATIVE_CONFIG_INVALID") }
            self.configuration = proposed
            if proposed.purchaseEnabled && self.storeUpdates == nil {
                self.storeUpdates=Task { @MainActor [weak self] in
                    for await result in StoreKit.Transaction.updates {
                        if Task.isCancelled {break}
                        if case .verified(let transaction)=result,transaction.environment == .sandbox {
                            // Signal only. The server must confirm before any finish.
                            self?.notifyListeners("storeTransactionPending",data:[:])
                        }
                    }
                }
            }
            return ["ok": true]
        }
    }

    // Dedicated, backup-excluded directory. Never accepts JS-supplied filesystem paths.
    private func protectedFolder(create: Bool) throws -> URL {
        _ = try config()
        let manager = FileManager.default
        let base = try manager.url(for: .libraryDirectory, in: .userDomainMask, appropriateFor: nil, create: false)
        var folder = base.appendingPathComponent(folderName, isDirectory: true)
        if create && !manager.fileExists(atPath: folder.path) {
            try manager.createDirectory(at: folder, withIntermediateDirectories: false, attributes: [.protectionKey: FileProtectionType.complete])
        }
        let values = try folder.resourceValues(forKeys: [.isDirectoryKey,.isSymbolicLinkKey])
        try require(values.isDirectory == true && values.isSymbolicLink != true,"NATIVE_STORAGE_FAILED")
        try manager.setAttributes([.protectionKey: FileProtectionType.complete], ofItemAtPath: folder.path)
        var resource = URLResourceValues();resource.isExcludedFromBackup = true
        try folder.setResourceValues(resource)
        try verifyProtection(folder)
        return folder
    }
    private func verifyProtection(_ url: URL) throws {
        let manager = FileManager.default
        let protection = try manager.attributesOfItem(atPath: url.path)[.protectionKey]
        let complete = (protection as? FileProtectionType) == .complete || (protection as? String) == FileProtectionType.complete.rawValue
        let excluded = try url.resourceValues(forKeys:[.isExcludedFromBackupKey]).isExcludedFromBackup
        try require(complete && excluded == true,"NATIVE_STORAGE_FAILED")
    }
    @objc public func prepareStorage(_ call: CAPPluginCall) {
        perform(call) { _ = try self.protectedFolder(create:true); return [:] }
    }
    @objc public func verifyStorage(_ call: CAPPluginCall) {
        perform(call) {
            let folder = try self.protectedFolder(create:false), manager = FileManager.default
            var allowed = self.dbNames
            for n in self.dbNames { allowed.formUnion([n+"-wal",n+"-shm",n+"-journal"]) }
            let files = try manager.contentsOfDirectory(at: folder, includingPropertiesForKeys:[.isRegularFileKey,.isSymbolicLinkKey])
                .filter { allowed.contains($0.lastPathComponent) }
            try self.require(files.contains{self.dbNames.contains($0.lastPathComponent)},"NATIVE_STORAGE_FAILED")
            for var file in files {
                let values = try file.resourceValues(forKeys:[.isRegularFileKey,.isSymbolicLinkKey])
                try self.require(values.isRegularFile == true && values.isSymbolicLink != true,"NATIVE_STORAGE_FAILED")
                try manager.setAttributes([.protectionKey:FileProtectionType.complete],ofItemAtPath:file.path)
                var resource = URLResourceValues();resource.isExcludedFromBackup = true
                try file.setResourceValues(resource);try self.verifyProtection(file)
            }
            return [:]
        }
    }
    @objc public func readPreferences(_ call: CAPPluginCall) {
        perform(call) { _ = try self.config(); if let value = UserDefaults.standard.string(forKey:self.prefsKey) { return ["value":value] }; return ["value":NSNull()] }
    }
    @objc public func writePreferences(_ call: CAPPluginCall) {
        perform(call) {
            _ = try self.config()
            guard let value = call.getString("value"), value.utf8.count <= 1024,
                  let data = value.data(using:.utf8),
                  let decoded = try JSONSerialization.jsonObject(with:data) as? [String:Any] else { throw Failure(code:"NATIVE_STORAGE_FAILED") }
            let allowed = Set(["language","reducedEffects","bgmEnabled","seEnabled","vibrationEnabled","bgmVolume","seVolume"])
            try self.require(Set(decoded.keys) == allowed,"NATIVE_STORAGE_FAILED")
            try self.require(["ja","en"].contains(decoded["language"] as? String ?? ""),"NATIVE_STORAGE_FAILED")
            for k in ["reducedEffects","bgmEnabled","seEnabled","vibrationEnabled"] { try self.require(decoded[k] is Bool,"NATIVE_STORAGE_FAILED") }
            for k in ["bgmVolume","seVolume"] {
                guard let n = decoded[k] as? Double, n.isFinite, n >= 0, n <= 1 else { throw Failure(code:"NATIVE_STORAGE_FAILED") }
            }
            UserDefaults.standard.set(value,forKey:self.prefsKey);return [:]
        }
    }

    private func keyQuery(_ id:String) throws -> [String:Any] {
        let c = try config()
        let tag = Data("com.onestrokeonline.dev.\(c.namespace).\(id).key".utf8)
        return [kSecClass as String:kSecClassKey,kSecAttrApplicationTag as String:tag,kSecAttrKeyType as String:kSecAttrKeyTypeECSECPrimeRandom,kSecAttrKeyClass as String:kSecAttrKeyClassPrivate]
    }
    private func privateKey(_ id:String,create:Bool) throws -> SecKey {
        var query = try keyQuery(id)
        query[kSecReturnRef as String] = true;query[kSecMatchLimit as String] = kSecMatchLimitOne
        var result:CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary,&result)
        if status == errSecSuccess {
            guard let found = result, CFGetTypeID(found) == SecKeyGetTypeID() else { throw Failure(code:"NATIVE_KEY_UNAVAILABLE") }
            let key = found as! SecKey
            let attrs = SecKeyCopyAttributes(key) as? [String:Any]
            try require(attrs?[kSecAttrTokenID as String] as? String == kSecAttrTokenIDSecureEnclave as String,"NATIVE_KEY_UNAVAILABLE")
            return key
        }
        try require(status == errSecItemNotFound,"NATIVE_KEY_UNAVAILABLE")
        try require(create,"NATIVE_KEY_MISSING")
        try require(SecureEnclave.isAvailable,"NATIVE_KEY_UNAVAILABLE")
        var error:Unmanaged<CFError>?
        guard let control = SecAccessControlCreateWithFlags(nil,kSecAttrAccessibleWhenUnlockedThisDeviceOnly,.privateKeyUsage,&error) else {
            if let error = error { _ = error.takeRetainedValue() };throw Failure(code:"NATIVE_KEY_UNAVAILABLE")
        }
        let attrs:[String:Any] = [kSecAttrKeyType as String:kSecAttrKeyTypeECSECPrimeRandom,kSecAttrKeySizeInBits as String:256,kSecAttrTokenID as String:kSecAttrTokenIDSecureEnclave,kSecPrivateKeyAttrs as String:[kSecAttrIsPermanent as String:true,kSecAttrApplicationTag as String:query[kSecAttrApplicationTag as String]!,kSecAttrAccessControl as String:control]]
        error = nil
        guard let key = SecKeyCreateRandomKey(attrs as CFDictionary,&error) else {
            if let error = error { _ = error.takeRetainedValue() };throw Failure(code:"NATIVE_KEY_UNAVAILABLE")
        }
        return key
    }
    private func base64url(_ data:Data)->String { data.base64EncodedString().replacingOccurrences(of:"+",with:"-").replacingOccurrences(of:"/",with:"_").replacingOccurrences(of:"=",with:"") }
    private func decode64(_ value:String)->Data? {
        guard value.count <= 16384, match(value,"^[A-Za-z0-9_-]+$") else { return nil }
        var s = value.replacingOccurrences(of:"-",with:"+").replacingOccurrences(of:"_",with:"/")
        s += String(repeating:"=",count:(4-s.count%4)%4)
        guard let data = Data(base64Encoded:s),base64url(data)==value else{return nil};return data
    }
    private func publicJWK(_ key:SecKey) throws -> [String:String] {
        guard let publicKey = SecKeyCopyPublicKey(key) else { throw Failure(code:"NATIVE_KEY_UNAVAILABLE") }
        var error:Unmanaged<CFError>?
        guard let publicData = SecKeyCopyExternalRepresentation(publicKey,&error) as Data?,publicData.count==65,publicData.first==4 else {
            if let error = error { _ = error.takeRetainedValue() };throw Failure(code:"NATIVE_KEY_UNAVAILABLE")
        }
        return ["kty":"EC","crv":"P-256","x":base64url(Data(publicData[1..<33])),"y":base64url(Data(publicData[33..<65]))]
    }
    private func signature(_ id:String,_ payload:String,_ purposes:Set<String>) throws -> String {
        guard payload.count<=2048,let bytes = decode64(payload),
              let outer = try JSONSerialization.jsonObject(with:bytes) as? [String:Any] else { throw Failure(code:"INVALID_PROOF") }
        var json = outer
        var allowed = purposes
        if outer["purpose"] as? String == "APPLE_LINK_REQUEST" {
            try require(purposes.contains("APPLE_LINK_REQUEST") && outer.count == 3,"INVALID_PROOF")
            guard let inner = outer["challengePayload"] as? String,let innerBytes=decode64(inner),
                  let parsed=try JSONSerialization.jsonObject(with:innerBytes) as? [String:Any],
                  let fingerprint=outer["fingerprint"] as? String,match(fingerprint,"^[a-f0-9]{64}$") else {throw Failure(code:"INVALID_PROOF")}
            json=parsed;allowed=["APPLE_LINK"]
        }
        guard json["v"] as? String == "OSO-V1",let purpose = json["purpose"] as? String,allowed.contains(purpose),
              let cid = json["challengeId"] as? String,match(cid,"^[A-Za-z0-9_-]{1,100}$"),
              let hash = json["contextHash"] as? String,match(hash,"^[a-f0-9]{64}$"),
              let nonce = json["nonce"] as? String,decode64(nonce)?.count == 32 else { throw Failure(code:"INVALID_PROOF") }
        let key = try privateKey(id,create:false),algorithm = SecKeyAlgorithm.ecdsaSignatureMessageX962SHA256
        try require(SecKeyIsAlgorithmSupported(key,.sign,algorithm),"NATIVE_KEY_UNAVAILABLE")
        var error:Unmanaged<CFError>?
        guard let sig = SecKeyCreateSignature(key,algorithm,bytes as CFData,&error) as Data? else {
            if let error = error { _ = error.takeRetainedValue() };throw Failure(code:"NATIVE_KEY_UNAVAILABLE")
        }
        return base64url(sig)
    }
    @objc public func key(_ call:CAPPluginCall) {
        perform(call) { let id = try self.player(call);return ["publicKey":try self.publicJWK(self.privateKey(id,create:call.getBool("allowCreate") == true))] }
    }
    @objc public func sign(_ call:CAPPluginCall) {
        perform(call) { let id = try self.player(call);guard let payload=call.getString("payload") else {throw Failure(code:"INVALID_PROOF")};var purposes: Set<String> = ["REGISTER","SESSION_BIND"];if try self.config().accountEnabled {purposes.formUnion(["APPLE_LINK_REQUEST","APPLE_UNLINK","ACCOUNT_DELETE","TRANSFER_VERIFY","TRANSFER_COMPLETE"])};return ["signature":try self.signature(id,payload,purposes)] }
    }

    // Apple credentials are short-lived and returned only to the requesting call.
    // No scopes, token logs, or local persistence. Main-thread retained controller/delegate.
    private final class AppleAuthorization: NSObject, ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding {
        let window: ASPresentationAnchor
        let complete: (Result<[String:String], Error>) -> Void
        private var controller: ASAuthorizationController?
        init(window: ASPresentationAnchor, complete: @escaping (Result<[String:String], Error>) -> Void) {
            self.window=window;self.complete=complete
        }
        func start(nonce: String) {
            let request=ASAuthorizationAppleIDProvider().createRequest()
            request.nonce=nonce
            let c=ASAuthorizationController(authorizationRequests:[request])
            controller=c;c.delegate=self;c.presentationContextProvider=self;c.performRequests()
        }
        func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {window}
        func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
            guard let credential=authorization.credential as? ASAuthorizationAppleIDCredential,
                  let t=credential.identityToken,let token=String(data:t,encoding:.utf8),!token.isEmpty,token.count<=20000,
                  let c=credential.authorizationCode,let code=String(data:c,encoding:.utf8),!code.isEmpty,code.count<=20000 else {
                complete(.failure(Failure(code:"APPLE_AUTH_FAILED")));return
            }
            complete(.success(["identityToken":token,"authorizationCode":code]))
        }
        func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
            let cancelled=(error as? ASAuthorizationError)?.code == .canceled
            complete(.failure(Failure(code:cancelled ? "APPLE_AUTH_CANCELLED" : "APPLE_AUTH_FAILED")))
        }
    }
    private var appleAuthorization: AppleAuthorization? // main thread only
    @objc public func appleAuthorize(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.queue.sync(execute:{self.configuration?.accountEnabled==true}),
                  self.appleAuthorization==nil,let nonce=call.getString("nonce"),self.match(nonce,"^[A-Za-z0-9_-]{43}$"),
                  let window=self.bridge?.viewController?.viewIfLoaded?.window else {
                call.reject("APPLE_AUTH_UNAVAILABLE","APPLE_AUTH_UNAVAILABLE");return
            }
            let auth=AppleAuthorization(window:window) { [weak self] result in
                defer {self?.appleAuthorization=nil}
                switch result {
                case .success(let credential):call.resolve(credential)
                case .failure(let error):let code=(error as? Failure)?.code ?? "APPLE_AUTH_FAILED";call.reject(code,code)
                }
            }
            self.appleAuthorization=auth;auth.start(nonce:nonce)
        }
    }

    // Separate ThisDeviceOnly record, persisted BEFORE either irreversible request.
    // The deletion receipt never leaves Swift, including on journal read.
    private func accountJournalQuery() throws -> [String:Any] {
        let c=try config()
        return [kSecClass as String:kSecClassGenericPassword,kSecAttrService as String:"com.onestrokeonline.dev.\(c.namespace).account",kSecAttrAccount as String:"journal-v1",kSecAttrSynchronizable as String:false]
    }
    private func accountJournal() throws -> [String:Any]? {
        var query=try accountJournalQuery();query[kSecReturnData as String]=true;query[kSecReturnAttributes as String]=true;query[kSecMatchLimit as String]=kSecMatchLimitOne
        var item:CFTypeRef?
        let status=SecItemCopyMatching(query as CFDictionary,&item)
        if status==errSecItemNotFound{return nil}
        guard status==errSecSuccess,let row=item as? [String:Any],row[kSecAttrAccessible as String] as? String==kSecAttrAccessibleWhenUnlockedThisDeviceOnly as String,
              row[kSecAttrSynchronizable as String] as? Bool != true,let bytes=row[kSecValueData as String] as? Data,bytes.count<=32768,
              let j=try JSONSerialization.jsonObject(with:bytes) as? [String:Any],let kind=j["kind"] as? String,let phase=j["phase"] as? String,
              let keyId=j["keyId"] as? String,match(keyId,"^[A-Za-z0-9_-]{12}$"),let op=j["operationId"] as? String,match(op,"^[A-Za-z0-9_-]{32,100}$") else {throw Failure(code:"ACCOUNT_JOURNAL_INVALID")}
        if kind=="deletion" {
            guard ["PREPARED","SUBMITTED","COMPLETED"].contains(phase),let player=j["playerId"] as? String,match(player,"^[A-Za-z0-9_-]{12}$"),
                  let receipt=j["receipt"] as? String,decode64(receipt)?.count==32,let binding=j["receiptBinding"] as? String,binding==shaHex(Data(receipt.utf8)) else {throw Failure(code:"ACCOUNT_JOURNAL_INVALID")}
        } else {
            guard kind=="transfer",["DRAFT","VERIFIED","SUBMITTED","COMPLETED"].contains(phase),let installation=j["installationId"] as? String,match(installation,"^[A-Za-z0-9_-]{1,100}$") else {throw Failure(code:"ACCOUNT_JOURNAL_INVALID")}
        }
        return j
    }
    private func shaHex(_ value:Data)->String {SHA256.hash(data:value).map{String(format:"%02x",$0)}.joined()}
    private func persistAccountJournal(_ journal:[String:Any]) throws {
        let bytes=try JSONSerialization.data(withJSONObject:journal,options:[.sortedKeys])
        try require(bytes.count<=32768,"ACCOUNT_JOURNAL_INVALID")
        let query=try accountJournalQuery()
        let status=SecItemUpdate(query as CFDictionary,[kSecValueData as String:bytes] as CFDictionary)
        if status==errSecItemNotFound {
            var item=query;item[kSecAttrAccessible as String]=kSecAttrAccessibleWhenUnlockedThisDeviceOnly;item[kSecValueData as String]=bytes
            try require(SecItemAdd(item as CFDictionary,nil)==errSecSuccess,"KEYCHAIN_ERROR")
        } else {try require(status==errSecSuccess,"KEYCHAIN_ERROR")}
        guard let saved=try accountJournal(),try JSONSerialization.data(withJSONObject:saved,options:[.sortedKeys])==bytes else{throw Failure(code:"KEYCHAIN_ERROR")}
    }
    private func eraseAccountJournal() throws {
        let status=SecItemDelete(try accountJournalQuery() as CFDictionary)
        try require(status==errSecSuccess || status==errSecItemNotFound,"KEYCHAIN_ERROR")
    }
    private func publicJournal(_ j:[String:Any])->[String:Any] {
        var safe=j;safe.removeValue(forKey:"receipt");return safe
    }
    private func eraseDeviceKey(_ id:String) throws {
        let status=SecItemDelete(try keyQuery(id) as CFDictionary)
        try require(status==errSecSuccess || status==errSecItemNotFound,"KEYCHAIN_ERROR")
    }
    @objc public func readAccountJournal(_ call:CAPPluginCall) {
        perform(call) {
            if let j=try self.accountJournal(){return ["journal":self.publicJournal(j)]}
            return ["journal":NSNull()]
        }
    }
    @objc public func beginAccountJournal(_ call:CAPPluginCall) {
        perform(call) {
            try self.require(try self.config().accountEnabled,"ACCOUNT_NOT_ENABLED")
            try self.require(try self.accountJournal()==nil,"ACCOUNT_JOURNAL_EXISTS")
            guard let kind=call.getString("kind"),let keyId=call.getString("keyId"),self.match(keyId,"^[A-Za-z0-9_-]{12}$") else {throw Failure(code:"ACCOUNT_JOURNAL_INVALID")}
            var journal:[String:Any]=["kind":kind,"keyId":keyId,"operationId":UUID().uuidString.lowercased()]
            if kind=="transfer" {
                let status=SecItemCopyMatching(try self.keyQuery(keyId) as CFDictionary,nil)
                try self.require(status==errSecItemNotFound,"ACCOUNT_KEY_CONFLICT")
                journal["phase"]="DRAFT";journal["installationId"]=UUID().uuidString.lowercased()
            } else {
                guard kind=="deletion",let p=call.getString("playerId"),self.match(p,"^[A-Za-z0-9_-]{12}$") else{throw Failure(code:"ACCOUNT_JOURNAL_INVALID")}
                _ = try self.privateKey(keyId,create:false)
                var bytes=[UInt8](repeating:0,count:32)
                let rc=bytes.withUnsafeMutableBytes { ptr in SecRandomCopyBytes(kSecRandomDefault,ptr.count,ptr.baseAddress!) }
                try self.require(rc==errSecSuccess,"KEYCHAIN_ERROR")
                let receipt=self.base64url(Data(bytes))
                journal["phase"]="PREPARED";journal["playerId"]=p;journal["receipt"]=receipt;journal["receiptBinding"]=self.shaHex(Data(receipt.utf8))
            }
            try self.persistAccountJournal(journal)
            return ["journal":self.publicJournal(journal)]
        }
    }
    @objc public func cancelAccountJournal(_ call:CAPPluginCall) {
        perform(call) {
            guard let j=try self.accountJournal(),let phase=j["phase"] as? String,["DRAFT","VERIFIED","PREPARED"].contains(phase),j["operationId"] as? String==call.getString("operationId") else{throw Failure(code:"ACCOUNT_CANNOT_CANCEL")}
            if j["kind"] as? String=="transfer",let alias=j["keyId"] as? String{try self.eraseDeviceKey(alias);try self.deleteRefresh(alias)}
            try self.eraseAccountJournal();return ["ok":true]
        }
    }
    @objc public func finishAccountJournal(_ call:CAPPluginCall) {
        perform(call) {
            guard let j=try self.accountJournal(),j["phase"] as? String=="COMPLETED",j["operationId"] as? String==call.getString("operationId"),let alias=j["keyId"] as? String else{throw Failure(code:"ACCOUNT_COMPLETION_REQUIRED")}
            if j["kind"] as? String=="deletion"{
                // JS only calls after SQLite is empty, vacuumed and WAL truncated.
                // Native COMPLETED marker originates exclusively from configured HTTPS confirmation.
                try self.deleteRefresh(alias);try self.eraseDeviceKey(alias);self.clearAccess()
                self.rankingCache=nil;self.confirmedPurchases.removeAll()
                UserDefaults.standard.removeObject(forKey:self.prefsKey)
            }
            try self.eraseAccountJournal();return ["ok":true]
        }
    }
    private func accountPayload(_ status:Int,_ bytes:Data)->[String:Any]? {
        guard (200...299).contains(status),let json=try? JSONSerialization.jsonObject(with:bytes) as? [String:Any],let result=json["result"] as? [String:Any],result["status"] as? String=="SUCCESS" else{return nil}
        return json["data"] as? [String:Any]
    }

    private func refreshQuery(_ id:String) throws -> [String:Any] {
        let c = try config()
        return [kSecClass as String:kSecClassGenericPassword,kSecAttrService as String:"com.onestrokeonline.dev.\(c.namespace).refresh",kSecAttrAccount as String:id,kSecAttrSynchronizable as String:false]
    }
    private func readRefresh(_ id:String) throws -> String? {
        var query = try refreshQuery(id);query[kSecReturnData as String] = true;query[kSecReturnAttributes as String] = true;query[kSecMatchLimit as String] = kSecMatchLimitOne
        var item:CFTypeRef?
        let status=SecItemCopyMatching(query as CFDictionary,&item)
        if status == errSecItemNotFound {return nil}
        guard status == errSecSuccess,let row=item as? [String:Any],row[kSecAttrAccessible as String] as? String == kSecAttrAccessibleWhenUnlockedThisDeviceOnly as String,
              row[kSecAttrSynchronizable as String] as? Bool != true,let data=row[kSecValueData as String] as? Data,let token=String(data:data,encoding:.utf8),!token.isEmpty,token.utf8.count<=16384 else {throw Failure(code:"KEYCHAIN_ERROR")}
        return token
    }
    private func saveRefresh(_ id:String,_ token:String) throws {
        let query = try refreshQuery(id), data=Data(token.utf8)
        let status=SecItemUpdate(query as CFDictionary,[kSecValueData as String:data] as CFDictionary)
        if status == errSecItemNotFound {
            var item=query;item[kSecAttrAccessible as String]=kSecAttrAccessibleWhenUnlockedThisDeviceOnly;item[kSecValueData as String]=data
            try require(SecItemAdd(item as CFDictionary,nil)==errSecSuccess,"KEYCHAIN_ERROR")
        }else{try require(status==errSecSuccess,"KEYCHAIN_ERROR")}
        let saved=try readRefresh(id);try require(saved==token,"KEYCHAIN_ERROR")
    }
    private func deleteRefresh(_ id:String) throws {
        let status=SecItemDelete(try refreshQuery(id) as CFDictionary)
        try require(status==errSecSuccess||status==errSecItemNotFound,"KEYCHAIN_ERROR")
    }
    private func clearAccess(){access=nil;accessPlayerId=nil;accessExpiry=nil;pending=nil}
    @objc public func invalidateAccess(_ call:CAPPluginCall){perform(call){self.clearAccess();return [:]}}

    // Serial background queue, bounded URLSession request; redirects, cookies and caching disabled.
    private func send(_ request:URLRequest) throws -> (Int,Data) {
        let state=HTTPResult(),done=DispatchSemaphore(value:0)
        let task=http.dataTask(with:request){data,response,error in
            state.data=data;state.response=response;state.error=error;done.signal()
        }
        task.resume()
        guard done.wait(timeout:.now()+7) == .success else {task.cancel();throw Failure(code:"TIMEOUT")}
        if let error=state.error {let e=error as NSError;throw Failure(code:e.code==NSURLErrorTimedOut ? "TIMEOUT":"NETWORK_ERROR")}
        guard let response=state.response as? HTTPURLResponse,let data=state.data,data.count<=2*1024*1024 else {throw Failure(code:"NATIVE_PROTOCOL_ERROR")}
        return (response.statusCode,data)
    }
    private func cognitoCall(_ target:String,_ body:[String:Any]) throws -> (Int,[String:Any]) {
        var request=URLRequest(url:URL(string:cognito)!)
        request.httpMethod="POST";request.setValue("application/x-amz-json-1.1",forHTTPHeaderField:"Content-Type")
        request.setValue("AWSCognitoIdentityProviderService."+target,forHTTPHeaderField:"X-Amz-Target")
        request.httpBody=try JSONSerialization.data(withJSONObject:body)
        let (status,data)=try send(request)
        guard let json=try JSONSerialization.jsonObject(with:data) as? [String:Any] else {throw Failure(code:"NATIVE_PROTOCOL_ERROR")}
        return (status,json)
    }
    private func errorType(_ json:[String:Any])->String { (json["__type"] as? String ?? "").split(separator:"#").last.map(String.init) ?? "" }
    private func authResult(_ id:String,_ json:[String:Any]) throws -> Int {
        let c=try config()
        guard let result=json["AuthenticationResult"] as? [String:Any],let token=result["AccessToken"] as? String,token.count<=16384,
              let refresh=result["RefreshToken"] as? String,!refresh.isEmpty,refresh.utf8.count<=16384,
              let expires=result["ExpiresIn"] as? Int,expires>0,expires<=3600 else {throw Failure(code:"NATIVE_PROTOCOL_ERROR")}
        let pieces=token.split(separator:".",omittingEmptySubsequences:false)
        guard pieces.count==3,let payload=decode64(String(pieces[1])),let claims=try JSONSerialization.jsonObject(with:payload) as? [String:Any],
              claims["token_use"] as? String=="access",claims["client_id"] as? String==c.client,
              claims["iss"] as? String==("https://cognito-idp.ap-northeast-1.amazonaws.com/"+c.pool),
              let origin=claims["origin_jti"] as? String,!origin.isEmpty else {throw Failure(code:"NATIVE_PROTOCOL_ERROR")}
        // The TLS-authenticated Cognito response only; authoritative JWT verification is at API Gateway.
        try saveRefresh(id,refresh)
        access=token;accessPlayerId=id;accessExpiry=Date().addingTimeInterval(TimeInterval(expires))
        return expires
    }
    @objc public func refresh(_ call:CAPPluginCall){
        perform(call){
            let id=try self.player(call),c=try self.config()
            self.clearAccess();_ = try self.privateKey(id,create:false)
            guard let old=try self.readRefresh(id) else {return ["reauth":true]}
            let (status,json)=try self.cognitoCall("GetTokensFromRefreshToken",["ClientId":c.client,"RefreshToken":old])
            if status==200{return ["expiresIn":try self.authResult(id,json)]}
            if ["NotAuthorizedException","RefreshTokenReuseException"].contains(self.errorType(json)){try self.deleteRefresh(id);return ["reauth":true]}
            throw Failure(code: self.errorType(json)=="TooManyRequestsException" ? "AUTH_THROTTLED":"AUTH_FAILED")
        }
    }
    @objc public func beginAuth(_ call:CAPPluginCall){
        perform(call){
            let id=try self.player(call),c=try self.config()
            self.clearAccess();_ = try self.privateKey(id,create:false)
            guard let username=call.getString("username"),self.match(username,"^[A-Za-z0-9_-]{1,100}$") else {throw Failure(code:"AUTH_FAILED")}
            let (status,json)=try self.cognitoCall("InitiateAuth",["AuthFlow":"CUSTOM_AUTH","ClientId":c.client,"AuthParameters":["USERNAME":username]])
            guard status==200,json["ChallengeName"] as? String=="CUSTOM_CHALLENGE",let session=json["Session"] as? String,session.count<=16384,
                  let parameters=json["ChallengeParameters"] as? [String:String],let payload=parameters["message"],payload.count<=2048 else {throw Failure(code:self.errorType(json)=="TooManyRequestsException" ? "AUTH_THROTTLED":"AUTH_FAILED")}
            self.pending=Pending(playerId:id,username:username,session:session,payload:payload);return [:]
        }
    }
    @objc public func completeAuth(_ call:CAPPluginCall){
        perform(call){
            let id=try self.player(call),c=try self.config()
            guard let p=self.pending,p.playerId==id else {throw Failure(code:"AUTH_FAILED")}
            self.pending=nil
            let answer=try self.signature(id,p.payload,["COGNITO"])
            let (status,json)=try self.cognitoCall("RespondToAuthChallenge",["ChallengeName":"CUSTOM_CHALLENGE","ClientId":c.client,"Session":p.session,"ChallengeResponses":["USERNAME":p.username,"ANSWER":answer]])
            guard status==200 else{throw Failure(code:self.errorType(json)=="NotAuthorizedException" ? "INVALID_PROOF":self.errorType(json)=="TooManyRequestsException" ? "AUTH_THROTTLED":"AUTH_FAILED")}
            return ["expiresIn":try self.authResult(id,json)]
        }
    }
    private var rankingCache: (hash: String, path: String, raw: String)?
    @objc public func competitionClock(_ call:CAPPluginCall){
        perform(call){
            var info=mach_timebase_info_data_t()
            try self.require(mach_timebase_info(&info)==KERN_SUCCESS && info.denom>0)
            let ms=Double(mach_continuous_time())*Double(info.numer)/Double(info.denom)/1_000_000
            try self.require(ms.isFinite && ms>=0 && ms<Double(Int64.max))
            return ["ms":Int64(ms)]
        }
    }
    @objc public func fetchRankingPack(_ call:CAPPluginCall){
        perform(call){
            let c=try self.config()
            guard let bucket=c.rankingBucket,let rawUrl=call.getString("url"), rawUrl.count<=8192,
                  let parts=URLComponents(string:rawUrl),let url=parts.url,
                  parts.scheme=="https",parts.host==bucket+".s3.ap-northeast-1.amazonaws.com",
                  parts.user==nil,parts.password==nil,parts.port==nil,parts.fragment==nil,
                  let path=call.getString("objectPath"),parts.percentEncodedPath==path,
                  self.match(path,"^/ranking-puzzles/(daily/[0-9]{4}-[0-9]{2}-[0-9]{2}|monthly/[0-9]{4}-[0-9]{2})/[A-Za-z0-9_-]{1,100}/(normal|hard|expert|master)\\.json$"),
                  let digest=call.getString("contentHash"),self.match(digest,"^[a-f0-9]{64}$"),
                  parts.queryItems?.contains(where:{$0.name=="X-Amz-Signature"})==true,
                  parts.queryItems?.contains(where:{$0.name=="versionId"})==true else {throw Failure(code:"NATIVE_PROTOCOL_ERROR")}
            if let cached=self.rankingCache,cached.hash==digest,cached.path==path{return ["raw":cached.raw]}
            var request=URLRequest(url:url);request.httpMethod="GET" // no access token, cookies, redirects or cache
            let (status,bytes)=try self.send(request)
            try self.require(status==200 && bytes.count>0 && bytes.count<=192*1024)
            let actual=SHA256.hash(data:bytes).map{String(format:"%02x",$0)}.joined()
            guard actual==digest,let raw=String(data:bytes,encoding:.utf8) else{throw Failure(code:"NATIVE_PROTOCOL_ERROR")}
            self.rankingCache=(digest,path,raw)
            return ["raw":raw]
        }
    }
    @objc public func request(_ call:CAPPluginCall){
        perform(call){
            let c=try self.config()
            guard let method=call.getString("method"),let path=call.getString("path") else{throw Failure(code:"NATIVE_PROTOCOL_ERROR")}
            let route=method+" "+path
            let publicRoutes: Set<String> = ["POST /v1/auth/guest/challenge","POST /v1/auth/guest/register"]
            let protectedRoutes: Set<String> = ["POST /v1/auth/challenges","POST /v1/auth/sessions","GET /v1/me","PATCH /v1/me/profile","POST /v1/me/sync","GET /v1/me/backup","GET /v1/rankings/current"]
            let rankingBase="/v1/rankings/(daily-[0-9]{4}-[0-9]{2}-[0-9]{2}|ranking-[0-9]{4}-[0-9]{2})"
            let competition=c.rankingBucket != nil && (
                (method=="PUT" && self.match(path,"^"+rankingBase+"/(entry|plays/[A-Za-z0-9_-]{1,100}/result)$")) ||
                (method=="POST" && self.match(path,"^"+rankingBase+"/plays$")) ||
                (method=="GET" && (self.match(path,"^"+rankingBase+"/leaderboard\\?difficulty=(NORMAL|HARD|EXPERT|MASTER)(&cursor=[A-Za-z0-9_-]{1,512})?$") ||
                    self.match(path,"^/v1/me/ranking-history\\?type=(DAILY|RANKING)(&cursor=[A-Za-z0-9_-]{1,512})?$")))
            )
            let economy=c.economyEnabled && route=="POST /v1/me/lux-redemptions"
            let purchase=c.purchaseEnabled && route=="POST /v1/me/purchases"
            let accountProtected=c.accountEnabled && ["PUT /v1/me/apple-link","DELETE /v1/me/apple-link","POST /v1/me/deletion"].contains(route)
            let accountTransfer=c.accountEnabled && ["POST /v1/transfers/start","POST /v1/transfers/verify","POST /v1/transfers/complete"].contains(route)
            let accountStatus=c.accountEnabled && method=="GET" && self.match(path,"^/v1/deletions/[A-Za-z0-9_-]{32,100}$")
            var journal=try self.accountJournal()
            if let j=journal {
                let kind=j["kind"] as? String,phase=j["phase"] as? String
                let bind=["POST /v1/auth/challenges","POST /v1/auth/sessions"].contains(route)
                let restore=["GET /v1/me","GET /v1/me/backup"].contains(route)
                if kind=="transfer"{try self.require(accountTransfer || (phase=="COMPLETED" && (bind||restore)),"ACCOUNT_TRANSITION_PENDING")}
                else {try self.require(accountStatus || (phase != "COMPLETED" && (route=="POST /v1/me/deletion"||bind)),"ACCOUNT_TRANSITION_PENDING")}
            }
            try self.require(accountProtected||accountTransfer||accountStatus||purchase||economy||competition||publicRoutes.contains(route)||protectedRoutes.contains(route)||(method=="GET"&&self.match(path,"^/v1/rankings/[A-Za-z0-9_-]{1,100}$")))
            guard let url=URL(string:c.api+path) else{throw Failure(code:"NATIVE_PROTOCOL_ERROR")}
            var request=URLRequest(url:url);request.httpMethod=method;request.setValue("application/json",forHTTPHeaderField:"Accept")
            if !publicRoutes.contains(route) && !accountTransfer && !accountStatus{
                guard let token=self.access,self.accessPlayerId != nil,let exp=self.accessExpiry,exp>Date() else{return ["httpStatus":401,"body":"{\"result\":{\"status\":\"APPLICATION_ERROR\",\"code\":\"UNAUTHORIZED\",\"requestId\":null},\"messages\":[],\"data\":null}"]}
                request.setValue("Bearer "+token,forHTTPHeaderField:"Authorization")
            }
            if let body=call.getString("body"){
                try self.require(method != "GET" && body.utf8.count <= (competition && path.hasSuffix("/result") ? 512 : 256)*1024)
                request.httpBody=Data(body.utf8);request.setValue("application/json",forHTTPHeaderField:"Content-Type")
            }else{try self.require(method=="GET" || (accountProtected && method=="DELETE"))}
            if let op=call.getString("operationId"){
                try self.require(self.match(op,"^[A-Za-z0-9_-]{1,100}$"));request.setValue(op,forHTTPHeaderField:"Idempotency-Key")
            }
            if accountProtected {
                guard let cid=call.getString("challengeId"),self.match(cid,"^[A-Za-z0-9_-]{1,100}$"),
                      let sig=call.getString("accountSignature"),self.match(sig,"^[A-Za-z0-9_-]{1,128}$") else {throw Failure(code:"INVALID_PROOF")}
                request.setValue(cid,forHTTPHeaderField:"X-OSO-Challenge");request.setValue(sig,forHTTPHeaderField:"X-OSO-Signature")
            } else {try self.require(call.getString("challengeId")==nil && call.getString("accountSignature")==nil)}
            if accountStatus {
                guard let j=journal,j["kind"] as? String=="deletion",let op=j["operationId"] as? String,path=="/v1/deletions/"+op,
                      let receipt=j["receipt"] as? String,call.getString("deletionReceipt")==nil else {throw Failure(code:"INVALID_PROOF")}
                request.setValue(receipt,forHTTPHeaderField:"X-OSO-Deletion-Receipt")
            } else {try self.require(call.getString("deletionReceipt")==nil)}
            if accountTransfer || route=="POST /v1/me/deletion" {
                guard var j=journal,let phase=j["phase"] as? String,let op=j["operationId"] as? String,
                      let raw=call.getString("body"),let sent=try JSONSerialization.jsonObject(with:Data(raw.utf8)) as? [String:Any] else{throw Failure(code:"ACCOUNT_JOURNAL_INVALID")}
                if accountTransfer {
                    try self.require(j["kind"] as? String=="transfer","ACCOUNT_JOURNAL_INVALID")
                    if route=="POST /v1/transfers/start" {
                        guard phase=="DRAFT",sent["installationId"] as? String==j["installationId"] as? String,let alias=j["keyId"] as? String,
                              let publicKey=sent["publicKey"] as? [String:String],publicKey == (try self.publicJWK(self.privateKey(alias,create:false))) else{throw Failure(code:"ACCOUNT_JOURNAL_INVALID")}
                    } else if route=="POST /v1/transfers/verify" {
                        guard phase=="DRAFT",let tid=j["transferId"] as? String,sent["transferId"] as? String==tid else{throw Failure(code:"ACCOUNT_JOURNAL_INVALID")}
                    } else {
                        guard ["VERIFIED","SUBMITTED"].contains(phase),let verified=j["verified"] as? [String:Any],
                              sent["transferId"] as? String==verified["transferId"] as? String,call.getString("operationId")==op else{throw Failure(code:"ACCOUNT_JOURNAL_INVALID")}
                        j["phase"]="SUBMITTED";try self.persistAccountJournal(j);journal=j
                    }
                } else {
                    guard j["kind"] as? String=="deletion",["PREPARED","SUBMITTED"].contains(phase),call.getString("operationId")==op,
                          self.accessPlayerId==j["keyId"] as? String,sent["confirmed"] as? Bool==true,
                          sent["receiptBinding"] as? String==j["receiptBinding"] as? String else{throw Failure(code:"ACCOUNT_JOURNAL_INVALID")}
                    j["phase"]="SUBMITTED";try self.persistAccountJournal(j);journal=j
                }
            }
            let (status,data)=try self.send(request)
            if var j=journal,let payload=self.accountPayload(status,data) {
                if route=="POST /v1/transfers/start" {
                    guard let tid=payload["transferId"] as? String,self.match(tid,"^[A-Za-z0-9_-]{1,100}$") else{throw Failure(code:"NATIVE_PROTOCOL_ERROR")}
                    j["transferId"]=tid;try self.persistAccountJournal(j)
                } else if route=="POST /v1/transfers/verify" {
                    guard let tid=payload["transferId"] as? String,tid==j["transferId"] as? String,
                          let name=payload["playerName"] as? String,!name.isEmpty,name.count<=20,
                          let icon=payload["iconId"] as? String,self.match(icon,"^[A-Za-z0-9_-]{1,100}$"),
                          let last=payload["lastSyncedAt"],last is NSNull || last is String,
                          let proof=payload["confirmationPayload"] as? String,self.decode64(proof) != nil,proof.count<=2048,
                          let expiry=payload["expiresAt"] as? String else{throw Failure(code:"NATIVE_PROTOCOL_ERROR")}
                    j["verified"]=["transferId":tid,"playerName":name,"iconId":icon,"lastSyncedAt":last,"confirmationPayload":proof,"expiresAt":expiry]
                    j["phase"]="VERIFIED";try self.persistAccountJournal(j)
                } else if route=="POST /v1/transfers/complete",payload["transferStatus"] as? String=="COMPLETED" {
                    guard let p=payload["playerId"] as? String,self.match(p,"^[A-Za-z0-9_-]{12}$"),
                          let user=payload["authUsername"] as? String,self.match(user,"^[A-Za-z0-9_-]{1,100}$"),let generation=payload["deviceGeneration"] as? Int,generation>=2 else{throw Failure(code:"NATIVE_PROTOCOL_ERROR")}
                    j["result"]=["transferStatus":"COMPLETED","playerId":p,"authUsername":user,"deviceGeneration":generation]
                    j["phase"]="COMPLETED";try self.persistAccountJournal(j)
                } else if accountStatus,payload["deletionStatus"] as? String=="COMPLETED",payload["deletionId"] as? String==j["operationId"] as? String {
                    j["phase"]="COMPLETED";try self.persistAccountJournal(j);self.clearAccess()
                }
            } else if var j=journal,route=="POST /v1/me/deletion",(status==409 || status==503),
                      let json=try? JSONSerialization.jsonObject(with:data) as? [String:Any],let r=json["result"] as? [String:Any],
                      let code=r["code"] as? String,["ERASURE_INDEX_REVIEW_REQUIRED","ACCOUNT_BUSY"].contains(code) {
                // These domain rejections happen before the deletion transaction.
                j["phase"]="PREPARED";try self.persistAccountJournal(j)
            }
            if status==401{self.clearAccess()}
            // Only durable success from the configured authenticated server can authorize finish.
            if purchase && status==200,
               let json=try? JSONSerialization.jsonObject(with:data) as? [String:Any],
               let result=json["result"] as? [String:Any],result["status"] as? String=="SUCCESS",
               let payload=json["data"] as? [String:Any],let tx=payload["transactionId"] as? String,
               let body=call.getString("body"),let sent=try? JSONSerialization.jsonObject(with:Data(body.utf8)) as? [String:Any],
               sent["transactionId"] as? String==tx {self.confirmedPurchases.insert(tx)}

            guard let body=String(data:data,encoding:.utf8) else{throw Failure(code:"NATIVE_PROTOCOL_ERROR")}
            return ["httpStatus":status,"body":body]
        }
    }
    // StoreKit 2. Sandbox only; a release build requires a separate production review.
    private let storeIds:Set<String> = ["remove_ads","lux_pack_100","lux_pack_210","lux_pack_440"]
    private var confirmedPurchases=Set<String>() // protected by queue; re-confirm after restart
    private var storeBusy=false // main actor
    private var storeUpdates:Task<Void,Never>?
    deinit {storeUpdates?.cancel()}
    private func storeTask(_ call:CAPPluginCall,_ action:@escaping () async throws -> [String:Any]){
        Task { @MainActor in
            guard self.queue.sync(execute:{self.configuration?.purchaseEnabled==true}),!self.storeBusy else {
                call.reject("STORE_UNAVAILABLE","STORE_UNAVAILABLE");return
            }
            self.storeBusy=true
            defer {self.storeBusy=false}
            do {call.resolve(try await action())}
            catch let e as Failure {call.reject(e.code,e.code)}
            catch {call.reject("STORE_UNAVAILABLE","STORE_UNAVAILABLE")}
        }
    }
    private func transactionData(_ result:VerificationResult<StoreKit.Transaction>) throws -> [String:Any]{
        guard case .verified(let t)=result,t.environment == .sandbox,self.storeIds.contains(t.productID),t.appAccountToken != nil else {
            throw Failure(code:"STORE_TRANSACTION_REVIEW")
        }
        return ["transactionId":String(t.id),"productId":t.productID,"signedTransaction":result.jwsRepresentation]
    }
    @objc public func storeProducts(_ call:CAPPluginCall){
        storeTask(call){
            let products=try await Product.products(for:self.storeIds)
            return ["products":products.map{["productId":$0.id,"displayPrice":$0.displayPrice]}]
        }
    }
    @objc public func storePurchase(_ call:CAPPluginCall){
        storeTask(call){
            guard let id=call.getString("productId"),self.storeIds.contains(id),
                  let token=call.getString("appAccountToken"),let uuid=UUID(uuidString:token),
                  let product=try await Product.products(for:[id]).first else{throw Failure(code:"STORE_UNAVAILABLE")}
            guard product.type == (id == "remove_ads" ? .nonConsumable : .consumable) else {throw Failure(code:"STORE_PRODUCT_REVIEW")}
            let appTransaction=try await AppTransaction.shared
            guard case .verified(let app)=appTransaction,app.environment == .sandbox else{throw Failure(code:"STORE_SANDBOX_REQUIRED")}
            switch try await product.purchase(options:[.appAccountToken(uuid)]) {
            case .success(let verified):return ["status":"verified","transaction":try self.transactionData(verified)]
            case .pending:return ["status":"pending"]
            case .userCancelled:return ["status":"cancelled"]
            @unknown default:throw Failure(code:"STORE_UNAVAILABLE")
            }
        }
    }
    @objc public func storeUnfinished(_ call:CAPPluginCall){
        storeTask(call){
            var entries=[[String:Any]]()
            for await result in StoreKit.Transaction.unfinished{
                entries.append(try self.transactionData(result))
                if entries.count>=25{break}
            }
            return ["transactions":entries]
        }
    }
    @objc public func storeRestore(_ call:CAPPluginCall){
        storeTask(call){
            try await AppStore.sync() // explicit user action only
            var entries=[[String:Any]]()
            for await result in StoreKit.Transaction.currentEntitlements{
                if case .verified(let t)=result,t.productID=="remove_ads" {entries.append(try self.transactionData(result))}
            }
            return ["transactions":entries]
        }
    }
    @objc public func storeFinish(_ call:CAPPluginCall){
        storeTask(call){
            guard let id=call.getString("transactionId"),self.queue.sync(execute:{self.confirmedPurchases.contains(id)}) else {
                throw Failure(code:"STORE_CONFIRMATION_REQUIRED")
            }
            for await result in StoreKit.Transaction.unfinished {
                if case .verified(let t)=result,String(t.id)==id,t.environment == .sandbox {
                    await t.finish();break
                }
            }
            _ = self.queue.sync {self.confirmedPurchases.remove(id)}
            return ["ok":true]
        }
    }

}
