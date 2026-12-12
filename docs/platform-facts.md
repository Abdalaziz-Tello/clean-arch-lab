# Platform facts used in lab copy (verified 2026-12-11)

Sources: pub.dev READMEs and package source of the versions below; errors reproduced on Dart 3.14.0.

## shared_preferences 2.5.6
- README: "Data may be persisted to disk asynchronously, and there is no guarantee that writes will be persisted to disk after returning, so this plugin must not be used for storing critical data." No encryption: values are plain text.
- Android, legacy `SharedPreferences` API: `getSharedPreferences("FlutterSharedPreferences", MODE_PRIVATE)`, so the file is `/data/data/<package>/shared_prefs/FlutterSharedPreferences.xml`. Keys are stored with the `flutter.` prefix.
- Android, `SharedPreferencesAsync`/`WithCache`: DataStore by default, `files/datastore/FlutterSharedPreferences.preferences_pb` (protobuf).
- iOS: NSUserDefaults, so `Library/Preferences/<bundle id>.plist`, with no encryption beyond iOS data protection.

## flutter_secure_storage 11.2.0
- API: `write({required String key, required String? value})`, `read({required String key})`, `delete({required String key})`.
- Android: EncryptedSharedPreferences was deprecated in 10.0 and removed in 11.0. The default is RSA OAEP (`RSA/ECB/OAEPWithSHA-256AndMGF1Padding`, key pair in AndroidKeyStore) wrapping an AES key, and the data is stored with `AES/GCM/NoPadding`.
  - The wrapped AES key is kept in the prefs file `FlutterSecureKeyStorage`.
  - The data is kept in `shared_prefs/FlutterSecureStorage.xml`. Each entry's name is `VGhpcyBpcyB0aGUgcHJlZml4IGZvciBhIHNlY3VyZSBzdG9yYWdlCg_<key>` and its value is Base64 ciphertext.
- iOS: the Keychain stores the value as `kSecClassGenericPassword` with service `flutter_secure_storage_service`. The default accessibility is `unlocked` (`kSecAttrAccessibleWhenUnlocked`), and `synchronizable` is false.

## Compiler / analyzer text
- CFE: `Error: Couldn't resolve the package 'dio' in 'package:dio/dio.dart'.` then `lib/x.dart:1:8: Error: Not found: 'package:dio/dio.dart'`
- Analyzer: `Target of URI doesn't exist: 'package:dio/dio.dart'.` (uri_does_not_exist)
- Lint: `The imported package 'X' isn't a dependency of the importing package.` (depend_on_referenced_packages)

## Versions (pub.dev)
http 1.7.0, dio 5.11.1, flutter_bloc 9.1.3, bloc 9.2.3, equatable 3.0.0, get_it 9.3.0,
shared_preferences 2.5.6, flutter_secure_storage 11.2.0.
`pub add dio` output: `Resolving dependencies...` / `Downloading packages...` / `+ dio 5.11.1` / `+ dio_web_adapter 2.2.2` / `Changed 2 dependencies!`

## dio 5.11.1 / http 1.7.0
- dio: the default validateStatus accepts 200–299, so a 401 throws `DioException [bad response]: This exception was thrown because the response has a status code of 401 and RequestOptions.validateStatus was configured to throw for this status code.`
  - Timeouts default to null, which means no limit.
  - No network gives `DioException [connection error]: The connection errored: Failed host lookup: '<host>' This indicates an error which most likely cannot be solved by the library.`
- http: a 401 does not throw; you get a Response with statusCode 401. No network throws `ClientException with SocketException: Failed host lookup: '<host>'`. There is no default timeout.
