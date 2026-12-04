library;

class NymbotConfig {
  static const String apiHost = 'nymbot.ai';
  static String get botUrl => 'https://$apiHost/api/bot';
  static String get storageUrl => 'https://$apiHost/api/storage';

  static const String botPubkey =
      'fb242a282d605f5f8141da8087a3ff0c16b255935306b324b578b43c6cf54bb2';
  static const String botName = 'Nymbot';

  static const List<String> mediaHosts = [
    'blossom.band',
    '.blossom.band',
    'blossom.primal.net',
    'blossom.yakihonne.com',
    'files.sovbit.host',
    'nostr.download',
  ];

  static const List<String> shareHosts = [
    'https://blossom.yakihonne.com',
    'https://files.sovbit.host',
    'https://nostr.download',
  ];

  static const List<String> relays = [
    'wss://relay.damus.io',
    'wss://nos.lol',
    'wss://relay.primal.net',
    'wss://offchain.pub',
    'wss://nostr21.com',
    'wss://relay.snort.social',
    'wss://relay.nostr.net',
    'wss://nostr-pub.wellorder.net',
    'wss://relay.0xchat.com',
    'wss://nostr.mom',
  ];

  static const String pqDTag = 'nym-pq';
  static const String pqAlg = 'mlkem768';
  static const int pqTtlSec = 30 * 24 * 3600;

  static const Map<String, int> satsPerCredit = {'standard': 10, 'pro': 100};

  /// A reply can outlast its request; the worker holds the answer for a resend.
  static const Duration pmTimeout = Duration(seconds: 180);

  /// Matches the worker's client gate (`_client.js`).
  static const String userAgent = 'NymbotApp/1.0';

  static const String googleIosClientId = String.fromEnvironment(
      'GOOGLE_IOS_CLIENT_ID',
      defaultValue:
          '435441872913-ejlcpebd2jspm0lvg1l8grlatv56e806.apps.googleusercontent.com');
  static const String googleServerClientId = String.fromEnvironment(
      'GOOGLE_SERVER_CLIENT_ID',
      defaultValue:
          '435441872913-q30ml0k3dlgl65qu9qo6i5obb1v14t0d.apps.googleusercontent.com');
  static const bool googleServices =
      !bool.fromEnvironment('NYMBOT_NO_GOOGLE', defaultValue: false);
  static const bool appleBackup =
      bool.fromEnvironment('APPLE_BACKUP', defaultValue: true);
  static const String appleKeychainGroup = String.fromEnvironment(
      'APPLE_KEYCHAIN_GROUP',
      defaultValue: 'KJ6U2Y9B2M.com.nym.shared');
  static const String cloudKitContainer = String.fromEnvironment(
      'CLOUDKIT_CONTAINER',
      defaultValue: 'iCloud.ai.nymbot');
}
