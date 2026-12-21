#if DEBUG
import Foundation
import Capacitor
import Security
import CryptoKit

// Test-only native bridge. No caller-supplied key names, secrets, file paths,
// or messages; none of the test secrets or private keys cross the JS bridge.
@objc(NativeSecurityPoCPlugin)
public final class NativeSecurityPoCPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NativeSecurityPoCPlugin"
    public let jsName = "NativeSecurityPoC"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "keychainCRUD", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "keychainSave", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "keychainVerify", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "keychainDelete", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "enclaveCreate", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "enclaveVerify", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "enclaveRotate", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "enclaveDelete", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "sqliteProtection", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "sqliteProtectionCheck", returnType: CAPPluginReturnPromise)
    ]

    private struct Failure: LocalizedError {
        let message: String
        var errorDescription: String? { message }
    }

    private let service = "com.onestrokeonline.game.poc.keychain.v1"
    private let keyTag = Data("com.onestrokeonline.game.poc.enclave.v1".utf8)
    private let lock = NSLock()

    private func check(_ condition: Bool, _ message: String) throws {
        if !condition { throw Failure(message: message) }
    }

    private func requireStatus(_ status: OSStatus, _ operation: String) throws {
        if status != errSecSuccess {
            throw Failure(message: "\(operation): OSStatus \(status)")
        }
    }

    private func cryptoFailure(_ operation: String, _ error: Unmanaged<CFError>?) -> Failure {
        let code = error.map { CFErrorGetCode($0.takeRetainedValue()) }
        return Failure(message: "\(operation): \(code.map { String($0) } ?? "unknown error")")
    }

    private func perform(_ call: CAPPluginCall, _ operation: () throws -> String) {
        lock.lock()
        defer { lock.unlock() }
        do {
            call.resolve(["detail": try operation()])
        } catch {
            call.reject(error.localizedDescription)
        }
    }

    private func fingerprint(_ data: Data) -> String {
        SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
    }

    private func randomData() throws -> Data {
        var bytes = [UInt8](repeating: 0, count: 32)
        let status = bytes.withUnsafeMutableBytes {
            SecRandomCopyBytes(kSecRandomDefault, $0.count, $0.baseAddress!)
        }
        try requireStatus(status, "Random test data")
        return Data(bytes)
    }

    private func itemQuery(_ account: String) -> [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecAttrSynchronizable as String: false
        ]
    }

    private func readItem(_ account: String) throws -> Data? {
        var query = itemQuery(account)
        query[kSecReturnData as String] = true
        query[kSecReturnAttributes as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne

        var result: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        if status == errSecItemNotFound { return nil }
        try requireStatus(status, "Keychain read")
        guard let item = result as? [String: Any],
              let data = item[kSecValueData as String] as? Data,
              let accessibility = item[kSecAttrAccessible as String] as? String else {
            throw Failure(message: "Keychain returned unexpected item attributes")
        }
        try check(accessibility == (kSecAttrAccessibleWhenUnlockedThisDeviceOnly as String),
                  "Unexpected Keychain accessibility")
        // A nonsynchronizable item may omit this attribute in the response.
        try check((item[kSecAttrSynchronizable as String] as? Bool) != true,
                  "Unexpected synchronizable Keychain item")
        try check(data.count == 32, "Unexpected PoC data format")
        return data
    }

    private func deleteItem(_ account: String) throws {
        let status = SecItemDelete(itemQuery(account) as CFDictionary)
        if status != errSecItemNotFound { try requireStatus(status, "Keychain delete") }
        let result = try readItem(account)
        try check(result == nil, "Keychain deletion verification failed")
    }

    private func addItem(_ account: String, _ data: Data) throws {
        var query = itemQuery(account)
        query[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        query[kSecValueData as String] = data
        try requireStatus(SecItemAdd(query as CFDictionary, nil), "Keychain add")
    }

    private func updateItem(_ account: String, _ data: Data) throws {
        try requireStatus(SecItemUpdate(
            itemQuery(account) as CFDictionary,
            [kSecValueData as String: data] as CFDictionary
        ), "Keychain update")
    }

    @objc func keychainCRUD(_ call: CAPPluginCall) {
        perform(call) {
            let account = "crud"
            try deleteItem(account)
            let first = try randomData()
            let second = try randomData()
            try addItem(account, first)
            let inserted = try readItem(account)
            try check(inserted == first, "Keychain inserted data mismatch")
            try updateItem(account, second)
            let updated = try readItem(account)
            try check(updated == second && first != second, "Keychain update mismatch")
            try deleteItem(account)
            return "Add / read / update / delete OK; WhenUnlockedThisDeviceOnly; no sync"
        }
    }

    @objc func keychainSave(_ call: CAPPluginCall) {
        perform(call) {
            let account = "persistence"
            let data = try randomData()
            if try readItem(account) == nil {
                try addItem(account, data)
            } else {
                try updateItem(account, data)
            }
            let stored = try readItem(account)
            try check(stored == data, "Keychain save verification failed")
            return "Dummy data SHA-256: \(fingerprint(data))"
        }
    }

    @objc func keychainVerify(_ call: CAPPluginCall) {
        perform(call) {
            guard let data = try readItem("persistence") else {
                throw Failure(message: "No saved PoC item; save before restarting")
            }
            return "Dummy data SHA-256: \(fingerprint(data))"
        }
    }

    @objc func keychainDelete(_ call: CAPPluginCall) {
        perform(call) {
            try deleteItem("persistence")
            try deleteItem("crud")
            return "PoC Keychain items absent"
        }
    }

    // A persistent SecKey is created explicitly in Secure Enclave. No software
    // fallback during PoC: lack of hardware or access is reported as failure.
    private func enclaveQuery() -> [String: Any] {
        [
            kSecClass as String: kSecClassKey,
            kSecAttrApplicationTag as String: keyTag,
            kSecAttrKeyType as String: kSecAttrKeyTypeECSECPrimeRandom,
            kSecAttrKeyClass as String: kSecAttrKeyClassPrivate
        ]
    }

    private func findKey() throws -> SecKey? {
        var query = enclaveQuery()
        query[kSecReturnRef as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        if status == errSecItemNotFound { return nil }
        try requireStatus(status, "Secure Enclave key lookup")
        guard let result = result, CFGetTypeID(result) == SecKeyGetTypeID() else {
            throw Failure(message: "Unexpected key reference")
        }
        return (result as! SecKey)
    }

    private func createKey() throws -> SecKey {
        try check(SecureEnclave.isAvailable, "Secure Enclave unavailable")
        var accessError: Unmanaged<CFError>?
        guard let access = SecAccessControlCreateWithFlags(
            nil, kSecAttrAccessibleWhenUnlockedThisDeviceOnly,
            .privateKeyUsage, &accessError
        ) else {
            throw cryptoFailure("Create key access control", accessError)
        }
        let attributes: [String: Any] = [
            kSecAttrKeyType as String: kSecAttrKeyTypeECSECPrimeRandom,
            kSecAttrKeySizeInBits as String: 256,
            kSecAttrTokenID as String: kSecAttrTokenIDSecureEnclave,
            kSecPrivateKeyAttrs as String: [
                kSecAttrIsPermanent as String: true,
                kSecAttrApplicationTag as String: keyTag,
                kSecAttrAccessControl as String: access
            ]
        ]
        var error: Unmanaged<CFError>?
        guard let key = SecKeyCreateRandomKey(attributes as CFDictionary, &error) else {
            throw cryptoFailure("Create Secure Enclave key", error)
        }
        return key
    }

    private func deleteKey() throws {
        let status = SecItemDelete(enclaveQuery() as CFDictionary)
        if status != errSecItemNotFound { try requireStatus(status, "Secure Enclave key delete") }
        let found = try findKey()
        try check(found == nil, "Secure Enclave key still present")
    }

    private func verifyKey(_ key: SecKey) throws -> String {
        guard let attributes = SecKeyCopyAttributes(key) as? [String: Any] else {
            throw Failure(message: "Key attributes unavailable")
        }
        try check((attributes[kSecAttrTokenID as String] as? String) ==
                  (kSecAttrTokenIDSecureEnclave as String), "Key is not Secure Enclave backed")
        try check((attributes[kSecAttrKeySizeInBits as String] as? Int) == 256,
                  "Unexpected key size")

        var exportError: Unmanaged<CFError>?
        let exportedPrivate = SecKeyCopyExternalRepresentation(key, &exportError)
        if let exportError = exportError { _ = exportError.takeRetainedValue() }
        try check(exportedPrivate == nil, "Private key unexpectedly exportable")

        guard let publicKey = SecKeyCopyPublicKey(key) else {
            throw Failure(message: "Public key unavailable")
        }
        var publicError: Unmanaged<CFError>?
        guard let publicBytes = SecKeyCopyExternalRepresentation(publicKey, &publicError) as Data? else {
            throw cryptoFailure("Export public key", publicError)
        }
        try check(publicBytes.count == 65 && publicBytes.first == 0x04,
                  "Expected uncompressed P-256 X9.63 public key")

        // Verify independently by importing only the PUBLIC key into CryptoKit.
        let verifier = try P256.Signing.PublicKey(x963Representation: publicBytes)
        let challenge = try randomData()
        let algorithm = SecKeyAlgorithm.ecdsaSignatureMessageX962SHA256
        try check(SecKeyIsAlgorithmSupported(key, .sign, algorithm), "Signing algorithm unsupported")
        var signError: Unmanaged<CFError>?
        guard let signature = SecKeyCreateSignature(key, algorithm, challenge as CFData, &signError) as Data? else {
            throw cryptoFailure("Sign test challenge", signError)
        }
        let parsed = try P256.Signing.ECDSASignature(derRepresentation: signature)
        try check(verifier.isValidSignature(parsed, for: challenge), "Valid signature rejected")
        var tampered = challenge
        tampered[0] ^= 1
        try check(!verifier.isValidSignature(parsed, for: tampered), "Tampered challenge accepted")
        return fingerprint(publicBytes)
    }

    @objc func enclaveCreate(_ call: CAPPluginCall) {
        perform(call) {
            let existing = try findKey()
            let key: SecKey
            if let existing = existing { key = existing } else { key = try createKey() }
            let hash = try verifyKey(key)
            return "P-256 / ECDSA-SHA256 / DER; private export denied; tamper rejected\nPublic key SHA-256: \(hash)"
        }
    }

    @objc func enclaveVerify(_ call: CAPPluginCall) {
        perform(call) {
            guard let key = try findKey() else {
                throw Failure(message: "No PoC key; create before restarting")
            }
            let hash = try verifyKey(key)
            return "Existing key signed successfully; tamper rejected\nPublic key SHA-256: \(hash)"
        }
    }

    @objc func enclaveRotate(_ call: CAPPluginCall) {
        perform(call) {
            // Requires an existing test key so rotation is not confused with creation.
            guard let old = try findKey() else {
                throw Failure(message: "Create a PoC key first")
            }
            let oldHash = try verifyKey(old)
            try deleteKey()
            let newHash = try verifyKey(createKey())
            try check(oldHash != newHash, "Key rotation did not change public key")
            return "Old PoC key deleted; new key verified\nOld: \(oldHash)\nNew: \(newHash)"
        }
    }

    @objc func enclaveDelete(_ call: CAPPluginCall) {
        perform(call) {
            try deleteKey()
            return "PoC Secure Enclave key absent"
        }
    }

    // Restrict access to the dedicated directory configured in capacitor.config.ts.
    // Check-only mode never changes attributes; enables comparison after restart.
    private func checkFileProtection(apply: Bool) throws -> String {
        let manager = FileManager.default
        let library = try manager.url(for: .libraryDirectory, in: .userDomainMask,
                                      appropriateFor: nil, create: false)
        let folder = library.appendingPathComponent("OneStrokeSQLite", isDirectory: true)
        let folderValues = try folder.resourceValues(forKeys: [.isDirectoryKey, .isSymbolicLinkKey, .isExcludedFromBackupKey])
        try check(folderValues.isDirectory == true && folderValues.isSymbolicLink != true, "SQLite folder unavailable")
        // Plugin 9.0.0 sets this flag via iosExcludeFromBackup.
        try check(folderValues.isExcludedFromBackup == true, "SQLite folder is not backup-excluded")
        let names = ["poc_sqlite_persistenceSQLite.db", "poc_sqlite_persistence.db"]
        var allowed = Set<String>()
        for name in names {
            allowed.formUnion([name, name + "-wal", name + "-shm", name + "-journal"])
        }

        // Verify protection on the existing database and observed sidecars.
        // Folder protection is applied so newly created files can inherit it;
        // inheritance still needs repeat testing on the device.
        var files = try manager.contentsOfDirectory(at: folder,
            includingPropertiesForKeys: [.isRegularFileKey, .isSymbolicLinkKey], options: [])
            .filter { allowed.contains($0.lastPathComponent) }
        try check(files.contains { names.contains($0.lastPathComponent) }, "Save SQLite persistence data first")
        files.insert(folder, at: 0)
        var reports = [String]()
        for file in files {
            let values = try file.resourceValues(forKeys: [.isRegularFileKey, .isSymbolicLinkKey])
            try check(values.isSymbolicLink != true && (file == folder || values.isRegularFile == true),
                      "Unexpected filesystem entry")
            if apply {
                try manager.setAttributes([.protectionKey: FileProtectionType.complete],
                                          ofItemAtPath: file.path)
                var url = file
                var resource = URLResourceValues()
                resource.isExcludedFromBackup = true
                try url.setResourceValues(resource)
            }
            let fresh = URL(fileURLWithPath: file.path, isDirectory: file == folder)
            let attrs = try manager.attributesOfItem(atPath: fresh.path)
            let protection = attrs[.protectionKey]
            let complete = (protection as? FileProtectionType) == .complete ||
                (protection as? String) == FileProtectionType.complete.rawValue
            let excluded = try fresh.resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup
            try check(complete && excluded == true, "Protection or backup attribute mismatch: \(file.lastPathComponent)")
            reports.append("\(file.lastPathComponent): Complete / backup-excluded")
        }
        return reports.sorted().joined(separator: "\n") +
            "\nOnly listed entries verified; absent sidecars and actual restore remain untested."
    }

    @objc func sqliteProtection(_ call: CAPPluginCall) {
        perform(call) { try checkFileProtection(apply: true) }
    }

    @objc func sqliteProtectionCheck(_ call: CAPPluginCall) {
        perform(call) { try checkFileProtection(apply: false) }
    }
}
#endif
