import SwiftUI
import Capacitor

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        #if DEBUG
        NativePoCViewController()
        #else
        CAPBridgeViewController()
        #endif
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}

#if DEBUG
final class NativePoCViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(NativeSecurityPoCPlugin())
    }
}
#endif
