import * as THREE from 'three';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { UI } from './ui.js';
import { FileManager } from './fileManager.js';
import { ObjectFactory } from './factory.js';
import { GeminiManager } from './gemini.js';
import { LayerManager } from './layerManager.js';
import { CameraManager } from './cameraManager.js';
import { ToolTip } from './tooltip.js';
import { HistoryManager, TransformObjectCommand, AddObjectCommand, DeleteObjectCommand, ClearSceneCommand, AddCharacterCommand } from './historyManager.js';
import { CharacterManager } from './characterManager.js';
import { APP_DEFAULTS } from './config.js';
import { TutorialConfig } from './tutorialConfig.js';
import { TutorialSystem } from './tutorialSystem.js';
import { AFrameExporter } from './aframeExporter.js';
import { ExportManager } from './exportManager.js';
import { StyleManager } from './styleManager.js';
import { Notifications } from './notifications.js';
import { StagingManager } from './staging/stagingManager.js';
import { CameraRigManager } from './staging/cameras/rigManager.js';
import { ShotBoard } from './staging/shots/shotBoard.js';
import { ShotManager } from './staging/shots/shotManager.js';
import { SceneManager } from './staging/scenes/sceneManager.js';
import { buildFrustumVisual } from './staging/cameras/frustumRenderer.js';
import { AxisGizmo } from './axisGizmo.js';
import { exportStoryboardPDF, openStoryboardReport } from './storyboardExporter.js';
import { TutorialExamples } from './tutorialExamples.js';
import { ReferencePanels } from './referencePanels.js';
import { AxisPlaneGuide } from './staging/axisPlane.js';

class StageApp {
    constructor() {
        this.scene = null;
        this.camera = null;
        this.renderer = null;
        this.orbit = null;
        this.transformControl = null;
        this.keyframeControls = null;
        this.keyframeGizmos = new Map();
        this.keyframeDragging = false;
        this.poseControls = null;
        this.poseEditState = null;
        this.panModeActive = false;
        this.axisGizmo = null;

        this.raycaster = new THREE.Raycaster();
        this.mouse = new THREE.Vector2();
        this.clock = new THREE.Clock();

        this.selectedObject = null;
        this.hoveredObject = null;
        this.objects = [];
        this.isInteractingWithGizmo = false;
        this.isDraggingGizmo = false;
        this.gizmoDragJustEnded = false;
        // Hover highlight state, keyed by material UUID so shared materials are
        // only saved/restored once per hover.
        this.originalColors = new Map();
        this.selectionOutline = null;
        this.selectionBounds = new THREE.Box3();
        this._pendingClickSelection = null;
        // 'camera' = drag/navigate the view; 'scene' = select and transform objects.
        this.controlMode = 'camera';
        let storedGuides = null;
        try { storedGuides = localStorage.getItem('pixelstaging-camera-guides'); } catch (e) { /* storage unavailable */ }
        this.cameraGuidesEnabled = storedGuides !== '0';
        this.backgroundState = { type: 'color', color: '#2a2a4e' };
        this.fogState = { enabled: true, color: '#2a2a4e', near: 30, far: 100 };
        this.cameraNavKeys = new Set();
        this.cameraNavBaseSpeed = 9;
        this.cameraNavRotateSpeed = 1.4;
        this.characterLabelsEnabled = false;
        this._labelElements = new Map();
        this.axisPlane = null;

        // Snap state
        this.APP_DEFAULTS = APP_DEFAULTS;
        this.snapEnabled = APP_DEFAULTS.snap.enabled;
        this.snapMode = APP_DEFAULTS.snap.mode;
        this.snapGridUnit = APP_DEFAULTS.snap.gridUnit;
        this.snapThreshold = APP_DEFAULTS.snap.snapThreshold;
        this.snapEdgeThreshold = APP_DEFAULTS.snap.edgeThreshold;
        this.snapTarget = null;       // nearest snap-eligible object
        this.snapFace = null;         // { axis:'x'|'y'|'z', normal: number }
        this.snapOffset = null;       // THREE.Vector3 snap position

        // Runtime snap guides
        this.snapGuideLine = null;    // THREE.Line – visual guide from source to target face
        this.snapGuideFace = null;    // THREE.Mesh – translucent patch on target face

        // Initialize Modules
        this.factory = new ObjectFactory(this);
        this.fileManager = new FileManager(this);
        this.gemini = new GeminiManager(this);
        this.layerManager = new LayerManager(this); // Init Layer Manager
        this.cameraManager = new CameraManager(this); // Init Camera Manager
        this.characterManager = new CharacterManager(this); // Init Character Manager
        this.historyManager = new HistoryManager(this); // Init History Manager
        this.notifications = new Notifications(); // Init Notifications System
        this.staging = new StagingManager(this); // Init Staging (blocking) System
        this.staging.cameras = new CameraRigManager(this); // Virtual movie cameras
        this.staging.shots = new ShotBoard(this); // Camera timeline / shot board (legacy)
        this.staging.shotManager = new ShotManager(this); // Enhanced shot manager with cinematic moves
        this.staging.scenes = new SceneManager(this); // Multi-scene management
        this.tutorialConfig = new TutorialConfig(); // Init Tutorial Config
        this.tutorialSystem = new TutorialSystem(this); // Init Tutorial System
        this.aframeExporter = new AFrameExporter(this); // Init A-Frame Exporter
        this.exportManager = new ExportManager(this); // Init Export Manager
        this.ui = new UI(this); // UI initialized last so it can access layerManager
        this.tutorialExamples = new TutorialExamples(this);
        // No-op animation stub: keyframing removed in favour of the camera timeline,
        // but save/load/export code paths still call these methods.
        this.animationManager = {
            clips: new Map(), getClip: () => null, toJSON: () => ({ clips: {} }),
            fromJSON: () => {}, seek: () => {}, pause: () => {}, createClip: () => {},
            removeClip: () => {}, update: () => {}
        };
        this.init();
        this.referencePanels = new ReferencePanels(this);
    }

    init() {
        const container = document.getElementById('canvas-container');

        // Scene
        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(0x2a2a4e); // Lighter background for better visibility
        this.scene.fog = new THREE.Fog(0x2a2a4e, 30, 100); // Fog with near=30, far=100

        // Camera - will be set by camera manager
        this.camera = null;

        // Renderer
        this.renderer = new THREE.WebGLRenderer({
            antialias: true,
            powerPreference: "high-performance",
            alpha: false,
            preserveDrawingBuffer: true
        });
        this.renderer.setSize(container.offsetWidth, container.offsetHeight);
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        this.renderer.shadowMap.enabled = true;
        this.renderer.shadowMap.type = THREE.VSMShadowMap;
        this.renderer.outputColorSpace = THREE.SRGBColorSpace;
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 1.0;

        // Ensure renderer is properly set up for interactive controls
        this.renderer.domElement.style.touchAction = 'none';
        this.renderer.domElement.style.userSelect = 'none';

        container.appendChild(this.renderer.domElement);

        // Scene styling (post-process looks shared by the viewport and exports)
        this.styleManager = new StyleManager(this);
        this.styleManager.attach();

        // Environment map for PBR materials
        const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
        const roomEnvironment = new RoomEnvironment();
        const envMap = pmremGenerator.fromScene(roomEnvironment, 0.04).texture;
        this.scene.environment = envMap;
        roomEnvironment.dispose();
        pmremGenerator.dispose();

        // Initialize Cameras (before Controls initialization)
        if (this.cameraManager && this.cameraManager.setupCameras) {
            this.cameraManager.setupCameras();
        }

        // Wait for camera to be properly initialized before setting up transform controls
        setTimeout(() => {
            this.setupTransformControls();
        }, APP_DEFAULTS.init.transformControlsDelay);

        // Lighting (Base ambient)
        const ambientLight = new THREE.AmbientLight(0xffffff, 0.6);
        this.sceneAmbientLight = ambientLight;
        this.scene.add(ambientLight);

        // Main directional light (like sunlight)
        const directionalLight = new THREE.DirectionalLight(0xffffff, 1.2);
        this.sceneDirectionalLight = directionalLight;
        directionalLight.position.set(10, 10, 5);
        directionalLight.castShadow = true;
        directionalLight.shadow.mapSize.width = 2048;
        directionalLight.shadow.mapSize.height = 2048;
        directionalLight.shadow.camera.near = 0.5;
        directionalLight.shadow.camera.far = 50;
        directionalLight.shadow.camera.left = -10;
        directionalLight.shadow.camera.right = 10;
        directionalLight.shadow.camera.top = 10;
        directionalLight.shadow.camera.bottom = -10;
        this.scene.add(directionalLight);

        // Grid - Larger and more visible
        const gridHelper = new THREE.GridHelper(40, 40, 0x6b7280, 0x4b5563);
        gridHelper.position.y = 0;
        gridHelper.material.opacity = 0.8;
        gridHelper.material.transparent = true;
        gridHelper.renderOrder = -1; // Render behind other objects
        this.scene.add(gridHelper);

        // Axes - Larger and more visible with bright colors
        const axesHelper = new THREE.AxesHelper(10);
        axesHelper.position.y = 0.01; // Slightly above ground
        axesHelper.material.depthTest = false; // Always visible
        axesHelper.renderOrder = 999; // Render on top
        this.scene.add(axesHelper);




        // Events
        window.addEventListener('resize', () => this.onWindowResize());
        this.renderer.domElement.addEventListener('pointerdown', (e) => this.onPointerDown(e), true);
        this.renderer.domElement.addEventListener('pointermove', (e) => this.onPointerMove(e), true);
        this.renderer.domElement.addEventListener('pointerup', (e) => this.onPointerUpForDeselect(e), true);
        // Clear hover highlight + drag cursor when the pointer leaves the canvas or the gesture is cancelled.
        // Without this the last hovered object keeps its highlight until another canvas pointermove fires.
        this.renderer.domElement.addEventListener('pointerleave', () => this.onPointerLeaveCanvas());
        this.renderer.domElement.addEventListener('pointercancel', () => this.endPointerGesture());
        window.addEventListener('pointerup', () => this.endPointerGesture());
        window.addEventListener('blur', () => this.endPointerGesture());
        this.renderer.domElement.addEventListener('contextmenu', (e) => this.onRightClick(e));

        // Camera/Scene switch. Bind immediately so it works as soon as the
        // canvas is ready (a delayed binding could miss early clicks).
        document.querySelectorAll('[data-control-mode]').forEach((button) => {
            button.addEventListener('click', () => this.setControlMode(button.dataset.controlMode));
        });
        document.getElementById('mode-banner-action')?.addEventListener('click', () => {
            this.setControlMode(this.controlMode === 'camera' ? 'scene' : 'camera');
        });
        document.getElementById('camera-safe-toggle')?.addEventListener('click', () => {
            this.setCameraGuidesEnabled(!this.cameraGuidesEnabled);
        });
        this.syncCameraGuideControls();
        this.positionModeBanner();

        // Keep the bottom-left mode info clear of the timeline as it grows/shrinks.
        const timelineEl = document.getElementById('shot-timeline');
        if (timelineEl && window.ResizeObserver) {
            new ResizeObserver(() => this.positionModeBanner()).observe(timelineEl);
        }
        window.addEventListener('resize', () => this.positionModeBanner());

        // A bright box around the selection makes it obvious which object the
        // gizmo belongs to, including groups whose origin is not their centre.
        this.selectionOutline = new THREE.BoxHelper(new THREE.Object3D(), 0x00d9ff);
        this.selectionOutline.visible = false;
        this.selectionOutline.renderOrder = 998;
        this.selectionOutline.material.depthTest = false;
        this.selectionOutline.material.transparent = true;
        this.selectionOutline.material.opacity = 0.95;
        this.scene.add(this.selectionOutline);

        // Ensure grid and axes are visible by default
        this.setGridVisible(true);
        this.setAxesVisible(true);

        // Establish a usable scene before optional editor panels initialize. A
        // broken panel must never prevent the renderer or default scene loading.
        this.addDefaultTestObjects();

        // Every scene owns a permanent camera, even before any shot is added.
        this.staging.cameras.ensureDefaultRig();

        // Start with a shot on that camera so the timeline is immediately usable.
        this.staging.shotManager.ensureDefaultShot();

        this.initializeEditorModules();
        this.initCharacterLabels();
        this.axisPlane = new AxisPlaneGuide(this);
        this.initStageToolbar();

        // Initialize undo/redo buttons state
        this.historyManager.updateUndoRedoButtons();

        this.axisGizmo = new AxisGizmo(document.getElementById('axis-gizmo-canvas'));

        // Start Loop
        this.animate();
    }

    initializeEditorModules() {
        const modules = [
            ['UI', () => this.ui.init()],
            ['Camera keyboard controls', () => this.setupCameraKeyboardControls()],
            ['Snap controls', () => this.setupSnapControls()],
            ['Tutorial', () => this.tutorialSystem.init()]
        ];

        modules.forEach(([name, initialize]) => {
            try {
                initialize();
            } catch (error) {
                console.error(`${name} failed to initialize:`, error);
            }
        });

        // Make the shot timeline visible so shots are discoverable without
        // digging through a secondary panel.
        try {
            this.staging.shotManager.buildUI();
            if (this.staging.shotManager.ui?.root) {
                this.staging.shotManager.ui.root.style.display = 'flex';
                this.staging.shotManager.refreshUI();
            }
        } catch (error) {
            console.error('Shot timeline failed to initialize:', error);
        }

        // Refresh panels after the default objects exist, even if another
        // optional editor module could not initialize.
        try {
            this.ui.renderHierarchyPanel();
        } catch (error) {
            console.error('Editor panels failed to refresh:', error);
        }

        // Restore saved scenes when available; otherwise the starter scene stays.
        try {
            if (this.staging.scenes.restorePersistedScenes()) {
                this.staging.cameras.ensureDefaultRig();
                this.staging.shotManager.ensureDefaultShot();
                this.ui.renderHierarchyPanel();
            }
        } catch (error) {
            console.error('Saved scenes failed to restore:', error);
        }
    }

    // Setup transform controls after camera is properly initialized
    setupTransformControls() {
        setTimeout(() => {
            this.transformControl = new TransformControls(this.camera, this.renderer.domElement);

            if (!this.orbit) {
                this.orbit = new OrbitControls(this.camera, this.renderer.domElement);
                this.configureOrbitControlsForTouch();
            } else {
                this.configureOrbitControlsForTouch();
            }

            // Track if pointer is over transform gizmo
            this.transformControl.isHovered = false;

            // Add hover event listeners
            this.transformControl.addEventListener('hover-on', () => {
                this.transformControl.isHovered = true;
            });
            
            this.transformControl.addEventListener('hover-off', () => {
                this.transformControl.isHovered = false;
            });

            this.transformControl.addEventListener('dragging-changed', (event) => {
                if (event.value) this.ui?.dismissSelectionHint?.();
                if (this.orbit) this.orbit.enabled = !event.value;
                // Also disable camera movement completely during object transformation
                if (this.cameraManager) {
                    this.cameraManager.setCameraEnabled(!event.value);
                }
                // Track gizmo dragging state
                this.isDraggingGizmo = event.value;
                if (!event.value) {
                    // Gizmo drag just ended - prevent deselection for a brief moment
                    this.gizmoDragJustEnded = true;
                    setTimeout(() => {
                        this.gizmoDragJustEnded = false;
                    }, 100);
                }
            });

            this.transformControl.addEventListener('change', () => {
                // --- Apply snapping while gizmo is being dragged ---
                if (this.isSnapActive() && this.selectedObject) {
                    if (this.snapMode === 'grid') {
                        this.selectedObject.position.copy(this.snapObjectToGrid(this.selectedObject));
                    } else if (this.snapMode === 'object') {
                        const snap = this.findSnapshot(this.selectedObject);
                        this.snapTarget = snap ? snap.target : null;
                        this.snapFace = snap ? { axis: snap.faceAxis, normal: snap.faceNormal } : null;
                        this.snapOffset = snap ? snap.snapPosition : null;
                        if (snap && snap.snapPosition) {
                            this.selectedObject.position.copy(snap.snapPosition);
                        }
                        this.updateSnapGuides(snap, this.selectedObject);
                    }
                } else if (this.snapEnabled && this.snapBypass) {
                    this.clearSnapGuides();
                }
                if (this.selectedObject) this.ui.updateUI(this.selectedObject);
            });

            // Track transform changes for history
            this.transformControl.addEventListener('mouseUp', () => {
                // Final snap before recording the transform in history
                if (this.isSnapActive() && this.selectedObject) {
                    if (this.snapMode === 'grid') {
                        this.selectedObject.position.copy(this.snapObjectToGrid(this.selectedObject));
                    } else if (this.snapMode === 'object' && this.snapOffset) {
                        this.selectedObject.position.copy(this.snapOffset);
                    }
                }
                if (this.selectedObject) {
                    this.captureTransformChange(this.selectedObject);
                }
                // Clear snap guides
                this.clearSnapGuides();
            });

            // Ensure transform controls are visible and have proper size
            this.transformControl.setSize(APP_DEFAULTS.transform.gizmoSize);
            this.transformControl.visible = false;
            this.transformControl.space = 'local';

            this.scene.add(this.transformControl);
            this.transformControl.setMode('translate');
            this.setupKeyframeGizmos();
            this.setupPoseControls();
            this.setControlMode('camera');
        }, APP_DEFAULTS.init.uiInitDelay);
    }

    setupKeyframeGizmos() {
        this.keyframeControls = new TransformControls(this.camera, this.renderer.domElement);
        this.keyframeControls.setSize(0.65);
        this.keyframeControls.visible = false;
        this.keyframeControls.enabled = false;
        this.scene.add(this.keyframeControls);

        this.keyframeControls.addEventListener('dragging-changed', (event) => {
            this.keyframeDragging = event.value;
            if (this.orbit) this.orbit.enabled = !event.value && this.controlMode === 'camera';
            if (this.cameraManager) this.cameraManager.setCameraEnabled(!event.value);
        });
        this.keyframeControls.addEventListener('change', () => this.syncActiveKeyframeFromGizmo());
        this.keyframeControls.addEventListener('mouseUp', () => {
            this.staging.shotManager.refreshUI();
        });

        for (const [type, color] of [['start', 0x4caf50], ['end', 0xf44336]]) {
            const group = new THREE.Group();
            group.name = `${type} keyframe`;
            group.visible = false;
            group.userData.isKeyframeGizmo = true;

            const bodyMat = new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.95 });
            const body = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.15, 0.28), bodyMat);
            const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.2, 12), bodyMat);
            lens.rotation.x = Math.PI / 2;
            lens.position.z = -0.24;
            body.renderOrder = 20;
            lens.renderOrder = 20;
            group.add(body, lens);

            const frustum = buildFrustumVisual(color);
            frustum.setVisible(false);
            group.add(frustum.group);
            group.userData.frameType = type;
            this.scene.add(group);
            this.keyframeGizmos.set(type, { group, frustum });
        }
    }

    setupPoseControls() {
        this.poseControls = new TransformControls(this.camera, this.renderer.domElement);
        this.poseControls.setSize(0.6);
        this.poseControls.visible = false;
        this.poseControls.enabled = false;
        this.scene.add(this.poseControls);

        this.poseControls.addEventListener('dragging-changed', (event) => {
            if (this.orbit) this.orbit.enabled = !event.value && this.controlMode === 'camera';
        });
        this.poseControls.addEventListener('change', () => {
            const bone = this.poseControls.object;
            if (bone && this.poseEditState) this.ui?.syncPoseEditorFromBone?.(bone);
        });
    }

    beginPoseEditing(model) {
        this.poseEditState = { model, bone: null };
        if (this.transformControl) this.transformControl.detach();
        if (this.keyframeControls) this.keyframeControls.detach();
        const firstBone = this.findPoseBoneByName('Hips') || this.findPoseBoneByName('Spine') || this.firstPoseBone();
        if (firstBone) this.selectPoseBone(firstBone.name);
    }

    endPoseEditing() {
        this.poseEditState = null;
        if (this.poseControls) {
            this.poseControls.detach();
            this.poseControls.visible = false;
            this.poseControls.enabled = false;
        }
        if (this.orbit) this.orbit.enabled = this.controlMode === 'camera';
    }

    firstPoseBone() {
        let found = null;
        this.poseEditState?.model?.traverse?.(object => {
            if (!found && object.isBone) found = object;
        });
        return found;
    }

    findPoseBoneByName(name) {
        const short = (value) => String(value).replace(/^mixamorig:?/, '');
        let found = null;
        this.poseEditState?.model?.traverse?.(object => {
            if (!found && object.isBone && short(object.name) === short(name)) found = object;
        });
        return found;
    }

    selectPoseBone(name) {
        const bone = this.findPoseBoneByName(name);
        if (!bone || !this.poseControls) return false;
        this.poseEditState.bone = bone;
        this.poseControls.attach(bone);
        this.poseControls.setMode(this.poseControls.mode || 'rotate');
        this.poseControls.visible = true;
        this.poseControls.enabled = true;
        this.ui?.syncPoseEditorFromBone?.(bone);
        return true;
    }

    setPoseControlMode(mode) {
        if (!this.poseControls) return;
        this.poseControls.setMode(mode === 'translate' ? 'translate' : 'rotate');
    }

    pickPoseBone(event) {
        if (!this.poseEditState?.model) return null;
        const rect = this.renderer.domElement.getBoundingClientRect();
        this.mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
        this.mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
        this.raycaster.setFromCamera(this.mouse, this.camera);
        const hits = this.raycaster.intersectObject(this.poseEditState.model, true);
        if (!hits.length) return null;

        const point = hits[0].point;
        const world = new THREE.Vector3();
        let best = null;
        let bestDistance = Infinity;
        this.poseEditState.model.traverse(object => {
            if (!object.isBone) return;
            object.getWorldPosition(world);
            const distance = world.distanceToSquared(point);
            if (distance < bestDistance) {
                bestDistance = distance;
                best = object;
            }
        });
        return best;
    }

    updateKeyframeGizmos() {
        if (!this.keyframeControls) return;
        const shotManager = this.staging?.shotManager;
        const shot = shotManager?.selectedShot;
        const rig = shot ? this.staging.cameras.get(shot.cameraId) : null;
        const showCameraReferences = !!this.staging.cameras?.showFrustums;

        // Camera bodies and keyframe frustums are optional Camera-mode helpers.
        // They stay hidden unless POV Cones is enabled, so the scene only shows
        // actors, props and the set by default.
        if (!showCameraReferences || this.controlMode !== 'camera' || !shot || !rig || shotManager.framingControls || shotManager.previewActive || shotManager.playing) {
            for (const { group } of this.keyframeGizmos.values()) group.visible = false;
            this.keyframeControls.detach();
            this.keyframeControls.visible = false;
            this.keyframeControls.enabled = false;
            return;
        }

        for (const frameType of ['start', 'end']) {
            const gizmo = this.keyframeGizmos.get(frameType);
            if (!gizmo) continue;
            const custom = shot[frameType === 'start' ? 'startFrame' : 'endFrame'];
            const temp = rig.camera.clone();

            if (custom) {
                temp.position.fromArray(custom.position);
                temp.quaternion.fromArray(custom.quaternion);
                if (Number.isFinite(custom.fov)) temp.fov = custom.fov;
            } else {
                shotManager.applyShotMove(temp, rig, shot, frameType === 'start' ? 0 : shot.duration, 0);
            }
            temp.updateMatrixWorld(true);

            gizmo.group.position.copy(temp.position);
            gizmo.group.quaternion.copy(temp.quaternion);
            gizmo.group.visible = true;
            gizmo.frustum.setVisible(true);
            gizmo.frustum.update(temp.fov || rig.camera.fov, rig.camera.aspect, 1.15);
            gizmo.group.userData.keyframe = { shotId: shot.id, frameType, fov: temp.fov || rig.camera.fov };
        }

        const activeType = shotManager.editingFrame === 'end' ? 'end' : 'start';
        const active = this.keyframeGizmos.get(activeType);
        if (active) {
            const distance = this.camera.position.distanceTo(active.group.position);
            if (distance < 0.35) {
                // The editor camera is sitting on this frame; hide both
                // keyframe markers so they do not block the camera view.
                for (const { group } of this.keyframeGizmos.values()) group.visible = false;
                this.keyframeControls.detach();
                this.keyframeControls.visible = false;
                this.keyframeControls.enabled = false;
            } else {
                this.keyframeControls.attach(active.group);
                this.keyframeControls.setMode('translate');
                this.keyframeControls.visible = true;
                this.keyframeControls.enabled = true;
            }
        }
    }

    syncActiveKeyframeFromGizmo() {
        if (!this.keyframeDragging) return;
        const gizmo = this.keyframeControls?.object;
        if (!gizmo?.userData?.keyframe) return;
        const { shotId, frameType, fov } = gizmo.userData.keyframe;
        const shot = this.staging.shotManager.shots.find(s => s.id === shotId);
        const rig = shot ? this.staging.cameras.get(shot.cameraId) : null;
        if (!shot || !rig) return;

        shot[frameType === 'start' ? 'startFrame' : 'endFrame'] = {
            position: gizmo.position.toArray(),
            quaternion: gizmo.quaternion.toArray(),
            target: rig.target?.toArray?.() || null,
            fov
        };
    }

    suppressOrbitForClick() {
        if (this.controlMode !== 'scene' || !this.orbit) return;
        this._orbitLeftSuppressed = true;
        this.orbit.mouseButtons.LEFT = null;
        window.addEventListener('pointerup', () => this.restoreOrbitAfterClick(), { once: true });
    }

    restoreOrbitAfterClick() {
        if (!this._orbitLeftSuppressed) return;
        this._orbitLeftSuppressed = false;
        if (this.orbit) {
            this.orbit.mouseButtons.LEFT = this.panModeActive ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
        }
    }

    /**
     * Switch the viewport controls between the camera and scene objects.
     * Camera mode: drag to look around / navigate the view.
     * Scene mode: click objects and use the transform gizmo.
     */
    setControlMode(mode, { silent = false } = {}) {
        const previousMode = this.controlMode;
        this.controlMode = mode === 'scene' ? 'scene' : 'camera';
        const modeChanged = previousMode !== this.controlMode;

        // A pending Camera-mode click is only valid for the mode it started in.
        this._pendingClickSelection = null;

        // Keyboard movement only applies to the editor camera.
        if (this.controlMode === 'camera') this.cameraNavKeys.clear();

        if (this.orbit) {
            this.orbit.enabled = true;
            this.orbit.enablePan = true;
            this.orbit.enableRotate = true;
            this.orbit.screenSpacePanning = true;

            if (this.controlMode === 'camera') {
                this.orbit.mouseButtons = {
                    LEFT: this.panModeActive ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE,
                    MIDDLE: THREE.MOUSE.DOLLY,
                    RIGHT: THREE.MOUSE.PAN
                };
                this.orbit.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
            } else {
                // Blender/Unity style editing: left-drag empty space orbits,
                // clicking an object selects it, middle orbits, right pans.
                this.orbit.mouseButtons = {
                    LEFT: this.panModeActive ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE,
                    MIDDLE: THREE.MOUSE.ROTATE,
                    RIGHT: THREE.MOUSE.PAN
                };
                this.orbit.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
            }
        }

        if (this.transformControl) {
            this.transformControl.enabled = this.controlMode === 'scene';
            if (this.controlMode === 'scene' && this.selectedObject) {
                // Re-attach after a trip through Camera mode. Without this the
                // gizmo stayed detached even though an object was still selected.
                if (this.transformControl.object !== this.selectedObject) {
                    this.transformControl.attach(this.selectedObject);
                }
                this.transformControl.visible = true;
            } else {
                this.transformControl.visible = false;
                if (this.controlMode === 'camera') this.transformControl.detach();
            }
        }

        // Dragging the editor camera exits the shot preview so the user sees
        // exactly what the controls are moving.
        if (this.controlMode === 'camera' && this.staging?.shotManager) {
            this.staging.shotManager.previewActive = false;
        }

        // Cameras belong to Camera mode / the Camera tab. In Scene mode they are
        // hidden and must not retain a selection or transform gizmo.
        if (this.controlMode !== 'camera') {
            if (this.selectedObject && this.isCameraEditorObject(this.selectedObject)) {
                this.deselect();
            }
            for (const { group } of this.keyframeGizmos?.values?.() || []) group.visible = false;
            if (this.keyframeControls) {
                this.keyframeControls.detach();
                this.keyframeControls.visible = false;
                this.keyframeControls.enabled = false;
            }
        } else {
            this.updateKeyframeGizmos();
        }

        const isCameraMode = this.controlMode === 'camera';

        // Keep every Camera/Scene affordance in sync: the segmented switch, the
        // canvas badge and the body-level styling hook.
        document.querySelectorAll('[data-control-mode]').forEach((button) => {
            const active = button.dataset.controlMode === this.controlMode;
            button.classList.toggle('active', active);
            button.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
        document.body.dataset.controlMode = this.controlMode;

        const banner = document.getElementById('mode-banner');
        const bannerIcon = banner?.querySelector('.mode-banner-icon i');
        const bannerTitle = banner?.querySelector('.mode-banner-title');
        const bannerHint = banner?.querySelector('.mode-banner-hint');
        const bannerAction = document.getElementById('mode-banner-action');
        if (banner) banner.dataset.mode = this.controlMode;
        if (bannerIcon) bannerIcon.className = isCameraMode ? 'fas fa-video' : 'fas fa-vector-square';
        if (bannerTitle) bannerTitle.textContent = isCameraMode ? 'Camera mode' : 'Scene mode';
        if (bannerHint) {
            bannerHint.textContent = isCameraMode
                ? 'View only — click an object to edit it, or press Tab'
                : 'Click an object to select · drag the gizmo to move it';
        }
        if (bannerAction) {
            bannerAction.innerHTML = isCameraMode
                ? '<i class="fas fa-pen-ruler"></i> Edit scene <kbd>Tab</kbd>'
                : '<i class="fas fa-video"></i> Move camera <kbd>Tab</kbd>';
        }

        if (this.selectionOutline?.material?.color) {
            this.selectionOutline.material.color.setHex(isCameraMode ? 0xffb020 : 0x00d9ff);
        }

        // Camera nudge tools and the shot timeline belong to camera mode only.
        document.getElementById('camera-nudge')?.classList.toggle('hidden', !isCameraMode);
        const timeline = document.getElementById('shot-timeline');
        if (timeline) timeline.style.display = isCameraMode ? 'flex' : 'none';
        if (isCameraMode) this.staging?.shotManager?.refreshUI?.();
        this.positionModeBanner();
        document.getElementById('selection-info')?.classList.toggle('hidden', !(this.selectedObject && !isCameraMode));
        this.syncCameraGuideControls();

        this.renderer?.domElement && (this.renderer.domElement.style.cursor = isCameraMode ? 'grab' : 'default');
        if (modeChanged && !silent) {
            this.ui?.showNotification?.(
                isCameraMode
                    ? 'Camera mode — view only. Click an object or press Tab to edit the scene.'
                    : 'Scene mode — click an object, then drag the gizmo to edit it.',
                'info'
            );
        }
    }

    positionModeBanner() {
        const banner = document.getElementById('mode-banner');
        if (!banner) return;
        const stage = document.getElementById('director-stage-area');
        if (stage && banner.parentElement === stage) {
            // The camera-mode menu is a compact floating pill over the canvas.
            banner.style.bottom = 'auto';
            return;
        }
        const timeline = document.getElementById('shot-timeline');
        const timelineVisible = timeline
            && getComputedStyle(timeline).display !== 'none'
            && timeline.offsetHeight > 0;
        const offset = timelineVisible ? timeline.offsetHeight + 16 : 20;
        banner.style.bottom = `${offset}px`;
    }

    setCameraGuidesEnabled(enabled) {
        this.cameraGuidesEnabled = !!enabled;
        try { localStorage.setItem('pixelstaging-camera-guides', enabled ? '1' : '0'); } catch (e) { /* storage unavailable */ }
        this.syncCameraGuideControls();
        this.ui?.showNotification?.(`Camera safe zones ${this.cameraGuidesEnabled ? 'on' : 'off'}`, 'info');
    }

    /** Colour used for the camera action/title safe-zone guides. */
    setGuideColor(color) {
        const fallback = this.APP_DEFAULTS?.ui?.guideColor || '#ffd54a';
        const value = /^#[0-9a-f]{6}$/i.test(color || '') ? color : fallback;
        this.guideColor = value;
        const guides = document.getElementById('camera-guides');
        if (guides) guides.style.setProperty('--guide-safe-color', value);
    }

    syncCameraGuideControls() {
        const active = !!this.cameraGuidesEnabled;
        const inCameraMode = this.controlMode === 'camera';
        const button = document.getElementById('camera-safe-toggle');
        if (button) {
            button.classList.toggle('active', active);
            button.classList.toggle('hidden', !inCameraMode);
            button.setAttribute('aria-pressed', active ? 'true' : 'false');
        }
        const panelButton = document.getElementById('tool-toggle-camera-guides');
        panelButton?.classList.toggle('active', active);
        const guides = document.getElementById('camera-guides');
        if (guides) guides.classList.toggle('hidden', !(active && inCameraMode));
    }

    /** Aspect ratio of the camera whose frame the guides represent. */
    getCameraGuideAspect() {
        const cameras = this.staging?.cameras;
        if (cameras?.viewingRigId) {
            const viewed = cameras.get(cameras.viewingRigId);
            if (viewed?.camera?.aspect) return viewed.camera.aspect;
        }

        const shots = this.staging?.shotManager;
        const shot = (shots?.playing || shots?.previewActive)
            ? shots.getActiveShot?.()?.shot
            : (shots?.selectedShot || shots?.getActiveShot?.()?.shot);
        const rig = (shot?.cameraId ? cameras?.get(shot.cameraId) : null)
            || cameras?.defaultRig
            || cameras?.rigs?.[0];
        return rig?.camera?.aspect || this.camera?.aspect || (16 / 9);
    }

    /** Align the guide overlay with the active camera frame. */
    updateCameraGuideFrame(viewport) {
        const guides = document.getElementById('camera-guides');
        if (!guides || !this.renderer) return;

        const timeline = document.getElementById('shot-timeline');
        const timelineVisible = timeline
            && getComputedStyle(timeline).display !== 'none'
            && timeline.offsetHeight > 0;
        const availableWidth = this.renderer.domElement.clientWidth;
        const availableHeight = Math.max(
            1,
            this.renderer.domElement.clientHeight - (timelineVisible ? timeline.offsetHeight : 0)
        );

        // Camera framing has a fixed aspect ratio: fit that frame inside the
        // visible canvas instead of stretching the safe zones with the screen.
        const aspect = viewport
            ? (viewport.width / viewport.height)
            : this.getCameraGuideAspect();
        let width, height;
        if (availableWidth / availableHeight > aspect) {
            height = availableHeight;
            width = height * aspect;
        } else {
            width = availableWidth;
            height = width / aspect;
        }
        const left = (availableWidth - width) / 2;
        const top = (availableHeight - height) / 2;

        guides.style.inset = 'auto';
        guides.style.left = `${left}px`;
        guides.style.top = `${top}px`;
        guides.style.width = `${width}px`;
        guides.style.height = `${height}px`;
    }

    // Configure orbit controls for optimal touch/trackpad experience
    configureOrbitControlsForTouch() {
        if (this.orbit) {
            // Enable single-finger panning for better touch/trackpad experience
            this.orbit.enablePan = true;
            this.orbit.screenSpacePanning = true;

            // Optimize for trackpad/touch input
            this.orbit.panSpeed = APP_DEFAULTS.transform.orbitPanSpeed;
            this.orbit.rotateSpeed = APP_DEFAULTS.transform.orbitRotateSpeed;
            this.orbit.dampingFactor = APP_DEFAULTS.transform.dampingFactor;
            this.orbit.enableDamping = true;

            this.orbit.enabled = false;
        }
    }
    
        // Kept as a compatibility alias for older UI bindings. The switch now
        // controls camera-vs-scene editing, not local-vs-world transform space.
        toggleTransformSpace(useCameraMode) {
            this.setControlMode(useCameraMode ? 'camera' : 'scene');
        }

    // --- UNDO/REDO METHODS ---
    undo() {
        return this.historyManager.undo();
    }

    redo() {
        return this.historyManager.redo();
    }

    // Capture transform changes for history
    captureTransformChange(object) {
        if (!object) return;

        // Store current transform
        const currentTransform = {
            position: { x: object.position.x, y: object.position.y, z: object.position.z },
            rotation: { x: object.rotation.x, y: object.rotation.y, z: object.rotation.z },
            scale: { x: object.scale.x, y: object.scale.y, z: object.scale.z }
        };

        // Store previous transform (from before the change)
        if (!object.userData.previousTransform) {
            object.userData.previousTransform = currentTransform;
            return;
        }

        // Create and execute transform command
        const oldTransform = object.userData.previousTransform;
        const transformCommand = new TransformObjectCommand(
            this, object, oldTransform, currentTransform
        );
        
        this.historyManager.executeCommand(transformCommand);
        
        // Update previous transform for next change
        object.userData.previousTransform = currentTransform;
    }

    // --- OBJECT CREATION PROXY ---

    addShape(type) {
        const mesh = this.factory.createShape(type);
        const addCommand = new AddObjectCommand(this, mesh);
        this.historyManager.executeCommand(addCommand);
    }


    async addCharacter(type = 'xbot') {
        try {
            const characterCommand = new AddCharacterCommand(this, type);
            await this.historyManager.executeCommand(characterCommand);
        } catch (error) {
            console.error('Failed to add character:', error);
            this.notifications.show('Failed to add character', 'error');
        }
    }

    // --- LIGHT AIM (spot / directional) ---
    // The aim point is stored in world space on the light container (userData.aimTarget), so the
    // light keeps pointing at the same place however the light itself is moved.

    getLightAim(container) {
        const a = container?.userData?.aimTarget;
        return { x: a?.x || 0, y: a?.y || 0, z: a?.z || 0 };
    }

    setLightAim(container, x, y, z) {
        if (!container?.children?.[0]?.target) return;
        container.userData.aimTarget = { x: Number(x) || 0, y: Number(y) || 0, z: Number(z) || 0 };
        this.applyLightAim(container);
    }

    applyLightAim(container) {
        const light = container?.children?.[0];
        if (!light?.target) return;
        const a = this.getLightAim(container);
        light.target.position.set(a.x, a.y, a.z);
        // The target is not part of the scene graph, so keep its world matrix current by hand.
        light.target.updateMatrixWorld(true);
    }

    addLight(type) {
        const lightContainer = this.factory.createLight(type);
        const addCommand = new AddObjectCommand(this, lightContainer);
        this.historyManager.executeCommand(addCommand);
    }

    /** Staging (blocking) object placement — figures, props, architecture, primitives. */
    addStaging(type) {
        // data-type="kind:presetId" e.g. "figure:figure-seated"
        const [kind, presetId] = String(type).split(':');
        this.staging.addFromUI(kind, presetId);
    }

    sitSelected() {
        this.staging.sitSelected();
    }

    // --- VIRTUAL MOVIE CAMERAS (staging.cameraRigs) ---

    addCameraRig() {
        const rig = this.staging.cameras.addRig();
        if (this.ui?.showNotification) this.ui.showNotification(`Camera ${rig.name} added`, 'success');
    }

    viewThroughCamera() {
        this.staging.cameras.cycleViewThrough();
    }

    frameCameraFromView() {
        const rig = this.staging.cameras.selectedRig || this.staging.cameras.rigs[0];
        if (!rig) return;
        this.staging.cameras.setFromCurrentView(rig);
        if (this.ui?.showNotification) this.ui.showNotification(`Camera ${rig.name} framed from current view`, 'success');
    }

    deleteCameraRig() {
        const rig = this.staging.cameras.selectedRig;
        if (!rig) return;
        this.staging.cameras.removeRig(rig.id);
        if (this.ui?.showNotification) this.ui.showNotification(`Camera ${rig.name} deleted`, 'info');
    }

    setCameraLens(type) {
        // type = "50" (focal) or "sensor:fullFrame"
        const rig = this.staging.cameras.selectedRig || this.staging.cameras.rigs[0];
        if (!rig) return;
        if (String(type).startsWith('sensor:')) {
            this.staging.cameras.setLens(rig, null, String(type).split(':')[1]);
        } else {
            this.staging.cameras.setLens(rig, parseFloat(type), null);
        }
    }

    setCameraAspect(type) {
        const rig = this.staging.cameras.selectedRig || this.staging.cameras.rigs[0];
        if (!rig) return;
        this.staging.cameras.setAspect(rig, type);
    }

    // --- SHOT MANAGER (Cinematic Camera Timeline) ---

    toggleShotTimeline() {
        this.staging.shotManager.toggleUI();
    }

    addShot() {
        const cameras = this.staging.cameras;
        if (cameras.rigs.length === 0) {
            if (this.ui?.showNotification) this.ui.showNotification('Add a virtual camera first', 'error');
            return;
        }
        const rig = this.staging.selectedObject?.userData?.rigRef || cameras.rigs[this.staging.shotManager.shots.length % cameras.rigs.length];
        this.staging.shotManager.createShot(rig.id);
    }

    playShots() {
        this.staging.shotManager.play();
    }

    pauseShots() {
        this.staging.shotManager.pause();
    }

    toggleShotsPlayback() {
        this.staging.shotManager.toggle();
    }

    seekShots(time) {
        this.staging.shotManager.seek(time);
    }

    exportShotTimeline() {
        return this.staging.shotManager.exportTimeline();
    }

    importShotTimeline(data) {
        return this.staging.shotManager.importTimeline(data);
    }

    async exportStoryboardPDF() {
        this.styleManager?.beginCapture();
        try {
            return await exportStoryboardPDF(this);
        } finally {
            this.styleManager?.endCapture();
        }
    }

    async openStoryboardReport() {
        this.styleManager?.beginCapture();
        try {
            return await openStoryboardReport(this);
        } finally {
            this.styleManager?.endCapture();
        }
    }

    // --- SCENE MANAGER ---

    createScene(name) {
        return this.staging.scenes.createScene(name);
    }

    deleteScene(name) {
        return this.staging.scenes.deleteScene(name);
    }

    duplicateScene(name) {
        return this.staging.scenes.duplicateScene(name);
    }

    switchScene(name) {
        return this.staging.scenes.switchToScene(name);
    }

    renameScene(oldName, newName) {
        return this.staging.scenes.renameScene(oldName, newName);
    }

    getSceneNames() {
        return this.staging.scenes.getSceneNames();
    }

    getCurrentSceneName() {
        return this.staging.scenes.currentSceneName;
    }

    exportScenes() {
        return this.staging.scenes.exportScenes();
    }

    importScenes(data) {
        return this.staging.scenes.importScenes(data);
    }

    addToScene(obj) {
        this.scene.add(obj);
        // Add to interactable objects list if it's a root selectable item
        if (['shape', 'shape2d', 'light', 'staging', 'character'].includes(obj.userData.type)) {
            this.objects.push(obj);
        } else if (obj.userData.type === 'figure') {
            this.objects.push(obj); // Store the group as the main object
        }
    }

    addOutlineToObject(mesh, color, thickness) {
        if (!mesh || !mesh.geometry) return null;
        const existing = mesh.getObjectByName('outline');
        if (existing) {
            existing.geometry.dispose();
            existing.material.dispose();
            mesh.remove(existing);
        }
        const outlineMaterial = new THREE.MeshBasicMaterial({
            color: color || 0x000000,
            side: THREE.BackSide,
            transparent: true,
            opacity: 0.6,
            depthTest: true,
            depthWrite: true,
        });
        const outlineMesh = new THREE.Mesh(mesh.geometry, outlineMaterial);
        outlineMesh.name = 'outline';
        outlineMesh.renderOrder = 0;
        outlineMesh.material.depthTest = true;
        outlineMesh.material.depthWrite = true;
        const s = 1 + (thickness || 0.02);
        outlineMesh.scale.set(s, s, s);
        outlineMesh.visible = true;
        mesh.add(outlineMesh);
        return outlineMesh;
    }

    // Get all objects including those in folders
    getAllObjects() {
        let allObjects = [...this.objects];
        if (this.layerManager) {
            this.layerManager.folders.forEach(folder => {
                allObjects = [...allObjects, ...folder.objects];
            });
        }
        return allObjects;
    }

    // --- HELPER FOR AI ---
    applyColorToSelected(hexColor) {
        if (!this.selectedObject) return;
        const obj = this.selectedObject;
        const hex = (hexColor || '').toLowerCase();

        // Find mesh to color
        let targetMesh = null;
        if (obj.userData.type === 'shape' || obj.userData.type === 'shape2d') targetMesh = obj;
        else if (obj.userData.name) targetMesh = obj.children.find(c => c.isMesh); // Limb
        else if (obj.userData.type === 'figure') targetMesh = obj.children.find(c => c.userData.name === 'Torso');
        else if (obj.userData.type === 'staging') {
            obj.traverse(c => { if (c.isMesh && !targetMesh) targetMesh = c; });
        } else if (obj.isMesh) {
            targetMesh = obj;
        }

        const setPaletteIndex = (material) => {
            if (!material?.userData) return;
            const group = this.ui?.getActivePaletteGroup?.();
            const idx = group?.colors?.findIndex(c => c.toLowerCase() === hex) ?? -1;
            if (idx >= 0) material.userData.paletteIndex = idx;
            else delete material.userData.paletteIndex;
        };

        if (targetMesh || obj.userData.type === 'figure') {
            if (obj.userData.type === 'figure') {
                obj.traverse(c => {
                    if (!c.isMesh) return;
                    const materials = Array.isArray(c.material) ? c.material : [c.material];
                    materials.forEach(material => {
                        material?.color?.set(hexColor);
                        setPaletteIndex(material);
                    });
                });
            } else if (targetMesh) {
                const materials = Array.isArray(targetMesh.material) ? targetMesh.material : [targetMesh.material];
                const index = Math.min(targetMesh.userData.activeMaterialSlot || 0, materials.length - 1);
                const activeMaterial = materials[index];
                if (activeMaterial) {
                    if (obj.userData.type === 'staging') {
                        // Recolour every staging mesh that shares the active colour.
                        const baseHex = activeMaterial.color.getHex();
                        obj.traverse(c => {
                            if (!c.isMesh || !c.material) return;
                            const slots = Array.isArray(c.material) ? c.material : [c.material];
                            slots.forEach(material => {
                                if (material?.color && material.color.getHex() === baseHex) {
                                    material.color.set(hexColor);
                                    setPaletteIndex(material);
                                }
                            });
                        });
                    } else {
                        activeMaterial.color.set(hexColor);
                        setPaletteIndex(activeMaterial);
                    }
                }
            }
            // Force UI update
            this.ui?.renderPropertiesPanel(this.selectedObject);
        }

    }

    // Change figure gender
    changeFigureGender(figureObj, newGender) {
        if (figureObj.userData.type !== 'figure') return;

        // Store current transform
        const pos = figureObj.position.clone();
        const rot = figureObj.rotation.clone();
        const scl = figureObj.scale.clone();

        // Store joint rotations for all joints
        const jointData = {};
        figureObj.traverse(child => {
            if (child.userData.name && child.userData.name.includes('Joint')) {
                jointData[child.userData.name] = {
                    x: child.rotation.x,
                    y: child.rotation.y,
                    z: child.rotation.z
                };
            }
        });

        // Get current color from pelvis
        let currentColor = 0x00ff41;
        const pelvis = figureObj.children.find(c => c.userData.name === 'Pelvis');
        if (pelvis && pelvis.material) {
            currentColor = pelvis.material.color.getHex();
        }

        // Remove old figure from objects array and scene
        this.transformControl.detach();

        // Remove all mesh children from objects array
        figureObj.traverse(child => {
            if (child.isMesh) {
                const idx = this.objects.indexOf(child);
                if (idx > -1) this.objects.splice(idx, 1);
            }
        });

        // Remove figure itself from objects array
        const figIdx = this.objects.indexOf(figureObj);
        if (figIdx > -1) this.objects.splice(figIdx, 1);

        this.scene.remove(figureObj);

        // Create new figure
        const newFigure = this.factory.createFigure(newGender);
        newFigure.position.copy(pos);
        newFigure.rotation.copy(rot);
        newFigure.scale.copy(scl);

        // Apply color to all meshes
        newFigure.traverse(c => {
            if (c.isMesh) c.material.color.setHex(currentColor);
        });

        // Restore joint rotations (matching joint names)
        newFigure.traverse(child => {
            if (child.userData.name && jointData[child.userData.name]) {
                const rot = jointData[child.userData.name];
                child.rotation.set(rot.x, rot.y, rot.z);
            }
        });

        // Add to scene and objects array
        this.addToScene(newFigure);
        newFigure.traverse(child => {
            if (child.isMesh) this.objects.push(child);
        });

        this.selectObject(newFigure);
    }

    // --- MANIPULATION ---

    onPointerMove(event) {
        // Orbit/pan drag in camera mode: show "grabbing" only once the pointer has really moved
        // with the button held, and never let the hover logic overwrite it mid-drag.
        if (this._pressPos && (event.buttons & 1) && this.controlMode === 'camera') {
            if (!this._orbitDragging && Math.hypot(event.clientX - this._pressPos.x, event.clientY - this._pressPos.y) > 4) {
                this._orbitDragging = true;
                this._pendingClickSelection = null;
                this.setHoverObject(null);
            }
            if (this._orbitDragging) {
                this.renderer.domElement.style.cursor = 'grabbing';
                return;
            }
        }

        const rect = this.renderer.domElement.getBoundingClientRect();
        this.mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
        this.mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

        this.raycaster.setFromCamera(this.mouse, this.camera);

        // Track hover for gizmo
        if (this.transformControl && this.transformControl.object) {
            const transformHelpers = [];
            this.transformControl.traverse((child) => {
                if (child.isLineSegments || child.isMesh) {
                    transformHelpers.push(child);
                }
            });
            this.transformControl.isHovered = transformHelpers.length > 0 &&
                this.raycaster.intersectObjects(transformHelpers, true).length > 0;
        }

        // Track hover for scene objects. Groups (actors, props, architecture)
        // are highlighted through their child meshes so they give real feedback.
        // With Cmd/Ctrl held, preview the object behind the front-most one so
        // modifier-click selection is predictable before clicking.
        const through = event.metaKey || event.ctrlKey;
        const hoverTarget = this.pickSelectableRoot(event, { through });

        if (hoverTarget) {
            this.setHoverObject(hoverTarget);
            this.renderer.domElement.style.cursor = 'pointer';
        } else if (!this.transformControl?.isHovered) {
            this.setHoverObject(null);
            this.renderer.domElement.style.cursor = this.controlMode === 'camera' ? 'grab' : 'default';
        }
    }

    /** Root objects the user is allowed to select. */
    getSelectableRoots() {
        const selectableTypes = new Set(['shape', 'shape2d', 'light', 'figure', 'staging', 'character']);
        const roots = [];
        this.scene.traverse((obj) => {
            if (obj.userData?.rigRef) return;
            if (!obj.visible) return;
            if (obj.userData?.type && selectableTypes.has(obj.userData.type)) roots.push(obj);
        });
        return roots;
    }

    /** Floors stay neutral while hovering/selecting so the ground doesn't flash. */
    isFloorObject(obj) {
        if (!obj) return false;
        return obj.userData?.staging?.presetId === 'floor'
            || obj.userData?.name === 'Floor'
            || obj.name === 'Floor';
    }

    /** Walk up from a raycast hit to the first selectable root object. */
    resolveSelectableRoot(object) {
        let target = object;
        while (target && target !== this.scene) {
            if (target.userData?.type && ['shape', 'shape2d', 'light', 'figure', 'staging', 'character'].includes(target.userData.type)) {
                return target;
            }
            target = target.parent;
        }
        return null;
    }

    /**
     * Pick the object under the pointer. Direct hits win, but a small screen-space
     * fallback lets users click near small props instead of pixel-perfect on them.
     */
    pickSelectableRoot(event, { through = false } = {}) {
        through = through || !!(event.metaKey || event.ctrlKey);
        const rect = this.renderer.domElement.getBoundingClientRect();
        this.mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
        this.mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
        this.raycaster.setFromCamera(this.mouse, this.camera);

        const roots = this.getSelectableRoots();
        const intersects = this.raycaster.intersectObjects(roots, true);
        if (intersects.length > 0) {
            const orderedRoots = [];
            for (const hit of intersects) {
                const root = this.resolveSelectableRoot(hit.object);
                if (root && !orderedRoots.includes(root)) orderedRoots.push(root);
            }
            if (!through) return orderedRoots[0] || null;

            // Click-through: pick the next object behind the current selection.
            // Repeated Cmd/Ctrl-clicks cycle through overlapping objects.
            if (orderedRoots.length === 1) return orderedRoots[0];
            const selectedIndex = this.selectedObject ? orderedRoots.indexOf(this.selectedObject) : -1;
            if (selectedIndex === -1) return orderedRoots[1];
            return orderedRoots[(selectedIndex + 1) % orderedRoots.length];
        }

        // No geometry directly under the cursor. Find the nearest selectable
        // object whose projected bounding sphere is within a forgiving radius.
        const box = new THREE.Box3();
        const sphere = new THREE.Sphere();
        const right = new THREE.Vector3();
        const projectedCenter = new THREE.Vector3();
        const projectedEdge = new THREE.Vector3();
        this.camera.updateMatrixWorld();
        right.setFromMatrixColumn(this.camera.matrixWorld, 0);

        let best = null;
        let bestDistance = Infinity;
        for (const root of roots) {
            if (!root.parent) continue;
            box.setFromObject(root);
            if (box.isEmpty()) continue;
            box.getBoundingSphere(sphere);

            projectedCenter.copy(sphere.center).project(this.camera);
            if (projectedCenter.z < -1 || projectedCenter.z > 1) continue;

            const centerX = (projectedCenter.x * 0.5 + 0.5) * rect.width + rect.left;
            const centerY = (-projectedCenter.y * 0.5 + 0.5) * rect.height + rect.top;
            const distance = Math.hypot(event.clientX - centerX, event.clientY - centerY);

            projectedEdge.copy(sphere.center).addScaledVector(right, sphere.radius).project(this.camera);
            const edgeX = (projectedEdge.x * 0.5 + 0.5) * rect.width + rect.left;
            const edgeY = (-projectedEdge.y * 0.5 + 0.5) * rect.height + rect.top;
            const screenRadius = Math.hypot(edgeX - centerX, edgeY - centerY);
            // Large objects (floors, walls) are easy to hit directly; don't let
            // the forgiveness radius grab them when the user clicks empty space.
            if (screenRadius > 90) continue;
            const threshold = Math.max(16, Math.min(screenRadius * 0.75, 56));

            if (distance <= threshold && distance < bestDistance) {
                best = root;
                bestDistance = distance;
            }
        }
        return best;
    }

    setHoverObject(obj) {
        if (obj === this.hoveredObject) return;

        // Clear previous hover highlight
        if (this.hoveredObject) this.restoreObjectColor(this.hoveredObject);

        this.hoveredObject = obj;
        if (obj) this.applyHoverHighlight(obj);
    }

    applyHoverHighlight(root) {
        // Floors stay neutral; highlighting the whole ground plane is noisy.
        if (this.isFloorObject(root)) return;

        // Use the emissive channel so the user's colour edits are never overwritten.
        // Save by material UUID: props/figures share materials between meshes.
        root.traverse((child) => {
            if (!child.isMesh) return;
            const materials = (Array.isArray(child.material) ? child.material : [child.material])
                .filter(material => material && material.emissive);
            materials.forEach((material) => {
                if (this.originalColors.has(material.uuid)) return;
                this.originalColors.set(material.uuid, {
                    material,
                    emissive: material.emissive.getHex(),
                    intensity: material.emissiveIntensity
                });
                material.emissive.setHex(0xffffff);
                material.emissiveIntensity = 0.18;
            });
        });
    }

    restoreObjectColor(root) {
        if (!root) return;
        root.traverse((child) => {
            if (!child.isMesh) return;
            const materials = Array.isArray(child.material) ? child.material : [child.material];
            materials.forEach((material) => {
                if (!material) return;
                const state = this.originalColors.get(material.uuid);
                if (!state) return;
                state.material.emissive.setHex(state.emissive);
                state.material.emissiveIntensity = state.intensity;
                this.originalColors.delete(material.uuid);
            });
        });
    }

    onPointerLeaveCanvas() {
        // Don't clear while dragging: OrbitControls/TransformControls capture the pointer.
        if (this._orbitDragging || this.isDraggingGizmo) return;
        this.setHoverObject(null);
        if (this.renderer?.domElement) {
            this.renderer.domElement.style.cursor = this.controlMode === 'camera' ? 'grab' : 'default';
        }
    }

    endPointerGesture() {
        this._pressPos = null;
        this._pendingClickSelection = null;
        if (this._orbitDragging) {
            this._orbitDragging = false;
            if (this.renderer?.domElement) {
                this.renderer.domElement.style.cursor = this.controlMode === 'camera' ? 'grab' : 'default';
            }
        }
    }

    onMouseUp(event) {
    }

    onRightClick(event) {
        event.preventDefault();
        if (this.selectedObject) {
            this.deselect();
        }
    }

    // --- POINTER EVENTS ---

    onPointerUpForDeselect(event) {
        if (event.button !== 0) return;

        // In Camera mode a click on an object selects it and moves the user into
        // Scene mode. A drag is navigation, so it never selects anything.
        if (this._pendingClickSelection) {
            const pending = this._pendingClickSelection;
            this._pendingClickSelection = null;
            const moved = Math.hypot(event.clientX - pending.x, event.clientY - pending.y);
            if (moved <= 5 && pending.root?.parent) {
                this.selectObject(pending.root);
                this.setControlMode('scene');
            }
            return;
        }

        if (this.gizmoDragJustEnded || this.isDraggingGizmo || this.transformControl?.isHovered) return;
        // Don't clear a selection at the end of an orbit/pan gesture.
        if (this._orbitDragging) return;
        if (this._pressPos && Math.hypot(event.clientX - this._pressPos.x, event.clientY - this._pressPos.y) > 5) return;
        if (!this.selectedObject) return;

        const picked = this.pickSelectableRoot(event);
        if (!picked) this.deselect();
    }

    onPointerDown(event) {
        // Let editor gizmos handle their own drag.
        if (this.keyframeControls?.axis || this.poseControls?.axis) {
            this.suppressOrbitForClick();
            return;
        }

        if (event.button !== 0) return;

        if (this.poseEditState) {
            const bone = this.pickPoseBone(event);
            if (bone) {
                this.suppressOrbitForClick();
                this.selectPoseBone(bone.name);
            }
            return;
        }

        // Remember where the press started; the cursor only changes to "grabbing" once a real
        // drag starts (see onPointerMove) and is reset on pointerup/cancel/leave.
        this._pressPos = { x: event.clientX, y: event.clientY };

        // Calculate mouse position
        const rect = this.renderer.domElement.getBoundingClientRect();
        this.mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
        this.mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
        this.raycaster.setFromCamera(this.mouse, this.camera);

        // Check if pointer is over transform controls gizmo
        // Only check if an object is selected AND gizmo is visible AND attached
        let isOverGizmo = false;
        if (this.transformControl &&
            this.transformControl.object &&
            this.transformControl.visible &&
            this.transformControl.parent === this.scene) {

            // Raycast to check if we're over the transform gizmo
            const transformHelpers = [];
            this.transformControl.traverse((child) => {
                if (child.isLineSegments || child.isMesh) {
                    transformHelpers.push(child);
                }
            });

            if (transformHelpers.length > 0) {
                const helperIntersects = this.raycaster.intersectObjects(transformHelpers, true);
                isOverGizmo = helperIntersects.length > 0;
            }

            if (isOverGizmo) {
                // Let TransformControls handle gizmo interaction without orbiting.
                this.suppressOrbitForClick();
                return;
            }
        }

        // Blender-style select-through: Cmd+Click on macOS, Ctrl+Click on Windows.
        const through = event.metaKey || event.ctrlKey;
        const target = this.pickSelectableRoot(event, { through });

        // Camera mode is for navigating. A click still tells us which object the
        // user wants, but we only select on pointerup so drag-to-look is unaffected.
        if (this.controlMode === 'camera') {
            this._pendingClickSelection = target
                ? { root: target, x: event.clientX, y: event.clientY }
                : null;
            return;
        }

        if (target) {
            this.suppressOrbitForClick();
            if (target !== this.selectedObject) this.selectObject(target);
        } else {
            // Clicking empty space clears the selection immediately, so the
            // next click can select a different object without fighting the
            // previous transform gizmo.
            this.deselect();
        }
    }

    focusObject(obj) {
        if (!obj || !this.camera) return;
        obj.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(obj);
        if (box.isEmpty()) return;

        const center = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3());
        const radius = Math.max(size.length() * 0.5, 0.5);
        const direction = new THREE.Vector3(1, 0.75, 1).normalize();

        if (this.camera.isPerspectiveCamera) {
            const fov = THREE.MathUtils.degToRad(this.camera.fov || 55);
            const distance = (radius / Math.max(0.05, Math.sin(fov * 0.5))) * 1.15;
            this.camera.position.copy(center).addScaledVector(direction, distance);
        } else {
            const distance = radius * 4;
            this.camera.position.copy(center).addScaledVector(direction, distance);
            if (this.camera.isOrthographicCamera) {
                this.camera.zoom = Math.min(8, Math.max(0.2, 10 / Math.max(0.5, radius)));
                this.camera.updateProjectionMatrix();
            }
        }

        this.camera.up.set(0, 1, 0);
        this.camera.lookAt(center);
        this.camera.updateMatrixWorld(true);
        if (this.orbit) {
            this.orbit.target.copy(center);
            this.orbit.update();
        }
    }

    /** True for virtual-camera rigs and the camera keyframe helpers. */
    isCameraEditorObject(obj) {
        let cursor = obj;
        while (cursor && cursor !== this.scene) {
            if (cursor.userData?.rigRef || cursor.userData?.isKeyframeGizmo) return true;
            cursor = cursor.parent;
        }
        return false;
    }

    selectObject(obj) {
        // Cameras are edited from the Camera tab / Shot Designer, never as
        // scene objects. This also covers rigs inside hierarchy folders.
        if (this.isCameraEditorObject(obj)) {
            this.ui?.showNotification?.('Cameras are edited in the Camera tab, not selected in the scene.', 'info');
            return;
        }

        // Always resolve a character mesh/bone up to the character root so the
        // pose controls in the properties panel are available.
        let characterRoot = obj;
        while (characterRoot && characterRoot !== this.scene) {
            if (characterRoot.userData?.type === 'character') break;
            characterRoot = characterRoot.parent;
        }
        if (characterRoot?.userData?.type === 'character') obj = characterRoot;

        // Special Handling: Limb selection should select the Joint (parent)
        if (obj.userData.name && obj.parent.userData.name && obj.parent.userData.name.includes('Joint')) {
            this.selectedObject = obj.parent;
        } else {
            this.selectedObject = obj;
        }

        if (this.transformControl) {
            this.transformControl.attach(this.selectedObject);
            this.transformControl.visible = this.controlMode === 'scene';
            this.transformControl.setSize(APP_DEFAULTS.transform.selectGizmoSize);
        }

        this.ui.resetPanelToDefault();

        // This triggers UI update which now renders layers via LayerManager
        this.ui.updateUI(this.selectedObject);

        // Selecting an object should bring its properties into view.
        this.ui.showRightTab?.('object-properties');

    }

    deselect() {
        this.selectedObject = null;
        if (this.transformControl) {
            this.transformControl.detach();
            this.transformControl.visible = false;
        }
        this.clearSnapGuides();
        if (this.ui) this.ui.updateUI(null);
    }

    setTransformMode(mode) {
        if (mode === 'hand') {
            if (this.orbit) {
                this.orbit.enabled = true;
                this.orbit.enablePan = true;
                this.orbit.screenSpacePanning = true;
                this.orbit.panSpeed = APP_DEFAULTS.transform.handPanSpeed;
                this.orbit.enableDamping = true;
                this.orbit.dampingFactor = APP_DEFAULTS.transform.dampingFactor;
            }
            // Surveying the scene is not the same as switching to Camera mode.
            // Keep the current Camera/Scene mode so objects remain editable.
            if (this.transformControl) {
                this.transformControl.visible = false;
                this.transformControl.detach();
            }
            this.ui.showNotification('Hand Tool: drag to survey the scene', 'info');
        } else {
            this.setControlMode('scene');
            this.transformControl.setMode(mode);

            const modeNames = {
                'translate': 'Translate',
                'rotate': 'Rotate',
                'scale': 'Scale'
            };
            this.ui.showNotification(`${modeNames[mode] || mode} mode activated`, 'info');
        }
    }

    deleteSelected() {
        if (!this.selectedObject) return;
        
        let root = this.selectedObject;
        while (root.parent && root.parent !== this.scene) {
            root = root.parent;
        }

        const deleteCommand = new DeleteObjectCommand(this, root);
        this.historyManager.executeCommand(deleteCommand);
    }

    clearScene() {
        const clearCommand = new ClearSceneCommand(this);
        this.historyManager.executeCommand(clearCommand);
    }

    _clearSceneNow() {
        this.deselect();
        for (const object of [...this.objects]) {
            this.scene.remove(object);
        }
        this.objects.length = 0;
        if (this.layerManager?.folders) {
            this.layerManager.folders.forEach(folder => { folder.objects = []; });
        }
        this.ui.updateUI(null);
    }

    // --- LOOP ---

    onWindowResize() {
        const container = document.getElementById('canvas-container');
        this.renderer.setSize(container.offsetWidth, container.offsetHeight);

        // Let camera manager handle camera aspect ratio updates
        if (this.cameraManager) {
            this.cameraManager.onWindowResize();
        }
    }

    // --- SETTINGS METHODS ---
    setGridVisible(visible) {
        // Find and toggle grid helper
        this.scene.traverse(obj => {
            if (obj.type === 'GridHelper') {
                obj.visible = visible;
            }
        });
    }

    setAxesVisible(visible) {
        this.scene.traverse(obj => {
            if (obj.type === 'AxesHelper') {
                obj.visible = visible;
            }
        });
    }

    setSnapEnabled(enabled) {
        this.snapEnabled = !!enabled;
        this.syncSnapControls();
    }

    /**
     * Continuous editor-camera navigation.
     * WASD pans the camera in the view plane and Q/E orbit around the target.
     */
    setupCameraKeyboardControls() {
        const isTypingTarget = (target) => {
            if (!target) return false;
            const tag = target.tagName;
            return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
        };

        window.addEventListener('keydown', (e) => {
            if (isTypingTarget(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
            if (this.controlMode !== 'camera') return;
            const code = e.code;
            if (!['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE'].includes(code)) return;

            // S is also the Scale shortcut in Scene mode; in Camera mode it
            // belongs to navigation, so stop it from triggering other tools.
            e.preventDefault();
            this.cameraNavKeys.add(code);
        }, { passive: false });

        const release = (e) => this.cameraNavKeys.delete(e.code);
        window.addEventListener('keyup', release);
        window.addEventListener('blur', () => this.cameraNavKeys.clear());
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) this.cameraNavKeys.clear();
        });
    }

    updateKeyboardCamera(delta) {
        if (!this.orbit || !this.camera || this.cameraNavKeys.size === 0) return;

        // A backgrounded tab can hand us a huge delta on its first frame.
        // Clamp it so returning to the tab never teleports the camera.
        const safeDelta = Math.min(Math.max(delta, 0), 0.1);

        // Keyboard navigation is editor navigation, not shot playback.
        if (this.staging?.shotManager?.previewActive) {
            this.staging.shotManager.previewActive = false;
            this.staging.shotManager.clearPreviewBlur?.();
            this.staging.shotManager.clearTransitionOverlay?.();
        }

        const camera = this.camera;
        const target = this.orbit.target;
        const speedSetting = Number(this.cameraSpeedMultiplier || 1);
        const distance = Math.max(2, camera.position.distanceTo(target));
        const moveSpeed = this.cameraNavBaseSpeed * Math.max(0.15, speedSetting) * (distance / 12) * safeDelta;
        const rotateSpeed = this.cameraNavRotateSpeed * Math.max(0.15, speedSetting) * safeDelta;

        const forward = target.clone().sub(camera.position);
        forward.y = 0;
        if (forward.lengthSq() < 0.0001) {
            camera.getWorldDirection(forward);
            forward.y = 0;
        }
        forward.normalize();
        const right = new THREE.Vector3().crossVectors(forward, camera.up).normalize();
        const move = new THREE.Vector3();

        if (this.cameraNavKeys.has('KeyW')) move.add(forward);
        if (this.cameraNavKeys.has('KeyS')) move.sub(forward);
        if (this.cameraNavKeys.has('KeyD')) move.add(right);
        if (this.cameraNavKeys.has('KeyA')) move.sub(right);

        if (move.lengthSq() > 0) {
            move.normalize().multiplyScalar(moveSpeed);
            camera.position.add(move);
            target.add(move);
        }

        const yaw = (this.cameraNavKeys.has('KeyQ') ? 1 : 0) - (this.cameraNavKeys.has('KeyE') ? 1 : 0);
        if (yaw !== 0) {
            const offset = camera.position.clone().sub(target);
            offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw * rotateSpeed);
            camera.position.copy(target).add(offset);
        }

        camera.lookAt(target);
        camera.updateMatrixWorld(true);
        this.orbit.update();
    }

    /** True while snapping is on and the user is not holding Alt. */
    isSnapActive() {
        return !!this.snapEnabled && !this.snapBypass;
    }

    setSnapBypass(active) {
        if (this.snapBypass === active) return;
        this.snapBypass = active;
        document.getElementById('snap-toggle')?.classList.toggle('bypassed', active);
    }

    setSnapGridUnit(unit) {
        const value = parseFloat(unit);
        if (!(value > 0)) return;
        this.snapGridUnit = value;
        try { localStorage.setItem('pixelstaging-snap-unit', String(value)); } catch (e) { /* ignore */ }
        const select = document.getElementById('snap-grid-size');
        if (select && select.value !== String(value)) {
            if (![...select.options].some(o => o.value === String(value))) {
                select.add(new Option(String(value), String(value)));
            }
            select.value = String(value);
        }
    }

    /** Keeps the canvas toggle button and the Settings checkbox in step with snapEnabled. */
    syncSnapControls() {
        document.getElementById('snap-toggle')?.classList.toggle('active', !!this.snapEnabled);
        const checkbox = document.getElementById('setting-snap');
        if (checkbox) checkbox.checked = !!this.snapEnabled;
    }

    setupSnapControls() {
        // Hold Alt to temporarily bypass snapping while dragging.
        window.addEventListener('keydown', (e) => { if (e.key === 'Alt') this.setSnapBypass(true); });
        window.addEventListener('keyup', (e) => {
            if (e.key === 'Alt') {
                // Stops browsers focusing the menu bar when Alt is released.
                if (this.snapBypass) e.preventDefault();
                this.setSnapBypass(false);
            }
        });
        window.addEventListener('blur', () => this.setSnapBypass(false));

        const toggle = document.getElementById('snap-toggle');
        if (toggle) {
            toggle.addEventListener('click', () => {
                this.setSnapEnabled(!this.snapEnabled);
                // Persist into the saved settings blob so it survives a reload.
                try {
                    const raw = localStorage.getItem('pixel3d-settings');
                    if (raw) {
                        const saved = JSON.parse(raw);
                        saved.snap = this.snapEnabled;
                        localStorage.setItem('pixel3d-settings', JSON.stringify(saved));
                    }
                } catch (e) { /* ignore */ }
                this.ui?.showNotification?.(this.snapEnabled ? 'Snap to grid on (hold Alt to bypass)' : 'Snap to grid off', 'info');
            });
        }
        const select = document.getElementById('snap-grid-size');
        if (select) {
            select.addEventListener('change', () => this.setSnapGridUnit(select.value));
        }
        let savedUnit = null;
        try { savedUnit = localStorage.getItem('pixelstaging-snap-unit'); } catch (e) { /* ignore */ }
        this.setSnapGridUnit(savedUnit || this.snapGridUnit);
        this.syncSnapControls();
    }

    // --- SNAP: GRID ALIGNMENT ---

    /** Round a value to the nearest snap unit. */
    snapToGrid(value) {
        const u = this.snapGridUnit;
        return Math.round(value / u) * u;
    }

    /** Snap object position to the nearest grid cell. Leaves y untouched for floor objects. */
    snapObjectToGrid(obj) {
        const base = obj.position.clone();
        base.x = this.snapToGrid(base.x);
        base.z = this.snapToGrid(base.z);
        // Only snap Y if the object sits on / above the ground
        if (base.y > 0.5 || obj.userData.type === 'plane') {
            base.y = this.snapToGrid(base.y);
        }
        return base;
    }

    // --- SNAP: OBJECT-TO-OBJECT ALIGNMENT ---

    /**
     * Return the nearest object whose surface we can snap to, or null.
     *
     * Snapping is face-detection based along the three axes.  For each
     * candidate object we compute where the dragged object's bounding-box
     * bottom edge touches the candidate's top face (and similarly for the
     * four side faces).  The closest hit within `snapThreshold` wins.
     */
    findSnapshot(curObj) {
        if (!this.isSnapActive() || this.snapMode === 'off') return null;
        if (!curObj || !curObj.geometry) return null;

        const curBB = new THREE.Box3().setFromObject(curObj);
        const curSize = new THREE.Vector3();
        const curCenter = new THREE.Vector3();
        curBB.getSize(curSize);
        curBB.getCenter(curCenter);

        let best = null;
        let bestDist = this.snapThreshold;

        const candidates = [];
        this.scene.traverse(o => {
            if (o === curObj || o === curObj.parent) return;
            if (!o.geometry || !o.userData) return;
            // Only snap against shapes, lights, and figures.
            const t = o.userData.type;
            if (t !== 'shape' && t !== 'light' && t !== 'figure') return;
            const bb = new THREE.Box3().setFromObject(o);
            // Per-axis distance check – objects must be close in the
            // perpendicular directions before we even consider this hit.
            const c2 = new THREE.Vector3();
            bb.getCenter(c2);
            const dx = Math.abs(curCenter.x - c2.x);
            const dy = Math.abs(curCenter.y - c2.y);
            const dz = Math.abs(curCenter.z - c2.z);
            if (dx < bestDist * 1.5 && dy < bestDist * 1.5 && dz < bestDist * 1.5) {
                candidates.push({ obj: o, bb, center: c2 });
            }
        });

        // Axis pairs we can snap along: targetAxis is which side of the
        // candidate we touch; sweepAxes determine where along that face.
        const faceAxes = [
            { axis: 'y', write: 'y', sweep: ['x', 'z'], normal: 1 }, // top
            { axis: 'y', write: 'y', sweep: ['x', 'z'], normal: -1 }, // bottom
            { axis: 'x', write: 'x', sweep: ['y', 'z'], normal: 1 }, // +x side
            { axis: 'x', write: 'x', sweep: ['y', 'z'], normal: -1 }, // -x side
            { axis: 'z', write: 'z', sweep: ['x', 'y'], normal: 1 }, // +z side
            { axis: 'z', write: 'z', sweep: ['x', 'y'], normal: -1 }, // -z side
        ];

        for (const fa of faceAxes) {
            const oMin = candidates.map(c => c.bb.min[fa.axis]);
            const oMax = candidates.map(c => c.bb.max[fa.axis]);

            const curMin = curBB.min[fa.axis];
            const curMax = curBB.max[fa.axis];

            for (let i = 0; i < candidates.length; i++) {
                const target = candidates[i];
                const tMin = target.bb.min[fa.axis];
                const tMax = target.bb.max[fa.axis];

                // Compute candidate snap position along the normal axis.
                // For a top-face snap (normal=+1) we place the bottom of curObj
                // flush with the top of target.
                let snapVal;
                if (fa.normal === 1) {
                    snapVal = tMax;
                } else {
                    snapVal = tMin - curSize[fa.axis];
                }

                // Distance along the normal axis.
                const distAlong = Math.abs((curMin + curMax) / 2 - (tMin + tMax) / 2);
                if (distAlong > this.snapThreshold) continue;

                // Now check sweep-axes: can we align within edge threshold?
                const [s1, s2] = fa.sweep;
                for (let si = 0; si < 2; si++) {
                    const sa = si === 0 ? s1 : s2;

                    // snap so that cur center matches target center on sweep axis
                    const tCenter = target.center[sa];
                    const curEdge = curBB.min[sa];
                    const curEdgeMax = curBB.max[sa];

                    // candidate snap
                    const snapOnSweep = tCenter - (curCenter[sa] - curBB.min[sa]);

                    // distance
                    const d = Math.abs(curCenter[sa] - tCenter)
                            - (Math.abs(curEdgeMax - curEdge) / 2);

                    if (Math.abs(d) > this.snapEdgeThreshold) continue;

                    // Overall distance squared (for ranking)
                    const dist2 = distAlong * distAlong + (d * d);
                    if (dist2 >= bestDist * bestDist) continue;

                    bestDist = Math.sqrt(dist2);
                    best = {
                        target: target.obj,
                        targetBB: target.bb,
                        snapPosition: new THREE.Vector3(
                            fa.write === 'x' ? snapVal : (si === 0 ? snapOnSweep : curObj.position[si === 0 ? s1 : s2]),
                            fa.write === 'y' ? snapVal : (si === 0 ? curObj.position.y : (sa === 'y' ? snapOnSweep : curObj.position.y)),
                            fa.write === 'z' ? snapVal : (si === 0 ? curObj.position.z : (sa === 'z' ? snapOnSweep : curObj.position.z))
                        ),
                        faceAxis: fa.axis,
                        faceNormal: fa.normal === 1 ? 1 : -1
                    };
                }
            }
        }

        return best;
    }

    // --- SNAP: VISUAL GUIDES ---

    clearSnapGuides() {
        if (this.snapGuideLine) {
            this.scene.remove(this.snapGuideLine);
            this.snapGuideLine.geometry.dispose();
            this.snapGuideLine = null;
        }
        if (this.snapGuideFace) {
            this.scene.remove(this.snapGuideFace);
            this.snapGuideFace.material.dispose();
            this.snapGuideFace = null;
        }
        this.snapTarget = null;
        this.snapFace = null;
    }

    updateSnapGuides(snapResult, selectedObj) {
        this.clearSnapGuides();

        if (!snapResult || !selectedObj) return;

        const srcBB = new THREE.Box3().setFromObject(selectedObj);
        const tgtBB = snapResult.targetBB;
        const targetObj = snapResult.target;

        // Compute closest face alignment on sweep axes
        const selPos = selectedObj.position.clone();
        const tgtPos = targetObj.position.clone();
        const snapPos = snapResult.snapPosition.clone();

        // --- Guide line: from closest face edge of source to target face ---
        // Determine which face of the target we touched and build a
        // thin colored line from the source face edge to the target face.
        const fa = snapResult.faceAxis;
        const fn = snapResult.faceNormal;
        const tCenter = new THREE.Vector3();
        tgtBB.getCenter(tCenter);
        const sMin = srcBB.min[fa];
        const sMax = srcBB.max[fa];

        // Place one end at the innermost edge of the source box
        const srcEdgePos = selPos.clone();
        srcEdgePos[snapResult.faceAxis] = fn === 1 ? sMin : sMax;

        // Place the other end on the nearest edge of the target box
        const tgtEdgePos = tCenter.clone();
        if (fn === 1) {
            tgtEdgePos[fa] = tgtBB.max[fa];
        } else {
            tgtEdgePos[fa] = tgtBB.min[fa];
        }

        // Only use sensible guide line if two-point pair is valid
        if (srcEdgePos.distanceTo(tgtEdgePos) > this.snapThreshold * 3) {
            // skip awkward far-apart guides
            return;
        }

        const lp = new THREE.LineBasicMaterial({
            color: 0x00ff88,
            linewidth: 2,
            transparent: true,
            opacity: 0.9
        });
        const geo = new THREE.BufferGeometry().setFromPoints([
            srcEdgePos, tgtEdgePos
        ]);
        this.snapGuideLine = new THREE.Line(geo, lp);
        this.scene.add(this.snapGuideLine);

        // --- Highlight target object's closest face with a thin translucent patch ---
        const facePatchMat = new THREE.MeshBasicMaterial({
            color: 0x00ff88,
            transparent: true,
            opacity: 0.18,
            depthTest: false,
            side: THREE.DoubleSide,
        });
        const fW = tgtBB.max[(fa + 1) % 3] - tgtBB.min[(fa + 1) % 3];
        const fH = tgtBB.max[(fa + 2) % 3] - tgtBB.min[(fa + 2) % 3];
        const patch = new THREE.Mesh(new THREE.PlaneGeometry(fW, fH), facePatchMat);
        patch.renderOrder = 999;
        patch.position.copy(tCenter);
        patch.position[fa] = fn === 1 ? tgtBB.max[fa] + 0.005 : tgtBB.min[fa] - 0.005;
        // Face outward
        patch.rotation[fa] = fn === 1 ? 0 : Math.PI;
        this.snapGuideFace = patch;
        this.scene.add(patch);
    }

    setCameraSpeed(speed) {
        this.cameraSpeedMultiplier = Number(speed) || 1;
        // Adjust orbit controls speed (only if orbit controls are initialized)
        if (this.orbit) {
            this.orbit.rotateSpeed = speed;
            this.orbit.panSpeed = speed;
            this.orbit.zoomSpeed = speed;
        }
    }

    // --- SCENE SETTINGS METHODS ---
    setBackgroundColor(colorHex) {
        if (!this.scene) return;
        const color = colorHex || '#2a2a4e';
        this.scene.background = new THREE.Color(color);
        this.backgroundState = { type: 'color', color: `#${this.scene.background.getHexString()}` };
    }

    setAmbientLight(enabled, colorHex) {
        const light = this.sceneAmbientLight;
        if (!light) return;
        light.visible = enabled !== false;
        if (colorHex) light.color.set(colorHex);
    }

    setAmbientIntensity(value) {
        if (!this.sceneAmbientLight) return;
        this.sceneAmbientLight.intensity = Math.max(0, value);
        // Keep the light technically active so raising the slider restores it.
        this.sceneAmbientLight.visible = true;
        const checkbox = document.getElementById('scene-ambient-light');
        if (checkbox) checkbox.checked = true;
    }

    setAmbientColor(colorHex) {
        if (this.sceneAmbientLight && colorHex) this.sceneAmbientLight.color.set(colorHex);
    }

    setFog(enabled, colorHex, near, far) {
        if (!this.scene) return;
        if (enabled) {
            const color = colorHex ? new THREE.Color(colorHex) : new THREE.Color(0x2a2a4e);
            this.scene.fog = new THREE.Fog(color, near ?? 30, far ?? 100);
        } else {
            this.scene.fog = null;
        }
        this.fogState = {
            enabled: !!enabled,
            color: colorHex || '#2a2a4e',
            near: near ?? 30,
            far: far ?? 100
        };
    }

    setGradientBackground(topColorHex, bottomColorHex) {
        const canvas = document.createElement('canvas');
        canvas.width = 2;
        canvas.height = 256;
        const ctx = canvas.getContext('2d');

        const topColor = new THREE.Color(topColorHex || '#1a1a2e');
        const bottomColor = new THREE.Color(bottomColorHex || '#0f0f1b');

        const gradient = ctx.createLinearGradient(0, 0, 0, 256);
        gradient.addColorStop(0, `rgb(${Math.round(topColor.r * 255)}, ${Math.round(topColor.g * 255)}, ${Math.round(topColor.b * 255)})`);
        gradient.addColorStop(1, `rgb(${Math.round(bottomColor.r * 255)}, ${Math.round(bottomColor.g * 255)}, ${Math.round(bottomColor.b * 255)})`);

        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, 2, 256);

        const texture = new THREE.CanvasTexture(canvas);
        texture.needsUpdate = true;
        this.scene.background = texture;
        this.backgroundState = {
            type: 'gradient',
            top: topColorHex || '#1a1a2e',
            bottom: bottomColorHex || '#0f0f1b'
        };
    }

    clearGradientBackground() {
        this.scene.background = new THREE.Color(0x2a2a4e);
        this.backgroundState = { type: 'color', color: '#2a2a4e' };
    }

    addDefaultTestObjects() {
        // Default staging scene: floor, two walls, one standing actor centrally
        const floor = this.staging.place('architecture', 'floor', { params: { width: 12, depth: 12 } });
        if (floor) floor.position.set(0, 0, 0);

        const backWall = this.staging.place('architecture', 'wall-straight', { params: { length: 8, height: 5.4 } });
        if (backWall) backWall.position.set(-2, 0, -6);

        const sideWall = this.staging.place('architecture', 'wall-straight', { params: { length: 8, height: 5.4 } });
        if (sideWall) {
            sideWall.position.set(-6, 0, -2);
            sideWall.rotation.y = Math.PI / 2;
        }

        this.staging.place('figure', 'figure-standing');
    }

    animate() {
        requestAnimationFrame(() => this.animate());

        const delta = this.clock.getDelta();
        
        // Update light aim targets + helpers
        this.scene.traverse(obj => {
            if (obj.userData.type === 'light') {
                if (obj.children[0]?.target) this.applyLightAim(obj);
                if (obj.children[1]) obj.children[1].update();
            }
        });

        // Update character animations
        this.characterManager.update(delta);

        // WASD move / QE rotate the editor camera in Camera mode.
        if (this.controlMode === 'camera') this.updateKeyboardCamera(delta);

        // Keep the selection box tight around the selected object while it moves.
        // Objects without renderable geometry (e.g. lights) have no box to show.
        if (this.selectionOutline) {
            if (this.selectedObject && this.selectedObject.parent) {
                this.selectionBounds.setFromObject(this.selectedObject);
                if (this.selectionBounds.isEmpty()) {
                    this.selectionOutline.visible = false;
                } else {
                    this.selectionOutline.setFromObject(this.selectedObject);
                    this.selectionOutline.visible = true;
                }
            } else {
                this.selectionOutline.visible = false;
            }
        }

        // Update orbit controls (only if initialized and enabled)
        if (this.orbit && this.orbit.enabled) {
            this.orbit.update();
        }
        // Staging: shot timeline (playing) > rig view-through > editing camera
        const shotCam = this.staging.shotManager.update(delta);
        const rigCam = shotCam || this.staging.cameras.getRenderCamera();
        const guides = document.getElementById('camera-guides');
        if (guides) guides.classList.toggle('hidden', !(this.cameraGuidesEnabled && this.controlMode === 'camera'));
        this.updateCameraGuideFrame(rigCam ? this.staging.cameras.getRenderViewport(this.renderer.domElement) : null);
        this.axisGizmo?.update(rigCam || this.camera);
        if (rigCam) {
            const vp = this.staging.cameras.getRenderViewport(this.renderer.domElement);
            if (vp) {
                const dpr = this.renderer.getPixelRatio();
                this.renderer.setScissorTest(true);
                this.renderer.setScissor(vp.x * dpr, vp.y * dpr, vp.width * dpr, vp.height * dpr);
                this.renderer.setViewport(vp.x * dpr, vp.y * dpr, vp.width * dpr, vp.height * dpr);
                this.renderer.render(this.scene, rigCam);
                this.renderer.setScissorTest(false);
                this.renderer.setViewport(0, 0, this.renderer.domElement.width, this.renderer.domElement.height);
            } else {
                this.renderer.render(this.scene, rigCam);
            }
        } else {
            this.renderer.render(this.scene, this.camera);
        }

        this.updateCharacterLabels(rigCam || this.camera);
        this.axisPlane?.update();
        this.updateStageShotReadout();
        this.referencePanels?.update();
    }

    initStageToolbar() {
        const stageMenu = document.getElementById('header-stage-menu');
        const stageMenuToggle = document.getElementById('stage-menu-toggle');
        const setStageMenuOpen = (open) => {
            if (!stageMenu || !stageMenuToggle) return;
            stageMenu.classList.toggle('open', open);
            stageMenuToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        };
        stageMenuToggle?.addEventListener('click', (event) => {
            event.stopPropagation();
            setStageMenuOpen(!stageMenu.classList.contains('open'));
        });
        document.addEventListener('click', (event) => {
            if (stageMenu && !stageMenu.contains(event.target)) setStageMenuOpen(false);
        });
        document.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') setStageMenuOpen(false);
        });

        document.querySelectorAll('[data-stage-view]').forEach((button) => {
            button.addEventListener('click', () => {
                // When a tutorial scene is open, the same buttons drive the
                // embedded tutorial stage instead of the staging scene.
                if (this.tutorialExamples?.setStageView(button.dataset.stageView)) {
                    setStageMenuOpen(false);
                    return;
                }
                this.ui?.applySceneView(button.dataset.stageView);
                setStageMenuOpen(false);
            });
        });

        const axisToggle = document.getElementById('stage-show-axis-plane');
        axisToggle?.addEventListener('change', (event) => {
            if (this.tutorialExamples?.setStageOptions({ axis: event.target.checked })) return;
            this.axisPlane?.setVisible(event.target.checked);
        });

        const frustumToggle = document.getElementById('stage-show-frustums');
        frustumToggle?.addEventListener('change', (event) => {
            if (this.tutorialExamples?.setStageOptions({ frustums: event.target.checked })) return;
            this.staging.cameras.setShowFrustums(event.target.checked);
        });

        const labelsToggle = document.getElementById('stage-show-labels');
        const headerLabelsToggle = document.getElementById('toggle-character-labels');
        const syncLabels = (enabled) => {
            this.characterLabelsEnabled = !!enabled;
            if (labelsToggle) labelsToggle.checked = this.characterLabelsEnabled;
            if (headerLabelsToggle) headerLabelsToggle.checked = this.characterLabelsEnabled;
            if (!this.characterLabelsEnabled) this.clearCharacterLabels();
            // The single Labels toggle also covers the embedded tutorial scene.
            this.tutorialExamples?.setStageOptions({ labels: enabled });
        };
        if (labelsToggle) {
            labelsToggle.checked = this.characterLabelsEnabled;
            labelsToggle.addEventListener('change', (event) => syncLabels(event.target.checked));
        }
        headerLabelsToggle?.addEventListener('change', (event) => syncLabels(event.target.checked));

        document.getElementById('stage-prev-shot')?.addEventListener('click', () => {
            this.selectAdjacentShot(-1);
            setStageMenuOpen(false);
        });
        document.getElementById('stage-next-shot')?.addEventListener('click', () => {
            this.selectAdjacentShot(1);
            setStageMenuOpen(false);
        });
        this.updateStageShotReadout();
    }

    selectAdjacentShot(delta) {
        const shot = this.staging.shotManager.selectShotByOffset(delta);
        if (!shot) return;
        this.updateStageShotReadout();
        this.ui?.showNotification?.(`Shot ${this.staging.shotManager.selectedShotIndex + 1}: ${shot.name}`, 'info');
    }

    updateStageShotReadout() {
        const el = document.getElementById('stage-shot-readout');
        if (!el) return;
        const sm = this.staging?.shotManager;
        const count = sm?.shots?.length || 0;
        const current = count ? Math.min(sm.selectedShotIndex + 1, count) : 0;
        const text = `Shot ${current} / ${count}`;
        if (el.textContent !== text) el.textContent = text;
    }

    initCharacterLabels() {
        const toggle = document.getElementById('toggle-character-labels');
        if (!toggle) return;
        toggle.checked = this.characterLabelsEnabled;
        toggle.addEventListener('change', (event) => {
            this.characterLabelsEnabled = event.target.checked;
            if (!this.characterLabelsEnabled) this.clearCharacterLabels();
        });
    }

    clearCharacterLabels() {
        this._labelElements.forEach((el) => el.remove());
        this._labelElements.clear();
    }

    updateCharacterLabels(activeCamera) {
        const layer = document.getElementById('staging-label-layer');
        if (!layer || !activeCamera) return;

        if (!this.characterLabelsEnabled) {
            layer.style.display = 'none';
            return;
        }
        layer.style.display = 'block';

        const rect = this.renderer.domElement.getBoundingClientRect();
        const seen = new Set();
        const world = new THREE.Vector3();

        this.scene.traverse((object) => {
            if (!object.userData) return;
            const staging = object.userData.staging;
            const isStagingFigure = object.userData.type === 'staging' && staging && staging.kind === 'figure';
            const isCharacter = object.userData.type === 'character';
            if (!isStagingFigure && !isCharacter) return;

            const label = object.userData.name || object.name || (isCharacter ? 'Character' : 'Figure');
            object.getWorldPosition(world);
            world.y += isCharacter ? 2.05 : 1.95;

            const projected = world.clone().project(activeCamera);
            if (projected.z < -1 || projected.z > 1) return;

            const x = (projected.x * 0.5 + 0.5) * rect.width;
            const y = (-projected.y * 0.5 + 0.5) * rect.height;
            if (x < -80 || x > rect.width + 80 || y < -40 || y > rect.height + 40) return;

            const key = object.uuid;
            seen.add(key);
            let el = this._labelElements.get(key);
            if (!el) {
                el = document.createElement('div');
                el.className = 'staging-label';
                layer.appendChild(el);
                this._labelElements.set(key, el);
            }
            if (el.textContent !== label) el.textContent = label;
            el.style.display = 'block';
            el.style.transform = `translate(-50%, -100%) translate(${x}px, ${y}px)`;
        });

        this._labelElements.forEach((el, key) => {
            if (!seen.has(key)) el.style.display = 'none';
        });
    }
}

// Bootstrap
window.onload = () => {
    window.app = new StageApp();
};
