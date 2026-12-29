# Orion for iPhone and iPad — 1.1.0

Your whole Orion on your iPhone or iPad: movies, TV shows, music, live channels, the guide and Watch together. iOS 16.4 or later.

- **Finds your server** — type its address once, such as `192.168.1.20`; the app looks up the player's port itself
- **Made for a phone** — the main pages in a bar at the bottom, clear of the notch
- **AirPlay and picture in picture**
- **Downloads**: keeps movies and episodes on this iPhone for watching without internet, if the owner of your Orion allows it. They go two weeks after the iPhone last saw the server. New: not yet tried on a real iPhone
- **Watch together** with the phone's camera, once you allow it. The app never asks for the microphone
- **Change server** is in the menu under More

**New: tested on a simulated iPhone, with a real Orion server, not yet on a real one.**

## Install

It is not in the App Store. Apple only lets an app onto an iPhone that is signed with an Apple account, so you build it yourself on a Mac:

```
brew install xcodegen
xcodegen
open Orion.xcodeproj
```

Choose your own team under *Signing & Capabilities*, connect the iPhone and press Run. With a free Apple account Apple ends such an app after 7 days; then press Run again.

`OrionTests` signs in and watches a film on a simulated iPhone; GitHub runs it for every change.
