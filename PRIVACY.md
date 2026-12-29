# Orion Privacy Policy

Effective date: December 29, 2026

## Scope
This policy describes Orion Server and the Orion apps for Roku, Android, iPhone, Google TV, Fire TV, LG, Samsung, Windows, Mac and Linux, maintained by Raymond Poltera through the rpoltera/Orion GitHub project. Orion is self-hosted software: the apps connect to a separately operated Orion Server. The project maintainer runs no server for it, has no accounts, and receives none of the information below. Orion has no advertising, no analytics and no tracking. If someone else operates your server, that operator controls its accounts, storage, logs, and configuration; contact them about their data practices.

## Information used by Orion
Depending on the features used, Orion processes:
- Connection information, including the server address, authentication tokens, and account or profile information.
- Media information, including file paths, titles, embedded tags, artwork, library metadata, and configured stream sources.
- Playback information, including viewing history, playback progress, and play counts.
- Settings and operational information, including preferences, requests, network addresses visible to the server, error logs, and system diagnostics.
- Contact information, only when somebody enters it: an email address or phone number for invitations, password links, sign-in alerts and the weekly email.
- Devices: their name and kind, when they were last used, and from which network address a person signed in.
- Viewing limits a parent sets for a person or a device, and the time watched.
- Camera pictures and sound: the camera and microphone of a person who turns them on in a watch party, and the doorbell or cameras the owner connects. Orion does not record a watch party.
- What a person says or types to the assistant, when the owner has set one up.

The apps store their server address, authentication token, and certain preferences in local device storage, and the titles a person downloads for a trip. Orion Server stores library, account, playback, and configuration data on the server and its associated storage.

## How information is used
Information is used to connect and authenticate devices, browse libraries, stream media, resume playback, apply preferences, and operate and troubleshoot the server. Connecting to your own server does not by itself send your media library or viewing history to the Orion project maintainer.

## Third-party services and disclosure
Configured features may contact external services for metadata, artwork, trailers, stream sources, updates, or AI assistance. Those services may receive your network address, requested media identifiers or search terms, and information needed for the selected feature. They are:

- **Titles, pictures and covers:** TMDB, OMDb, TVmaze, Fanart.tv, Last.fm, MusicBrainz, the Cover Art Archive and Wikipedia receive names of titles and artists.
- **Old commercials and trailers**, when turned on: the Internet Archive.
- **Subtitles**, when an account is entered: OpenSubtitles.
- **TV guides and live streams:** the providers whose addresses the owner adds, and Schedules Direct when an account is entered.
- **Trailers on YouTube:** a movie page may link to them. Their small pictures come from YouTube, and YouTube opens only when somebody clicks one.
- **Lettering of the web pages:** Google Fonts sees the network address of the browser.
- **Email and text messages:** the owner's own mail provider, and Twilio when the owner has an account there, receive the address or number and the message.
- **AI:** Anthropic, OpenAI or the owner's own AI server, whichever the owner chooses, receive the question and the titles or details needed to answer it.
- **Checks for a new version and for whether Orion can be reached from outside:** GitHub, ifconfig.co and ipify see the server's network address.
- **Watch parties with cameras:** Google's and Cloudflare's STUN servers see the network addresses of those taking part, who also see each other's.

 If you use a remote AI provider for server diagnostics, diagnostic information may be transmitted to that provider. Review the configuration and the provider's privacy policy before using these features.

Server administrators and people with access to its storage, logs, or backups may be able to access stored information. Roku, Google, Apple, Amazon, LG, Samsung, Microsoft and GitHub process information under their own policies. Information you voluntarily submit in a public GitHub issue is public; do not post credentials, tokens, private media paths, or unredacted logs.

## Retention, deletion, and choices
Server data remains until removed by the server operator or affected by the server's retention and backup practices. Disconnecting or removing an app does not delete data held by the server. Ask your server administrator to access, correct, or delete your account and associated records, including any relevant backups. You can stop using Orion or disable optional external integrations through the server's configuration.

## Security
Protect access to your server, devices, credentials, and backups. Connection security depends on your deployment; plain HTTP does not encrypt traffic. No software or network can guarantee complete security.

## Children
Orion does not require a child to register with the project maintainer. Parents and server operators are responsible for managing access, profiles, and appropriate media. Contact the server operator about removal of a child's information stored on their server.

## Changes and contact
Updates will appear on this page with a revised effective date. For project-level privacy questions, use the [Orion project issue tracker](https://github.com/rpoltera/Orion/issues) to request assistance without including personal or confidential information. For data held by a particular server, contact its operator directly.
