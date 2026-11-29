# Third-party notices

URDF Inspector bundles the following libraries. Their licenses apply to the
corresponding components; the project's own code remains MIT.

| Component | License | Source |
| --- | --- | --- |
| three.js | MIT | https://github.com/mrdoob/three.js |
| urdf-loader | Apache-2.0 | https://github.com/gkjohnson/urdf-loaders |
| jszip | MIT or GPL-3.0-or-later | https://github.com/Stuk/jszip |
| react / react-dom | MIT | https://github.com/facebook/react |
| occt-import-js | LGPL-2.1 | https://github.com/kovacsv/occt-import-js |
| OpenCascade Technology (WASM) | LGPL-2.1 with exception | https://dev.opencascade.org/ |
| Microsoft Edge WebView2 SDK | Microsoft license | https://learn.microsoft.com/microsoft-edge/webview2/ |

The desktop zip ships `license.occt-import-js.txt` and `license.occt.txt` next to
the executable. STEP/STP support links against the LGPL OpenCascade WASM build
through `occt-import-js`; the source of that component is available at the link
above.