import Capacitor

@objc(AnimeBridgeViewController)
final class AnimeBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(AnimeStorePlugin())
    }
}
