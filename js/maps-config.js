/*
  maps-config.js
  --------------
  The Google Maps browser key and Map ID for the Ideas map (LUV-9).

  Safe to commit, the same way js/firebase-config.js is: a browser key
  has to reach the browser to work, so it was never going to be secret.
  What protects it is set in the Google Cloud console (project
  "setout-maps"), not here:
    - Website restrictions: app.setoutravelgroup.com, the branch
      previews (*.setout-preview.pages.dev) and localhost:8000 only.
    - API restriction: the Maps JavaScript API only.
  A copy of this key used anywhere else is refused by Google.

  The Map ID ("SetOut ideas map") is where the map's look lives: the
  muted style is attached to it in the console, so restyling the map
  never needs a code change.

  Billing and limits: see LUV-89 (the free trial ends March 20, 2027).
*/
window.SETOUT_MAPS_CONFIG = {
  apiKey: "AIzaSyCtR2HHmOEwUtU7WbF453TlZHUP8dHgobY",
  mapId: "5baa5bc4920ccb2672f5f85a"
};
