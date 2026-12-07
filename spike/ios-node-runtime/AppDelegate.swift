import UIKit
import WebKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    var window: UIWindow?

    func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
    ) -> Bool {
        let window = UIWindow(frame: UIScreen.main.bounds)
        window.rootViewController = RuntimeViewController()
        window.makeKeyAndVisible()
        self.window = window
        return true
    }
}

final class RuntimeViewController: UIViewController, WKNavigationDelegate {
    private let tavernURL = URL(string: "http://127.0.0.1:8123/")!
    private let privacyURL = URL(string: "https://www.chef25.com/privacy")!
    private let tavernWebView = WKWebView(frame: .zero)
    private let launchScreen = UIStoryboard(name: "LaunchScreen", bundle: nil).instantiateInitialViewController()!
    private var themeColorObservation: NSKeyValueObservation?
    private let statusLabel = UILabel()
    private let retryButton = UIButton(type: .custom)
    private let statusStack = UIStackView()
    private var runtimeStarted = false
    #if DEBUG
    private let isUITest = !(ProcessInfo.processInfo.environment["CHEF25_UI_TEST_MESSAGE"] ?? "").isEmpty
    private var automationStarted = false
    #endif

    override var preferredStatusBarStyle: UIStatusBarStyle {
        var red: CGFloat = 0, green: CGFloat = 0, blue: CGFloat = 0
        guard !tavernWebView.isHidden,
              tavernWebView.themeColor?.getRed(&red, green: &green, blue: &blue, alpha: nil) == true
        else { return .lightContent }
        return (0.299 * red + 0.587 * green + 0.114 * blue) > 0.5 ? .darkContent : .lightContent
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(named: "LaunchBackground")
        tavernWebView.isOpaque = false
        tavernWebView.backgroundColor = view.backgroundColor
        // Only Pocket Tavern's phone shell pads its bars for the full-screen viewport.
        let viewportScript = WKUserScript(source: """
            (() => {
                if (location.origin + '/' !== '\(tavernURL.absoluteString)') return;
                const viewport = document.querySelector('meta[name="viewport"]');
                if (!viewport) return;
                const root = document.documentElement;
                const update = () => {
                    const fit = root.matches('.pt-shell.pt-phone') ? 'cover' : 'contain';
                    const content = viewport.content.replace(/viewport-fit=[^, ]+/, 'viewport-fit=' + fit);
                    if (content !== viewport.content) viewport.content = content;
                };
                update();
                new MutationObserver(update).observe(root, { attributes: true, attributeFilter: ['class'] });
            })();
            """, injectionTime: .atDocumentEnd, forMainFrameOnly: true, in: .defaultClient)
        tavernWebView.configuration.userContentController.addUserScript(viewportScript)
        let privacyScript = WKUserScript(source: """
            (() => {
                if (location.origin + '/' !== '\(tavernURL.absoluteString)') return;
                const addPrivacyControls = container => {
                    if (!container) return;
                    let row = container.querySelector('.tavtale-privacy');
                    if (!row) {
                        row = document.createElement('div');
                        row.className = 'tavtale-privacy';
                        row.style.cssText = 'display:flex;align-items:center;flex-wrap:wrap;gap:0 1rem';
                        const link = document.createElement('a');
                        link.href = '\(privacyURL.absoluteString)';
                        link.textContent = 'TavTale 隐私政策 · Privacy Policy';
                        link.style.cssText = 'display:inline-flex;align-items:center;min-height:44px;text-decoration:underline';
                        row.append(link);
                        container.append(row);
                    }
                    if (document.documentElement.dataset.tavtaleModelPermissions === 'ready' && !row.querySelector('button')) {
                        const manage = document.createElement('button');
                        manage.type = 'button';
                        manage.textContent = '模型服务授权';
                        manage.style.cssText = 'min-height:44px;padding:0 .75em;border:1px solid currentColor;border-radius:8px;background:transparent;color:inherit;font:inherit';
                        manage.addEventListener('click', () => window.dispatchEvent(new Event('tavtale-model-permissions')));
                        row.append(manage);
                    }
                };
                const addPocketControls = () => addPrivacyControls(document.querySelector(
                    '#pt-page[data-page="pt-settings"] > .pt-page-body'
                ));
                const refreshControls = () => {
                    addPrivacyControls(document.querySelector('#user-settings-block > .flexFlowColumn'));
                    addPocketControls();
                };
                refreshControls();
                new MutationObserver(refreshControls).observe(document.documentElement, {
                    attributes: true, attributeFilter: ['data-tavtale-model-permissions']
                });
                // Pocket Tavern mounts its page on the body and replaces the page's children on navigation.
                new MutationObserver(changes => {
                    if (changes.some(({target}) => target === document.body || target.classList.contains('pt-page-body')))
                        addPocketControls();
                }).observe(document.body, {childList: true, subtree: true});
            })();
            """, injectionTime: .atDocumentEnd, forMainFrameOnly: true, in: .defaultClient)
        tavernWebView.configuration.userContentController.addUserScript(privacyScript)
        themeColorObservation = tavernWebView.observe(\.themeColor) { [weak self] _, _ in
            self?.setNeedsStatusBarAppearanceUpdate()
        }
        tavernWebView.navigationDelegate = self
        tavernWebView.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(tavernWebView)

        addChild(launchScreen)
        launchScreen.view.frame = view.bounds
        launchScreen.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(launchScreen.view)
        launchScreen.didMove(toParent: self)

        statusLabel.textColor = .white
        statusLabel.numberOfLines = 0
        statusLabel.font = .preferredFont(forTextStyle: .body)
        statusLabel.adjustsFontForContentSizeCategory = true
        statusLabel.textAlignment = .center
        var retryStyle = UIButton.Configuration.filled()
        retryStyle.title = "重试"
        retryStyle.baseBackgroundColor = UIColor(red: 66/255, green: 99/255, blue: 235/255, alpha: 1)
        retryStyle.baseForegroundColor = .white
        retryStyle.cornerStyle = .medium
        retryButton.configuration = retryStyle
        retryButton.addTarget(self, action: #selector(startTavern), for: .touchUpInside)
        statusStack.axis = .vertical
        statusStack.alignment = .center
        statusStack.spacing = 12
        statusStack.addArrangedSubview(statusLabel)
        statusStack.addArrangedSubview(retryButton)
        statusStack.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(statusStack)

        let safeArea = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            tavernWebView.topAnchor.constraint(equalTo: view.topAnchor),
            tavernWebView.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            tavernWebView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            tavernWebView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            statusStack.centerXAnchor.constraint(equalTo: safeArea.centerXAnchor),
            statusStack.centerYAnchor.constraint(equalTo: safeArea.centerYAnchor),
            statusStack.widthAnchor.constraint(equalTo: safeArea.widthAnchor, constant: -40),
            retryButton.heightAnchor.constraint(greaterThanOrEqualToConstant: 44),
        ])

        #if DEBUG
        if isUITest {
            tavernWebView.configuration.userContentController.add(self, name: "chef25Automation")
            NotificationCenter.default.addObserver(self, selector: #selector(applicationDidBecomeActive),
                name: UIApplication.didBecomeActiveNotification, object: nil)
        }
        #endif
        startTavern()
    }

    private func showStatus(_ message: String, canRetry: Bool = false) {
        launchScreen.view.isHidden = true
        statusLabel.text = message
        retryButton.isHidden = !canRetry
        statusStack.isHidden = false
        tavernWebView.isHidden = true
        setNeedsStatusBarAppearanceUpdate()
    }

    @objc private func startTavern() {
        launchScreen.view.isHidden = false
        statusStack.isHidden = true
        tavernWebView.isHidden = true
        setNeedsStatusBarAppearanceUpdate()
        if !runtimeStarted {
            guard let server = Bundle.main.path(forResource: "server", ofType: "js", inDirectory: "nodejs-project") else {
                showStatus("应用包缺少酒馆运行文件，请重新安装 App。")
                return
            }
            let dataRoot = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
                .appendingPathComponent("chef25-data", isDirectory: true)
            do {
                try FileManager.default.createDirectory(at: dataRoot, withIntermediateDirectories: true)
            } catch {
                showStatus("无法打开酒馆数据目录：\(error.localizedDescription)", canRetry: true)
                return
            }
            runtimeStarted = true
            Chef25StartNode(server, dataRoot.path)
        }
        waitForTavern(attemptsRemaining: 240)
    }

    private func waitForTavern(attemptsRemaining: Int) {
        guard attemptsRemaining > 0 else {
            showStatus("酒馆启动超时。可以重试，或彻底关闭 App 后重新打开。", canRetry: true)
            return
        }
        let request = URLRequest(url: tavernURL.appendingPathComponent("version"),
                                 cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 2)
        URLSession.shared.dataTask(with: request) { [weak self] data, response, _ in
            let ready = (response as? HTTPURLResponse)?.statusCode == 200
                && data.flatMap { String(data: $0, encoding: .utf8) }?.contains("1.19.0") == true
            DispatchQueue.main.async {
                guard let self else { return }
                if ready {
                    self.tavernWebView.load(URLRequest(url: self.tavernURL))
                } else {
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) {
                        self.waitForTavern(attemptsRemaining: attemptsRemaining - 1)
                    }
                }
            }
        }.resume()
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if action.navigationType == .linkActivated, action.request.url == privacyURL {
            decisionHandler(.cancel)
            UIApplication.shared.open(privacyURL)
            return
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        launchScreen.view.isHidden = true
        statusStack.isHidden = true
        tavernWebView.isHidden = false
        setNeedsStatusBarAppearanceUpdate()
        print("[Chef25NodeSpike] SillyTavern page loaded")
        #if DEBUG
        if isUITest {
            saveUITestSnapshot(named: "chef25-page-loaded.png")
            runAutomationIfRequested()
        }
        #endif
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        showNavigationError(error)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        showNavigationError(error)
    }

    private func showNavigationError(_ error: Error) {
        let failure = error as NSError
        guard !(failure.domain == NSURLErrorDomain && failure.code == NSURLErrorCancelled) else { return }
        showStatus("酒馆页面加载失败：\(failure.localizedDescription)", canRetry: true)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        showStatus("酒馆页面已关闭，可以重新加载。", canRetry: true)
    }

    #if DEBUG
    private func runAutomationIfRequested() {
        guard !automationStarted,
              let message = ProcessInfo.processInfo.environment["CHEF25_UI_TEST_MESSAGE"],
              !message.isEmpty else {
            return
        }
        automationStarted = true

        let apiURL = ProcessInfo.processInfo.environment["CHEF25_UI_TEST_API_URL"] ?? ""
        let model = ProcessInfo.processInfo.environment["CHEF25_UI_TEST_MODEL"] ?? ""
        guard let valuesData = try? JSONSerialization.data(withJSONObject: [message, apiURL, model]),
              let values = String(data: valuesData, encoding: .utf8) else {
            print("[Chef25NodeSpike] could not encode UI test message")
            return
        }

        let script = """
            (() => {
                const [text, apiURL, model] = \(values);
                let attempts = 0;
                const notify = value => {
                    try {
                        window.webkit.messageHandlers.chef25Automation.postMessage(value);
                    } catch {}
                };
                const sendWhenReady = () => {
                    const textarea = document.querySelector('#send_textarea');
                    const sendButton = document.querySelector('#send_but');
                    if (!textarea || !sendButton || sendButton.classList.contains('displayNone')) {
                        attempts += 1;
                        if (attempts < 80) {
                            setTimeout(sendWhenReady, 250);
                        }
                        return;
                    }
                    textarea.focus();
                    textarea.value = text;
                    textarea.dispatchEvent(new InputEvent('input', {
                        bubbles: true,
                        inputType: 'insertText',
                        data: text,
                    }));
                    setTimeout(() => {
                        sendButton.click();
                        notify('message submitted: ' + text);
                        setTimeout(() => notify('request-snapshot'), 5000);
                    }, 250);
                };
                const configureAndSend = () => {
                    if (!window.jQuery) {
                        setTimeout(configureAndSend, 250);
                        return;
                    }
                    if (apiURL) {
                        window.jQuery('#main_api').val('openai').trigger('change');
                        window.jQuery('#chat_completion_source').val('custom').trigger('change');
                        window.jQuery('#custom_api_url_text').val(apiURL).trigger('input');
                        window.jQuery('#custom_model_id').val(model || 'chef25-local-fake').trigger('input');
                        window.jQuery('#api_key_custom').val('').trigger('input');
                        notify('custom API configured: ' + apiURL + ' / ' + (model || 'chef25-local-fake'));
                        setTimeout(sendWhenReady, 1500);
                    } else {
                        sendWhenReady();
                    }
                };
                setTimeout(configureAndSend, 1500);
            })();
            """

        tavernWebView.evaluateJavaScript(script) { _, error in
            if let error {
                print("[Chef25NodeSpike] UI automation failed: \(error)")
            } else {
                print("[Chef25NodeSpike] UI automation started")
            }
        }
    }

    @objc private func applicationDidBecomeActive() {
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { [weak self] in
            self?.saveUITestSnapshot(named: "chef25-foreground-recovery.png")
        }
    }

    private func saveUITestSnapshot(named filename: String) {
        guard view.bounds.width > 0, view.bounds.height > 0 else {
            print("[Chef25NodeSpike] screenshot skipped: view has no size")
            return
        }
        let renderer = UIGraphicsImageRenderer(bounds: view.bounds)
        let image = renderer.image { _ in
            view.drawHierarchy(in: view.bounds, afterScreenUpdates: true)
        }
        guard let data = image.pngData() else {
            print("[Chef25NodeSpike] screenshot failed: could not encode PNG")
            return
        }
        let documents = FileManager.default.urls(
            for: .documentDirectory,
            in: .userDomainMask
        )[0]
        let destination = documents.appendingPathComponent(filename)
        do {
            try data.write(to: destination, options: .atomic)
            print("[Chef25NodeSpike] screenshot saved: \(filename)")
        } catch {
            print("[Chef25NodeSpike] screenshot write failed: \(error)")
        }
    }
    #endif
}

#if DEBUG
extension RuntimeViewController: WKScriptMessageHandler {
    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage
    ) {
        guard message.name == "chef25Automation" else { return }
        print("[Chef25NodeSpike] automation: \(message.body)")
        if message.body as? String == "request-snapshot" {
            saveUITestSnapshot(named: "chef25-shell-tavern-reply.png")
        }
    }
}
#endif
