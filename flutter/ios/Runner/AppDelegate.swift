import AVFoundation
import AuthenticationServices
import CloudKit
import CryptoKit
import Flutter
import LocalAuthentication
import Security
import UIKit
import UniformTypeIdentifiers
import UserNotifications

@main
@objc class AppDelegate: FlutterAppDelegate, FlutterImplicitEngineDelegate {
  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    UNUserNotificationCenter.current().delegate = ReplyNotify.shared
    ShareInbox.drain()
    _ = NotificationCenter.default.addObserver(
      forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main
    ) { _ in
      ShareInbox.drain()
    }
    NotificationCenter.default.addObserver(
      self,
      selector: #selector(duoRegionsMayHaveChanged),
      name: UIApplication.didBecomeActiveNotification,
      object: nil
    )
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  @objc private func duoRegionsMayHaveChanged() {
    DuoRegionProbe.refresh()
  }

  func didInitializeImplicitFlutterEngine(_ engineBridge: FlutterImplicitEngineBridge) {
    let registry = engineBridge.pluginRegistry
    GeneratedPluginRegistrant.register(with: registry)
    if let registrar = registry.registrar(forPlugin: "NymbotIntents") {
      Intents.attach(registrar.messenger())
    }
    if let registrar = registry.registrar(forPlugin: "NymbotDictation") {
      let channel = FlutterMethodChannel(
        name: "ai.nymbot/dictate", binaryMessenger: registrar.messenger())
      channel.setMethodCallHandler { call, result in
        Dictation.handle(call, result: result)
      }
    }
    if let registrar = registry.registrar(forPlugin: "NymbotVaultKey") {
      let channel = FlutterMethodChannel(
        name: "ai.nymbot/vault_key", binaryMessenger: registrar.messenger())
      channel.setMethodCallHandler { call, result in
        VaultKey.handle(call, result: result)
      }
    }
    if let registrar = registry.registrar(forPlugin: "NymbotSecure") {
      let channel = FlutterMethodChannel(
        name: "ai.nymbot/secure", binaryMessenger: registrar.messenger())
      channel.setMethodCallHandler { call, result in
        SecretClipboard.handle(call, result: result)
      }
    }
    if let registrar = registry.registrar(forPlugin: "NymbotClipboard") {
      let channel = FlutterMethodChannel(
        name: "ai.nymbot/clipboard", binaryMessenger: registrar.messenger())
      channel.setMethodCallHandler { call, result in
        let board = UIPasteboard.general
        switch call.method {
        case "hasImage":
          result(board.hasImages)
        case "readImage":
          let asked = (call.arguments as? [String: Any])?["limit"] as? Int ?? 0
          let limit = asked > 0 ? min(asked, 64 * 1024 * 1024) : 25 * 1024 * 1024
          let kinds: [(UTType, String)] = [
            (.png, "image/png"),
            (.jpeg, "image/jpeg"),
            (.gif, "image/gif"),
            (.webP, "image/webp"),
          ]
          for (kind, mime) in kinds {
            if let data = board.data(forPasteboardType: kind.identifier), !data.isEmpty {
              result([
                "mimeType": mime,
                "bytes": FlutterStandardTypedData(bytes: Data(data.prefix(limit + 1))),
              ])
              return
            }
          }
          if let image = board.image, let data = image.jpegData(compressionQuality: 0.9) {
            result([
              "mimeType": "image/jpeg",
              "bytes": FlutterStandardTypedData(bytes: Data(data.prefix(limit + 1))),
            ])
            return
          }
          result(nil)
        default:
          result(FlutterMethodNotImplemented)
        }
      }
    }
    if let registrar = registry.registrar(forPlugin: "NymbotReplyNotify") {
      ReplyNotify.register(with: registrar)
    }
    if let registrar = registry.registrar(forPlugin: "NymbotPasskey") {
      let channel = FlutterMethodChannel(
        name: "ai.nymbot/passkey", binaryMessenger: registrar.messenger())
      channel.setMethodCallHandler { call, result in
        Passkeys.handle(call, result: result)
      }
    }
    if let registrar = registry.registrar(forPlugin: "NymbotCloudKit") {
      let channel = FlutterMethodChannel(
        name: "ai.nymbot/cloudkit", binaryMessenger: registrar.messenger())
      channel.setMethodCallHandler { call, result in
        KeyBackupCloud.handle(call, result: result)
      }
    }
    if let registrar = registry.registrar(forPlugin: "NymbotDuoRegions") {
      DuoRegionProbe.register(with: registrar.messenger())
    }
    if let registrar = registry.registrar(forPlugin: "NymbotLinks") {
      registrar.addSceneDelegate(SceneLinks.shared)
    }
  }
}

final class SceneLinks: NSObject, FlutterSceneLifeCycleDelegate {
  static let shared = SceneLinks()

  @objc(scene:willConnectToSession:options:)
  func scene(
    _ scene: UIScene, willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions?
  ) -> Bool {
    guard let options = connectionOptions else { return false }
    var handled = false
    for context in options.urlContexts where handleURL(context.url) {
      handled = true
    }
    for activity in options.userActivities where handleActivity(activity) {
      handled = true
    }
    return handled
  }

  @objc(scene:openURLContexts:)
  func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) -> Bool {
    var handled = false
    for context in URLContexts where handleURL(context.url) {
      handled = true
    }
    return handled
  }

  @objc(scene:continueUserActivity:)
  func scene(_ scene: UIScene, continue userActivity: NSUserActivity) -> Bool {
    return handleActivity(userActivity)
  }

  private func handleURL(_ url: URL) -> Bool {
    guard url.scheme?.lowercased() == "nymbot" else { return false }
    if url.host?.lowercased() == "share" { ShareInbox.drain() }
    return true
  }

  private func handleActivity(_ activity: NSUserActivity) -> Bool {
    guard activity.activityType == NSUserActivityTypeBrowsingWeb, let url = activity.webpageURL
    else { return false }
    Intents.deliver(["type": "link", "url": url.absoluteString])
    return true
  }
}

class SceneDelegate: FlutterSceneDelegate {}

final class DuoRegionProbe: UIView {
  private static var channel: FlutterMethodChannel?
  private static weak var probe: DuoRegionProbe?
  private var geometryWatch: NSKeyValueObservation?
  private var last: [[Double]]?

  static func register(with messenger: FlutterBinaryMessenger) {
    let made = FlutterMethodChannel(name: "ai.nymbot/duo_regions", binaryMessenger: messenger)
    made.setMethodCallHandler { call, result in
      guard call.method == "current" else {
        result(FlutterMethodNotImplemented)
        return
      }
      let probe = install()
      probe?.last = probe?.rects()
      result(probe?.last)
    }
    channel = made
  }

  static func refresh() {
    install()?.report()
  }

  private static func install() -> DuoRegionProbe? {
    guard #available(iOS 27.1, *) else { return nil }
    if let probe = probe, probe.superview != nil { return probe }
    let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
    let host = scenes.lazy.compactMap { scene in
      scene.windows.first(where: { $0.isKeyWindow }) ?? scene.windows.first
    }.first
    guard let root = host?.rootViewController?.view else { return nil }
    let made = DuoRegionProbe(frame: root.bounds)
    made.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    made.isUserInteractionEnabled = false
    made.backgroundColor = .clear
    made.accessibilityElementsHidden = true
    root.insertSubview(made, at: 0)
    probe = made
    return made
  }

  override init(frame: CGRect) {
    super.init(frame: frame)
    if #available(iOS 27.1, *) {
      _ = registerForTraitChanges([UITraitHorizontalSizeClass.self, UITraitVerticalSizeClass.self]) {
        (probe: DuoRegionProbe, _: UITraitCollection) in
        probe.report()
      }
    }
  }

  required init?(coder: NSCoder) {
    super.init(coder: coder)
  }

  override class var requiresConstraintBasedLayout: Bool { true }

  override func updateConstraints() {
    report()
    super.updateConstraints()
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    setNeedsUpdateConstraints()
    geometryWatch = nil
    if #available(iOS 27.1, *), let scene = window?.windowScene {
      geometryWatch = scene.observe(\.effectiveGeometry, options: [.new]) { [weak self] _, _ in
        DispatchQueue.main.async { self?.report() }
      }
    }
    report()
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    report()
  }

  private func rects() -> [[Double]]? {
    guard #available(iOS 27.1, *), let root = superview else { return nil }
    return reservedRegions(kind: .occlusion).map { region in
      let frame = convert(region.frame, to: root)
      return [Double(frame.minX), Double(frame.minY), Double(frame.width), Double(frame.height)]
    }
  }

  private func report() {
    guard let rects = rects(), rects != last else { return }
    last = rects
    DuoRegionProbe.channel?.invokeMethod("regions", arguments: rects)
  }
}

enum Intents {
  private static var channel: FlutterMethodChannel?
  private static var pending: [[String: Any]] = []
  private static var listening = false

  static func attach(_ messenger: FlutterBinaryMessenger) {
    listening = false
    let made = FlutterMethodChannel(name: "ai.nymbot/intents", binaryMessenger: messenger)
    made.setMethodCallHandler { call, result in
      if call.method == "initial" {
        let held = pending
        pending = []
        listening = true
        result(held)
      } else {
        result(FlutterMethodNotImplemented)
      }
    }
    channel = made
  }

  static func deliver(_ payload: [String: Any]) {
    if listening, let channel = channel {
      channel.invokeMethod("incoming", arguments: payload)
    } else {
      pending.append(payload)
    }
  }
}

enum ShareInbox {
  static let group = "group.ai.nymbot"
  static let maxFileBytes = 50 * 1024 * 1024
  static let maxTotalBytes = 80 * 1024 * 1024
  static let maxFiles = 10
  private static let queue = DispatchQueue(label: "ai.nymbot.share-inbox")
  private static let stale: TimeInterval = 3600

  static func drain() {
    queue.async {
      let found = collect()
      if found.isEmpty { return }
      DispatchQueue.main.async {
        for payload in found { Intents.deliver(payload) }
      }
    }
  }

  static func collect() -> [[String: Any]] {
    let manager = FileManager.default
    guard
      let root = manager.containerURL(forSecurityApplicationGroupIdentifier: group)?
        .appendingPathComponent("ShareInbox", isDirectory: true),
      let entries = try? manager.contentsOfDirectory(
        at: root, includingPropertiesForKeys: [.creationDateKey, .isSymbolicLinkKey, .isDirectoryKey],
        options: [.skipsHiddenFiles])
    else {
      return []
    }
    let dated = entries.map { entry -> (URL, Date) in
      let made = (try? entry.resourceValues(forKeys: [.creationDateKey]).creationDate) ?? Date()
      return (entry, made)
    }
    var found: [[String: Any]] = []
    for (entry, made) in dated.sorted(by: { $0.1 < $1.1 }) {
      let entryValues = try? entry.resourceValues(forKeys: [.isSymbolicLinkKey, .isDirectoryKey])
      if entryValues?.isSymbolicLink == true || entryValues?.isDirectory != true {
        try? manager.removeItem(at: entry)
        continue
      }
      let manifestUrl = entry.appendingPathComponent("manifest.json")
      let manifestValues = try? manifestUrl.resourceValues(forKeys: [.isSymbolicLinkKey, .isRegularFileKey])
      if manifestValues?.isSymbolicLink == true {
        try? manager.removeItem(at: entry)
        continue
      }
      guard manifestValues?.isRegularFile == true, let data = try? Data(contentsOf: manifestUrl) else {
        if Date().timeIntervalSince(made) > stale { try? manager.removeItem(at: entry) }
        continue
      }
      defer { try? manager.removeItem(at: entry) }
      guard let manifest = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else {
        continue
      }
      if let payload = payload(manifest, in: entry) { found.append(payload) }
    }
    return found
  }

  private static func payload(_ manifest: [String: Any], in folder: URL) -> [String: Any]? {
    let text = (manifest["text"] as? String) ?? ""
    var files: [[String: Any]] = []
    var total = 0
    for item in (manifest["files"] as? [[String: Any]] ?? []).prefix(maxFiles) {
      guard
        let stored = item["file"] as? String,
        stored.range(of: "^[0-9a-f]{32}$", options: .regularExpression) != nil
      else { continue }
      let url = folder.appendingPathComponent(stored)
      let values = try? url.resourceValues(forKeys: [.fileSizeKey, .isSymbolicLinkKey, .isRegularFileKey])
      if values?.isSymbolicLink == true || values?.isRegularFile != true { continue }
      let size = values?.fileSize ?? Int.max
      guard size <= maxFileBytes, total + size <= maxTotalBytes,
        let bytes = try? Data(contentsOf: url)
      else { continue }
      total += bytes.count
      files.append([
        "name": label(item["name"] as? String ?? ""),
        "bytes": FlutterStandardTypedData(bytes: bytes),
      ])
    }
    if text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && files.isEmpty {
      return nil
    }
    return ["type": "share", "text": text, "files": files]
  }

  static func label(_ raw: String) -> String {
    var name = raw.components(separatedBy: CharacterSet(charactersIn: "/\\")).last ?? ""
    name = String(
      String.UnicodeScalarView(
        name.unicodeScalars.filter {
          !CharacterSet.controlCharacters.contains($0) && $0.properties.generalCategory != .format
        }))
    name = name.trimmingCharacters(in: .whitespaces)
    while name.hasPrefix(".") { name.removeFirst() }
    name = name.trimmingCharacters(in: .whitespaces)
    if name.count > 120 {
      let ext = (name as NSString).pathExtension
      let tail = ext.isEmpty || ext.count > 9 ? "" : ".\(ext)"
      name = String(name.prefix(120 - tail.count)) + tail
    }
    return name.isEmpty ? "shared" : name
  }
}

enum SecretClipboard {
  static func handle(_ call: FlutterMethodCall, result: @escaping FlutterResult) {
    switch call.method {
    case "copySecret":
      let args = call.arguments as? [String: Any] ?? [:]
      guard let text = args["text"] as? String else {
        result(FlutterError(code: "failed", message: nil, details: nil))
        return
      }
      let seconds = (args["seconds"] as? NSNumber)?.doubleValue ?? 60
      UIPasteboard.general.setItems(
        [[UTType.plainText.identifier: text]],
        options: [.localOnly: true, .expirationDate: Date().addingTimeInterval(seconds)])
      result(true)
    case "secure":
      result(nil)
    default:
      result(FlutterMethodNotImplemented)
    }
  }
}

enum VaultKey {
  private static let base: [String: Any] = [
    kSecClass as String: kSecClassGenericPassword,
    kSecAttrService as String: "ai.nymbot.vault",
    kSecAttrAccount as String: "vault_key",
  ]

  static func handle(_ call: FlutterMethodCall, result: @escaping FlutterResult) {
    let args = call.arguments as? [String: Any] ?? [:]
    let reply: (Any?) -> Void = { value in DispatchQueue.main.async { result(value) } }
    switch call.method {
    case "store":
      guard let secret = args["secret"] as? String, let data = secret.data(using: .utf8) else {
        result(FlutterError(code: "failed", message: nil, details: nil))
        return
      }
      DispatchQueue.global(qos: .userInitiated).async { reply(store(data)) }
    case "load":
      let title = args["title"] as? String ?? ""
      let cancel = args["cancel"] as? String ?? ""
      DispatchQueue.global(qos: .userInitiated).async { reply(load(title, cancel)) }
    case "erase":
      DispatchQueue.global(qos: .userInitiated).async {
        SecItemDelete(base as CFDictionary)
        reply(nil)
      }
    default:
      result(FlutterMethodNotImplemented)
    }
  }

  private static func store(_ data: Data) -> Any? {
    SecItemDelete(base as CFDictionary)
    guard
      let access = SecAccessControlCreateWithFlags(
        nil, kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly, .biometryCurrentSet, nil)
    else {
      return FlutterError(code: "unavailable", message: nil, details: nil)
    }
    var query = base
    query[kSecAttrAccessControl as String] = access
    query[kSecValueData as String] = data
    let status = SecItemAdd(query as CFDictionary, nil)
    if status == errSecSuccess { return nil }
    return failure(status)
  }

  private static func load(_ title: String, _ cancel: String) -> Any? {
    let context = LAContext()
    context.localizedReason = title
    context.localizedCancelTitle = cancel
    context.localizedFallbackTitle = ""
    var query = base
    query[kSecReturnData as String] = true
    query[kSecMatchLimit as String] = kSecMatchLimitOne
    query[kSecUseAuthenticationContext as String] = context
    var item: CFTypeRef?
    let status = SecItemCopyMatching(query as CFDictionary, &item)
    if status == errSecItemNotFound { return nil }
    guard status == errSecSuccess else { return failure(status) }
    guard let data = item as? Data, let secret = String(data: data, encoding: .utf8) else {
      return FlutterError(code: "failed", message: nil, details: nil)
    }
    return secret
  }

  private static func failure(_ status: OSStatus) -> FlutterError {
    let message = SecCopyErrorMessageString(status, nil) as String?
    switch status {
    case errSecUserCanceled:
      return FlutterError(code: "cancelled", message: message, details: nil)
    case errSecNotAvailable, errSecInteractionNotAllowed:
      return FlutterError(code: "unavailable", message: message, details: nil)
    default:
      return FlutterError(code: "failed", message: message, details: nil)
    }
  }
}

enum Dictation {
  private static var recorder: AVAudioRecorder?

  private static var file: URL {
    FileManager.default.temporaryDirectory.appendingPathComponent("dictation.m4a")
  }

  static func handle(_ call: FlutterMethodCall, result: @escaping FlutterResult) {
    switch call.method {
    case "start":
      AVAudioSession.sharedInstance().requestRecordPermission { granted in
        DispatchQueue.main.async {
          if !granted {
            result(FlutterError(code: "denied", message: nil, details: nil))
            return
          }
          result(begin())
        }
      }
    case "stop":
      result(finish(keep: true))
    case "level":
      result(level())
    case "cancel":
      _ = finish(keep: false)
      result(nil)
    default:
      result(FlutterMethodNotImplemented)
    }
  }

  private static func begin() -> Any {
    _ = finish(keep: false)
    do {
      let session = AVAudioSession.sharedInstance()
      try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker])
      try session.setActive(true)
      let settings: [String: Any] = [
        AVFormatIDKey: Int(kAudioFormatMPEG4AAC),
        AVSampleRateKey: 16000,
        AVNumberOfChannelsKey: 1,
        AVEncoderBitRateKey: 32000,
      ]
      let made = try AVAudioRecorder(url: file, settings: settings)
      made.isMeteringEnabled = true
      guard made.record() else {
        return FlutterError(code: "unavailable", message: nil, details: nil)
      }
      recorder = made
      return true
    } catch {
      return FlutterError(code: "unavailable", message: error.localizedDescription, details: nil)
    }
  }

  private static func level() -> Any? {
    guard let made = recorder, made.isRecording else { return nil }
    made.updateMeters()
    let power = Double(made.averagePower(forChannel: 0))
    guard power.isFinite else { return nil }
    return max(0.0, min(1.0, (power + 60.0) / 60.0))
  }

  private static func finish(keep: Bool) -> Any? {
    guard let made = recorder else { return nil }
    recorder = nil
    made.stop()
    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    defer { try? FileManager.default.removeItem(at: file) }
    guard keep, let data = try? Data(contentsOf: file) else { return nil }
    return FlutterStandardTypedData(bytes: data)
  }
}

enum KeyBackupCloud {
  static func handle(_ call: FlutterMethodCall, result: @escaping FlutterResult) {
    let args = call.arguments as? [String: Any] ?? [:]
    guard let identifier = args["container"] as? String, !identifier.isEmpty else {
      result(FlutterError(code: "failed", message: "no container", details: nil))
      return
    }
    let reply: (Any?) -> Void = { value in DispatchQueue.main.async { result(value) } }
    let container = CKContainer(identifier: identifier)
    let database = container.privateCloudDatabase
    switch call.method {
    case "accountStatus":
      container.accountStatus { status, error in
        if let error = error {
          reply(failure(error))
          return
        }
        switch status {
        case .available: reply("available")
        case .noAccount: reply("noAccount")
        case .restricted: reply("restricted")
        case .temporarilyUnavailable: reply("temporarilyUnavailable")
        case .couldNotDetermine: reply("couldNotDetermine")
        @unknown default: reply("couldNotDetermine")
        }
      }
    case "userRecordName":
      container.fetchUserRecordID { recordID, error in
        if let error = error {
          reply(failure(error))
          return
        }
        reply(recordID?.recordName)
      }
    case "query":
      guard let type = args["recordType"] as? String else {
        result(FlutterError(code: "failed", message: "bad request", details: nil))
        return
      }
      let query = CKQuery(recordType: type, predicate: NSPredicate(value: true))
      query.sortDescriptors = [NSSortDescriptor(key: "updatedAt", ascending: false)]
      database.fetch(
        withQuery: query, inZoneWith: nil, desiredKeys: ["payload", "updatedAt"],
        resultsLimit: CKQueryOperation.maximumResults
      ) { outcome in
        collect(outcome, from: database, rows: [], reply: reply)
      }
    case "save":
      guard
        let type = args["recordType"] as? String,
        let name = args["recordName"] as? String,
        let payload = args["payload"] as? String,
        let format = args["format"] as? String
      else {
        result(FlutterError(code: "failed", message: "bad request", details: nil))
        return
      }
      let record = CKRecord(recordType: type, recordID: CKRecord.ID(recordName: name))
      record["payload"] = payload as CKRecordValue
      record["format"] = format as CKRecordValue
      record["updatedAt"] = Date() as CKRecordValue
      database.save(record) { _, error in
        reply(error.map(failure))
      }
    case "delete":
      guard let name = args["recordName"] as? String else {
        result(FlutterError(code: "failed", message: "bad request", details: nil))
        return
      }
      database.delete(withRecordID: CKRecord.ID(recordName: name)) { _, error in
        if let failed = error as? CKError, failed.code == .unknownItem {
          reply(nil)
          return
        }
        reply(error.map(failure))
      }
    default:
      result(FlutterMethodNotImplemented)
    }
  }

  private static func collect(
    _ outcome: Result<
      (matchResults: [(CKRecord.ID, Result<CKRecord, Error>)], queryCursor: CKQueryOperation.Cursor?),
      Error
    >,
    from database: CKDatabase, rows: [[String: Any]], reply: @escaping (Any?) -> Void
  ) {
    switch outcome {
    case .failure(let error):
      reply(failure(error))
    case .success(let page):
      var found = rows
      for (_, matched) in page.matchResults {
        guard case .success(let record) = matched, let payload = record["payload"] as? String
        else { continue }
        let at = (record["updatedAt"] as? Date) ?? record.modificationDate ?? Date(timeIntervalSince1970: 0)
        found.append([
          "recordName": record.recordID.recordName,
          "payload": payload,
          "updatedAt": Int(at.timeIntervalSince1970 * 1000),
        ])
      }
      guard let cursor = page.queryCursor, found.count < 1000 else {
        reply(found)
        return
      }
      database.fetch(
        withCursor: cursor, desiredKeys: ["payload", "updatedAt"],
        resultsLimit: CKQueryOperation.maximumResults
      ) { next in
        collect(next, from: database, rows: found, reply: reply)
      }
    }
  }

  private static func failure(_ error: Error) -> FlutterError {
    guard let failed = error as? CKError else {
      return FlutterError(code: "failed", message: error.localizedDescription, details: nil)
    }
    let code: String
    switch failed.code {
    case .notAuthenticated: code = "noAccount"
    case .quotaExceeded: code = "quota"
    case .networkUnavailable, .networkFailure: code = "network"
    case .serviceUnavailable, .requestRateLimited, .zoneBusy, .accountTemporarilyUnavailable:
      code = "unavailable"
    default: code = "failed"
    }
    return FlutterError(code: code, message: failed.localizedDescription, details: nil)
  }
}

enum Passkeys {
  static func handle(_ call: FlutterMethodCall, result: @escaping FlutterResult) {
    switch call.method {
    case "available":
      if #available(iOS 17.0, *) {
        result(true)
      } else {
        result(false)
      }
    case "create", "get":
      guard #available(iOS 17.0, *) else {
        result(FlutterError(code: "unavailable", message: nil, details: nil))
        return
      }
      let args = call.arguments as? [String: Any] ?? [:]
      guard
        let text = args["request"] as? String,
        let parsed = try? JSONSerialization.jsonObject(with: Data(text.utf8)),
        let request = parsed as? [String: Any]
      else {
        result(FlutterError(code: "failed", message: "bad request", details: nil))
        return
      }
      PasskeyFlow.start(create: call.method == "create", request: request, result: result)
    default:
      result(FlutterMethodNotImplemented)
    }
  }

  static func bytes(_ value: Any?) -> Data? {
    guard var text = value as? String, !text.isEmpty else { return nil }
    text = text.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
    while text.count % 4 != 0 { text += "=" }
    return Data(base64Encoded: text)
  }

  static func text(_ data: Data) -> String {
    data.base64EncodedString()
      .replacingOccurrences(of: "+", with: "-")
      .replacingOccurrences(of: "/", with: "_")
      .replacingOccurrences(of: "=", with: "")
  }
}

@available(iOS 17.0, *)
final class PasskeyFlow: NSObject, ASAuthorizationControllerDelegate,
  ASAuthorizationControllerPresentationContextProviding
{
  private static var running: PasskeyFlow?

  private let result: FlutterResult
  private var controller: ASAuthorizationController?

  private init(result: @escaping FlutterResult) {
    self.result = result
  }

  static func start(create: Bool, request: [String: Any], result: @escaping FlutterResult) {
    if running != nil {
      result(FlutterError(code: "busy", message: nil, details: nil))
      return
    }
    let extensions = request["extensions"] as? [String: Any] ?? [:]
    let prf = (extensions["prf"] as? [String: Any])?["eval"] as? [String: Any]
    let prfSalt = Passkeys.bytes(prf?["first"])
    let largeBlob = extensions["largeBlob"] as? [String: Any]
    guard let challenge = Passkeys.bytes(request["challenge"]) else {
      result(FlutterError(code: "failed", message: "bad challenge", details: nil))
      return
    }
    let authorization: ASAuthorizationRequest
    if create {
      let rp = request["rp"] as? [String: Any] ?? [:]
      let user = request["user"] as? [String: Any] ?? [:]
      guard
        let rpId = rp["id"] as? String,
        let name = user["name"] as? String,
        let userId = Passkeys.bytes(user["id"])
      else {
        result(FlutterError(code: "failed", message: "bad request", details: nil))
        return
      }
      let provider = ASAuthorizationPlatformPublicKeyCredentialProvider(
        relyingPartyIdentifier: rpId)
      let made = provider.createCredentialRegistrationRequest(
        challenge: challenge, name: name, userID: userId)
      made.userVerificationPreference = .required
      if let support = largeBlob?["support"] as? String {
        if support == "required" {
          made.largeBlob = .supportRequired
        } else {
          made.largeBlob = .supportPreferred
        }
      }
      if #available(iOS 18.0, *), let salt = prfSalt {
        made.prf = .inputValues(
          ASAuthorizationPublicKeyCredentialPRFAssertionInput.InputValues(saltInput1: salt))
      }
      authorization = made
    } else {
      guard let rpId = request["rpId"] as? String else {
        result(FlutterError(code: "failed", message: "bad request", details: nil))
        return
      }
      let provider = ASAuthorizationPlatformPublicKeyCredentialProvider(
        relyingPartyIdentifier: rpId)
      let asked = provider.createCredentialAssertionRequest(challenge: challenge)
      asked.userVerificationPreference = .required
      let allowed = (request["allowCredentials"] as? [[String: Any]] ?? []).compactMap {
        Passkeys.bytes($0["id"])
      }
      if !allowed.isEmpty {
        asked.allowedCredentials = allowed.map {
          ASAuthorizationPlatformPublicKeyCredentialDescriptor(credentialID: $0)
        }
      }
      if let write = Passkeys.bytes(largeBlob?["write"]) {
        asked.largeBlob = .write(write)
      } else if largeBlob?["read"] as? Bool == true {
        asked.largeBlob = .read
      }
      if #available(iOS 18.0, *), let salt = prfSalt {
        asked.prf = .inputValues(
          ASAuthorizationPublicKeyCredentialPRFAssertionInput.InputValues(saltInput1: salt))
      }
      authorization = asked
    }
    let flow = PasskeyFlow(result: result)
    let controller = ASAuthorizationController(authorizationRequests: [authorization])
    controller.delegate = flow
    controller.presentationContextProvider = flow
    flow.controller = controller
    running = flow
    controller.performRequests()
  }

  private func finish(_ value: Any?) {
    PasskeyFlow.running = nil
    controller = nil
    result(value)
  }

  private static func key(_ key: SymmetricKey) -> String {
    Passkeys.text(key.withUnsafeBytes { Data($0) })
  }

  func authorizationController(
    controller: ASAuthorizationController,
    didCompleteWithAuthorization authorization: ASAuthorization
  ) {
    var extensions: [String: Any] = [:]
    let id: Data
    if let made = authorization.credential
      as? ASAuthorizationPlatformPublicKeyCredentialRegistration
    {
      id = made.credentialID
      if let blob = made.largeBlob {
        extensions["largeBlob"] = ["supported": blob.isSupported]
      }
      if #available(iOS 18.0, *), let prf = made.prf {
        var out: [String: Any] = ["enabled": prf.isSupported]
        if let first = prf.first {
          out["results"] = ["first": PasskeyFlow.key(first)]
        }
        extensions["prf"] = out
      }
    } else if let got = authorization.credential
      as? ASAuthorizationPlatformPublicKeyCredentialAssertion
    {
      id = got.credentialID
      if let blob = got.largeBlob {
        var out: [String: Any] = ["written": false]
        switch blob.result {
        case .read(let data):
          if let data = data {
            out["blob"] = Passkeys.text(data)
          }
        case .write(let success):
          out["written"] = success
        @unknown default:
          break
        }
        extensions["largeBlob"] = out
      }
      if #available(iOS 18.0, *), let prf = got.prf {
        extensions["prf"] = ["results": ["first": PasskeyFlow.key(prf.first)]]
      }
    } else {
      finish(FlutterError(code: "failed", message: "unexpected credential", details: nil))
      return
    }
    let response: [String: Any] = [
      "id": Passkeys.text(id),
      "rawId": Passkeys.text(id),
      "type": "public-key",
      "clientExtensionResults": extensions,
    ]
    guard
      let data = try? JSONSerialization.data(withJSONObject: response),
      let json = String(data: data, encoding: .utf8)
    else {
      finish(FlutterError(code: "failed", message: nil, details: nil))
      return
    }
    finish(json)
  }

  func authorizationController(
    controller: ASAuthorizationController, didCompleteWithError error: Error
  ) {
    if let failure = error as? ASAuthorizationError, failure.code == .canceled {
      finish(FlutterError(code: "cancelled", message: nil, details: nil))
    } else {
      finish(FlutterError(code: "failed", message: error.localizedDescription, details: nil))
    }
  }

  func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
    let windows = UIApplication.shared.connectedScenes
      .compactMap { $0 as? UIWindowScene }
      .flatMap { $0.windows }
    return windows.first { $0.isKeyWindow } ?? windows.first ?? ASPresentationAnchor()
  }
}
