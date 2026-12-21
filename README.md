<h1 align="center">URDF Inspector</h1>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/github/license/Nous3508/urdf-inspector?style=flat-square&amp;labelColor=0F1216&amp;color=6096F8" alt="License"></a>
  <img src="https://img.shields.io/badge/node-%5E20.19%20%7C%7C%20%3E%3D22.12-339933?style=flat-square&amp;labelColor=0F1216&amp;logo=node.js&amp;logoColor=white" alt="Node">
  <img src="https://img.shields.io/badge/react-19.3-61DAFB?style=flat-square&amp;labelColor=0F1216&amp;logo=react&amp;logoColor=06181f" alt="React">
  <img src="https://img.shields.io/badge/build-single--file-E5B567?style=flat-square&amp;labelColor=0F1216" alt="Single file build">
  <a href="https://github.com/Nous3508/urdf-inspector/releases/latest"><img src="https://img.shields.io/badge/download-Windows%20portable-67C99B?style=flat-square&amp;labelColor=0F1216" alt="Download"></a>
  <a href="https://github.com/Nous3508/urdf-inspector/actions/workflows/ci.yml"><img src="https://github.com/Nous3508/urdf-inspector/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
</p>

<p align="center">
  <strong>English</strong> · <a href="./README.zh-CN.md">简体中文</a>
</p>

**URDF Inspector is an offline tool for mechanical designers and robotics developers who work with URDF models.** After exporting a robot from SolidWorks or another CAD system, you can track down missing parts, check joints that move in the wrong direction, and review mass and inertia values before exporting a corrected package.

**0.3.0 Preview 2** · [Download for Windows](https://github.com/Nous3508/urdf-inspector/releases/download/v0.3.0-preview.2/URDF-Inspector-WebView2-0.3.0-preview.2.zip) · [Download the offline HTML file](https://github.com/Nous3508/urdf-inspector/releases/download/v0.3.0-preview.2/URDF_Inspector-0.3.0-preview.2.html) · [All releases](https://github.com/Nous3508/urdf-inspector/releases)

## Who uses URDF Inspector?

| Who | Common problem | What to check |
| --- | --- | --- |
| Mechanical designers exporting CAD assemblies to URDF | Parts that appear in CAD are missing or out of place after export. | Check mesh paths and loading errors. Isolate the two links connected by a joint to inspect their alignment. |
| Robotics engineers integrating models with ROS or a simulator | A joint is stuck, moves backwards, or travels too far. | Move the joint slider, follow the highlighted branch, and check the joint type, axis, and limits. |
| Developers and students reviewing a model before handoff | The mass, center of mass, or inertia looks wrong, and it's hard to tell what changed. | Compare each link's properties with the CAD data and review the original and edited values side by side. |

Parsing, 3D rendering, diagnostics, and manual edits run locally. You can use them without uploading a model or running a server. Web search and AI assistance are optional.

![Light theme with the model tree on the left, 3D viewport in the center, and selected link properties on the right](docs/images/v2-workbench.png)

## Key features

- **Find model errors.** Check the link tree, joint definitions, mass, inertia, geometry, and mesh references. Filter by severity and jump from a diagnostic to the affected link or joint when available.
- **Preview joint motion.** Search links and joints in one collapsible tree. Select a joint to highlight its downstream branch in blue, then open Motion (运动) and move the slider. Previewing a pose leaves the URDF unchanged.
- **Inspect an assembly.** Isolate the links on either side of a joint, show coordinate frames, and use the view cube to switch between front, side, and isometric views.
- **Edit and export.** Change mass, joint type, axis, origin, limits, `effort`, and `velocity`. [Review the changes](docs/images/v2-export-review.png) and export a new ZIP with the original meshes, launch files, and `package.xml`.
- **Review batch edits with AI (optional).** Give DeepSeek a written request or a screenshot of a parameter table. [Check the proposed changes](docs/images/v2-plan.png), including names, units, and values, before applying them.
- **Preview individual 3D files.** Drop in a STEP, STL, or other supported file to inspect its shape, dimensions, and triangle count.

| Preview joint motion | Review a batch edit |
| --- | --- |
| ![Joint slider and highlighted downstream links in the immersive layout](docs/images/v2-joint-preview.png) | ![Batch review dialog comparing original and proposed values](docs/images/v2-plan.png) |

The assistant and edit plan screenshots use the built-in demo model and simulated replies.

## Download and open

[**0.3.0 Preview 2 release notes**](https://github.com/Nous3508/urdf-inspector/releases/tag/v0.3.0-preview.2) · [Changelog](CHANGELOG.md) · [Release history](https://github.com/Nous3508/urdf-inspector/releases)

| Edition | Download | How to open |
| --- | --- | --- |
| Preview 2 for Windows | [Portable ZIP](https://github.com/Nous3508/urdf-inspector/releases/download/v0.3.0-preview.2/URDF-Inspector-WebView2-0.3.0-preview.2.zip) | Extract the entire archive and run `URDF Inspector.exe`. |
| Preview 2 for browsers | [Offline HTML](https://github.com/Nous3508/urdf-inspector/releases/download/v0.3.0-preview.2/URDF_Inspector-0.3.0-preview.2.html) | Open the downloaded file in a desktop browser. |
| Stable | [Latest stable release](https://github.com/Nous3508/urdf-inspector/releases/latest) | Download and extract the portable package, then run the app. |

[SHA-256 checksums for Preview 2](https://github.com/Nous3508/urdf-inspector/releases/download/v0.3.0-preview.2/SHA256SUMS.txt) · Keep a copy of the original model package when trying a preview build.

The desktop app requires Windows 10 or 11 (x64), .NET Framework 4.8, and the WebView2 Runtime. The portable package is unsigned, so Windows may display a warning on first launch. Both editions need WebGL for 3D rendering.

## Quick start

The interface is in Chinese. The steps below include the labels you'll see in the app.

1. Choose **Try the three-axis arm** (试用三轴机械臂) or **Open file** (打开文件) to load your own ZIP or URDF. You can also drag to rotate the arm and scroll to zoom on the [start screen](docs/images/v2-start.png).
2. Select a movable joint in the tree. Open **Motion** (运动) and drag the joint slider and watch the blue branch move. Choose **Zero** (回零) to return to the zero position.
3. Open **Diagnostics** (诊断) to review errors and warnings. Select an entry with a known location to inspect the related link or joint.
4. Select a link, edit **Mass** (质量), and press Enter. Choose **Export changes** (导出修改) to review the mass and inertia differences, then confirm to save a new ZIP.

The menu next to **Open** (打开) in the top bar lets you open a URDF folder or reload the demo. The app asks before replacing a workspace with unexported changes.

## Open a URDF file or an unpacked package

When you open a URDF file by itself, the browser can only read that file. If the model references external meshes, the viewport reports how many are missing. Choose **Open folder** (打开文件夹) in the notice or **Open URDF folder** (打开 URDF 文件夹) in the **Open** menu.

Select the package root containing `package.xml`, the meshes, and the URDF file.

```text
robot_description/
├── package.xml
├── meshes/
└── urdf/
    └── robot.urdf
```

## Workbench tasks

1. Import a `.zip`, `.urdf`, or `.xacro` file. The app locates descriptions and meshes inside archives. It reads Xacro as XML only, so expand macros and includes into a `.urdf` first.
2. Find a link or joint in the tree. Each joint appears just before its child link. Selecting an item updates **Properties** (属性). You can also click a link in the viewport. If the package contains several URDFs, use the menu by the model name to switch files.
3. Use the right panel for the task at hand.

   | Task | How it works |
   | --- | --- |
   | Inspect a link | The selected link turns teal. Review mass, center of mass, inertia tensor, and geometry. Toggle the coordinate frame for this link independently. |
   | Preview motion | Select a joint or follow the parent joint link in Properties. The tree row and downstream branch turn blue. Open Motion and use the slider or enter a value. Rotary joints show angles, prismatic joints show displacement, and fixed joints have no slider. Preview poses and frame visibility affect only the display. |
   | Edit a link | Enter a mass and press Enter or click away. The pose button flips the link 180° around its local X axis via its parent joint, moving its descendants too. Click again to restore the original pose. |
   | Edit a joint | Choose a type or edit the joint parameters. For grouped values such as axis, position, or limits, press Enter or leave the group to save. |
   | Read or copy XML | Open **Source** (源码). The horizontal scrollbar stays at the bottom of the code panel as you scroll vertically. **Copy** (复制) copies the entire XML document. |

4. Valid edits are saved to the current workspace. Invalid inputs show an explanation. Press Esc to discard the value you're typing.
5. Choose **Export changes** (导出修改), compare edits against the imported file, and choose **Confirm export** (确认导出). The new `*-edited.zip` includes the updated description and original resources. [See the export review](docs/images/v2-export-review.png)

**Interface animations** — The welcome screen introduces the logo and controls in sequence. Selection markers move between tree rows, inspector tabs and settings categories. The footer shows mesh loading progress. Joint loads update immediately and briefly highlight after movement stops. New assistant replies reveal paragraphs and tables in sequence. Enable reduced motion in your system settings to skip these animations.

## Motion and engineering checks

- **Motion (运动)** keeps movable joints in URDF order. Selecting a joint or its child link highlights the matching row in blue. Clicking a row or using its slider selects the joint in the tree and highlights its branch in 3D. The panel shows the signed holding torque (N·m) or linear force (N) for gravity alone, assuming a fixed base with Z up. Missing downstream mass makes a reading unavailable. External loads, friction and acceleration are excluded.
- **Workspace** samples 6,000 positions of the selected end link origin within joint limits. Continuous joints use a full turn. This point cloud ignores collisions and tool orientation. Mimic and multi-DOF chains are unsupported.
- **Diagnostics** pairs L/R and left/right names. Choose the mirror plane for local position, center of mass, inertia and joint axis comparisons. Review differences against the assembly, especially when local frames differ.
- **Link properties** can estimate the center of mass and tensor from the current mass and uniform-density visual solids (closed STL, boxes, cylinders and spheres). Overlapping volumes count twice. Review before writing in link axes.
- **Undo / redo** supports 50 edits per model with Ctrl+Z and Ctrl+Y. Each assistant batch is one edit. Preview motion is excluded.

## Diagnostics

Click an error or warning count in the status bar or open **Diagnostics** (诊断). Errors appear first. Select a diagnostic with a known location to jump to the affected object. Unresolved mesh loading errors remain visible after rechecking.

| Category | Checks |
| --- | --- |
| Structure | Root element, duplicate link or joint names, missing parent or child links, self-loops, multiple parents, root link count, and cycles |
| Joints | Missing or invalid types, zero axes, missing or invalid limits, reversed bounds, position limits on continuous joints, missing or nonpositive effort and velocity where required, and leftover axis, limit, or dynamics on fixed joints |
| Mass and inertia | Missing or nonpositive mass, invalid diagonal entries, positive definiteness of the inertia matrix, and triangle inequalities for principal moments |
| Geometry and assets | Missing inertial or visual elements, geometry types and formats across multiple visuals, missing meshes, loading failures, and missing collision elements when other links define collisions |
| Other | Unexpanded Xacro, malformed origin `xyz` or `rpy`, and descriptions with no links |

## Reviewing joint types

Diagnostics flag `axis`, `limit`, or `dynamics` entries left on a `fixed` joint. **Review joint types** (复核关节类型) lists local evidence for each fixed joint, including its child link geometry, axis, and place in the kinematic chain. With a DeepSeek API key, you can also request suggestions with high, medium, or low confidence.

## Mass and inertia

The properties panel shows a mass distribution chart for models with up to 48 links and at least two valid positive masses. Only positive, valid masses count toward the total. Hover over a segment for the link name and percentage, or click it to select the link.

Press Enter or leave the field to save a new mass. Under **Settings → Model settings → Mass and inertia** (设置 → 模型设置 → 质量与惯量), **Scale existing inertia with mass** (按质量比例缩放已有惯量) is on by default. It applies to subsequent manual and assistant edits.

When enabled and the original mass is valid, each existing inertia component is multiplied by `new mass / original mass`. The center of mass and inertia frame stay unchanged. Turn the option off to edit mass alone. The export review lists the actual before and after values for each object.

## Workbench layouts

Open **Settings → Appearance and theme → Workbench layout** (设置 → 外观与主题 → 工作台布局) in the top right. [View layout settings](docs/images/v2-layouts.png)

| Layout | Best for | Controls |
| --- | --- | --- |
| Precision workbench (精密工作台, default) | Cross-checking the tree and properties | Three docked columns with horizontal inspector tabs |
| Immersive viewport (沉浸视窗) | Rotating a model, inspecting assemblies, and previewing motion | Floating translucent panels with vertical inspector tabs |

Both layouts support light and dark themes. The app remembers your layout and theme separately on this device. Switching layouts preserves the model, camera, selection, and unexported changes. The dark viewport has a solid background. With reduced motion enabled in your operating system, theme, layout, and camera changes happen immediately.

Drag the dividers or focus one and use the arrow keys to resize the columns. The app saves the widths locally. Opening settings and returning preserves your model and camera.

## Viewport controls

Click the model to select a link. **Click empty space** to clear the selected link or joint, its highlight, and its label. This preserves the pose, isolated parts, and active inspector tab.

Drag with the left or middle mouse button to orbit, drag with the right button to pan, and scroll to zoom. Dragging preserves your selection.

Right-click a joint or its child link in the tree and choose **Isolate** (孤立显示) to focus on the two links connected by the joint. Choose **Show all** (显示全部) to restore the full model.

The toolbar offers solid, solid with edges, flat shading, wireframe, and translucent rendering. For large meshes in solid-with-edges mode, the solid appears first while the app computes edges in the background. **View options** (视图显示) toggles selection labels and coordinate frames for all links.

### View cube

The translucent cube in the lower right follows the camera. Hover over a region to highlight it and see a direction hint.

| Click | View | Useful for |
| --- | --- | --- |
| 6 faces | Front, back, left, right, top, bottom | Checking outlines and alignment |
| 12 beveled edges | Halfway between adjacent face directions | Inspecting how two faces meet |
| 8 clipped corners | [Isometric view](docs/images/v2-view-cube.png) | Seeing three sides at once |

The cube uses world coordinates. Looking toward the model from `+X`, `+Y`, or `+Z` gives the front, right, or top view, respectively. Clicking the cube smoothly switches to orthographic projection while preserving the target and zoom. Drag to resume orbiting or choose **Reset view** (重置视角) to restore the default perspective. **View options** controls the lower-left orientation indicator and the cube together.

## Preview a single 3D file

Drop a `.stl`, `.stp`, `.step`, `.obj`, `.ply`, `.glb`, `.gltf`, `.dae`, or `.3mf` file into the viewport, or select **Open** (打开). The viewer centers the model and normalizes its largest dimension for display. The inspector shows mesh and triangle counts and the original dimensions. Camera controls, grid, axes, and rendering modes remain available.

STEP and STP files use Open CASCADE through the `occt-import-js` WebAssembly module. The first import may take an extra second or two. Other formats use Three.js loaders. Standalone previews skip URDF validation and do not support diagnostics or edited package export.

## AI assistant

Open **Assistant** (助手) to ask a question, attach an image, or request edits in the same conversation. Enter sends a message and Shift+Enter inserts a line break. Replies support Markdown tables with horizontal scrolling for wide tables. [View the assistant](docs/images/v2-assistant.png)

- With DeepSeek, generate a validation report, review joint types, or ask for an edit such as “Set the mass of link_1 to 1.5 kg.” You can also attach a table of masses or joint parameters. The plan stays in the conversation.
- A valid plan opens the [batch review dialog](docs/images/v2-plan.png) automatically. Check names, units, and differences. Only **Confirm and apply all** (确认并应用全部) writes changes to the workspace. Plans support link masses, joint types, and lower and upper limits. Regenerate a plan if the model has changed.
- The dialog initially focuses its title. Press Tab to reach the buttons or Esc to close it. Choose **View edit plan** (查看修改计划) to reopen a canceled review.
- Switching to properties, diagnostics, source, or settings preserves the chat and draft. A plan generated in the background opens when you return. Switching models or reloading the page clears the conversation. Chat history is not saved to disk by the app.
- Change either avatar under **Settings → Chat avatars** (设置 → 对话头像). Drag to position the image and use the slider to zoom. Only the cropped thumbnail is saved locally. Each avatar can be reset independently.
- Web search uses DuckDuckGo by default and requires no key. Local diagnostics work offline. Generative answers, image interpretation, and edit plans require a DeepSeek API key under **Settings → Online services** (设置 → 联网服务). Requests send the relevant model summary, your question, and any attachments for that request to the configured API.

The default DeepSeek model is `deepseek-flash`. You can adjust the reasoning effort. By default, the key stays in page memory. **Remember key on this device** (在本机记住 Key) stores it in plain text in browser or WebView2 local storage.

## Settings and version information

Settings covers layouts, themes, [model settings](docs/images/v2-model-settings.png), chat avatars, and online services. **About** (关于程序) shows the version, author, project, and license. You can check GitHub for updates manually.

## Limitations

- Xacro files are read as XML. Run `xacro` to expand macros and includes into a `.urdf` before import.
- DAE files load through blob URLs. External textures may fail to resolve.
- The app checks collision geometry but does not render it.
- Packages with multiple URDF files show one robot at a time. Switch descriptions from the top bar.
- A fixed joint without axis, limit, or dynamics data can be indistinguishable from a joint that was accidentally exported as fixed. Check the design intent in CAD.
- AI joint reviews estimate confidence from naming, geometry, and the kinematic chain. Suggestions may be uncertain or inconclusive.

## Run and build

To use the prebuilt version in the repository offline, open `dist/URDF_Inspector.html` or double-click `start-urdf-inspector.bat` on Windows.

### Run from source

```bash
git clone https://github.com/Nous3508/urdf-inspector.git
cd urdf-inspector
npm ci
npm run dev
```

Vite 8 requires Node.js `^20.19.0` or `>=22.12.0`.

### Build the offline HTML file

```bash
npm run build
```

Cloning the repository checks out `main` by default. To reproduce Preview 2, check out the `v0.3.0-preview.2` tag before installing dependencies. The build runs `scripts/inline-build.mjs` to generate `dist/index.html` and `dist/URDF_Inspector.html`.

### Windows desktop app (WebView2)

On Windows 10 or 11 x64 with .NET Framework 4.8 and the WebView2 Runtime installed, run `release/URDF-Inspector-WebView2/URDF Inspector.exe` after building. The app uses the system WebView2 runtime and runs without Node.js, Electron, or a local server.

The browser build uses the repository's top-level `dist`. The desktop app loads the copy of `dist` next to its executable. Check that copy when troubleshooting an outdated desktop build.

To rebuild the desktop package, run the following command from the repository root.

```powershell
powershell -ExecutionPolicy Bypass -File scripts/build-desktop.ps1
```

The script builds `dist`, compiles `desktop/Program.cs`, packages the executable, WebView2 DLLs, and `dist` in `release/URDF-Inspector-WebView2/`, and creates a ZIP. The desktop app uses the native Windows save dialog.

Install the Microsoft Edge WebView2 Runtime if it is missing. SW URDF Studio, a separate application, can pass an exported ZIP to Inspector at launch. If Inspector is already running, drag the ZIP into its window.

If WebView2 fails to start, check `%LOCALAPPDATA%\URDFInspector\host.log`. If that directory is not writable, the host falls back to `user-data\host.log` beside the executable. The log and error dialog report the actual data directory.

## Tests

```bash
npm run build
npm test
```

`npm test` runs mesh path and assistant plan tests, then a headless Edge smoke test. It covers page startup, the demo robot, view cube navigation, assistant chat and review, inertia preferences, layout switches and canvas preservation, cyclic URDF diagnostics and navigation, inspector sections and joint switching, About, online settings, STL previews, and folder imports. GitHub Actions runs the tests on Windows and builds the desktop package.

## Implementation notes

The frontend uses React, Three.js, and urdf-loader. URDF meshes can be STL, DAE, OBJ, GLB, or GLTF files. The build inlines JavaScript and CSS into one HTML file.

- The viewport uses URDF coordinates directly, with XY horizontal and Z up. There is no global −90° rotation. With one root link, the lower-left orientation indicator follows that link.
- To avoid module loading restrictions over `file://`, the build inserts a classic script before `</body>`. This lets you open the file directly.
- Mesh references can use `package://`, relative paths, or absolute paths. Package resolution prefers the name in `package.xml`. A filename fallback for an absolute path must match exactly one file.
- The reader respects the XML encoding declaration, including GBK.
- For display, invalid origins fall back to zero vectors and invalid axes to `1 0 0`. Diagnostics still report the original values.

## Project structure

```text
src/
├── App.jsx                          Workbench, panels, and settings
├── components/RobotViewport.jsx
├── components/ViewCube.jsx          Cube geometry, projection, and interaction
├── components/AvatarSettings.jsx    Chat avatars and cropping
├── lib/camera-view.js               Camera transitions and orthographic views
├── components/InspectionPanels.jsx
├── components/PropertyEditors.jsx
├── components/WorkbenchControls.jsx Layouts, navigation, and viewport tools
├── lib/showcase.js                  Start screen robot arm
├── lib/urdf.js                      URDF parsing, checks, and edits
├── lib/archive.js
├── lib/asset-paths.js               Package and mesh path index
├── lib/markdown.jsx
├── styles.css
├── inspection-workbench.css         Shared workbench styles
├── inspection-layouts.css           Layouts and themes
├── inspection-assistant.css         Chat, tables, and review dialogs
└── main.jsx
scripts/inline-build.mjs             Single-file build
scripts/build-desktop.ps1            WebView2 desktop build
scripts/smoke-test.mjs               Headless Edge smoke test
desktop/Program.cs                   WebView2 host
tests/fixtures/bad.urdf              Invalid URDF fixture
.github/workflows/ci.yml             Windows build and tests
build/icon.ico                       Application icon
dist/URDF_Inspector.html             Self-contained HTML build
```

<details>
<summary>Screenshots from earlier versions</summary>

![Earlier link editor in the right panel](docs/images/v2-link-editor.png)

![Earlier joint slider](docs/images/joint-slider.gif)

![Earlier diagnostics dialog](docs/images/validation.png)

</details>

## License

[MIT](LICENSE) © 2026 Nous
