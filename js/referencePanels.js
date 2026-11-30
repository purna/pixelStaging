import * as THREE from 'three';

/**
 * Reference Frame + A-Cam panels for the main staging app.
 * The reference monitor can hold a film still or clip while the A-Cam
 * preview renders the active shot camera from the live Three.js scene.
 */
export class ReferencePanels {
    constructor(app) {
        this.app = app;
        this.stillEl = document.getElementById('reference-still');
        this.videoEl = document.getElementById('reference-video');
        this.emptyEl = document.getElementById('reference-empty');
        this.previewEl = document.getElementById('reference-preview');
        this.metaEl = document.getElementById('reference-meta');
        this.urlInput = document.getElementById('reference-url-input');
        this.imageInput = document.getElementById('reference-image-input');
        this.videoInput = document.getElementById('reference-video-input');

        this.acamCanvas = document.getElementById('acam-preview-canvas');
        this.acamTutorialCanvas = document.getElementById('acam-tutorial-canvas');
        this.acamTutorialFrame = document.getElementById('acam-tutorial-frame');
        this.acamBadge = document.getElementById('acam-badge');
        this.acamMeta = document.getElementById('acam-meta');
        this.tutorialControls = document.getElementById('acam-tutorial-controls');
        this.tutorialThirds = document.getElementById('acam-show-thirds');
        this.tutorialSafe = document.getElementById('acam-show-safe');
        this.tutorialMask = document.getElementById('acam-mask-select');
        this.tutorialEditCamera = document.getElementById('acam-edit-camera');
        this.acamSection = document.getElementById('section-acam');
        this.acamPinBtn = document.getElementById('acam-pin');
        this.monitorTab = 'acam';
        this.monitorTabs = Array.from(document.querySelectorAll('[data-monitor-tab]'));
        this.monitorPanes = Array.from(document.querySelectorAll('.right-monitor-pane'));
        this.acamOriginalParent = this.acamSection?.parentElement || null;
        this.acamOriginalNext = this.acamSection?.nextElementSibling || null;

        this.referenceObjectUrl = null;
        this.tutorialActive = false;
        this.tutorialProvider = null;
        this._tutorialDirectFrame = false;
        this.referenceSection = document.getElementById('section-reference-frame');
        this.referenceHeader = document.getElementById('reference-frame-header');
        this.referenceCollapsed = false;

        try {
            this.referenceCollapsed = localStorage.getItem('pixelstaging-reference-collapsed') === '1';
        } catch (error) { /* storage unavailable */ }
        this.applyReferenceCollapsed();

        try {
            this.acamPinned = localStorage.getItem('pixelstaging-acam-pinned') === '1';
        } catch (error) {
            this.acamPinned = false;
        }
        this.previewRenderer = null;
        this.previewCamera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 500);
        this.lastSize = { width: 0, height: 0 };
        this._lastPreviewAt = 0;

        this.initEvents();
        this.applyACamPinned(this.acamPinned, false);
    }

    initEvents() {
        document.getElementById('reference-upload-image')?.addEventListener('click', () => this.imageInput?.click());
        document.getElementById('reference-upload-video')?.addEventListener('click', () => this.videoInput?.click());

        this.imageInput?.addEventListener('change', (event) => {
            const file = event.target.files?.[0];
            if (file) this.loadFile(file, 'image');
            event.target.value = '';
        });

        this.videoInput?.addEventListener('change', (event) => {
            const file = event.target.files?.[0];
            if (file) this.loadFile(file, 'video');
            event.target.value = '';
        });

        document.getElementById('reference-clear')?.addEventListener('click', () => this.clear());

        const toggleReference = () => this.setReferenceCollapsed(!this.referenceCollapsed);
        this.referenceHeader?.addEventListener('click', toggleReference);
        this.referenceHeader?.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                toggleReference();
            }
        });
        document.getElementById('reference-url-load')?.addEventListener('click', () => this.loadUrl(this.urlInput?.value?.trim() || ''));
        this.urlInput?.addEventListener('keydown', (event) => {
            if (event.key === 'Enter') this.loadUrl(this.urlInput.value.trim());
        });

        if (this.previewEl) {
            this.previewEl.addEventListener('dragover', (event) => {
                event.preventDefault();
                this.previewEl.classList.add('drag-over');
            });
            this.previewEl.addEventListener('dragleave', () => this.previewEl.classList.remove('drag-over'));
            this.previewEl.addEventListener('drop', (event) => {
                event.preventDefault();
                this.previewEl.classList.remove('drag-over');
                const file = event.dataTransfer?.files?.[0];
                if (!file) return;
                this.loadFile(file, file.type.startsWith('video/') ? 'video' : 'image');
            });
        }

        this.tutorialThirds?.addEventListener('change', (event) => {
            this.tutorialProvider?.setThirds?.(event.target.checked);
        });
        this.tutorialSafe?.addEventListener('change', (event) => {
            this.tutorialProvider?.setSafe?.(event.target.checked);
        });
        this.tutorialMask?.addEventListener('change', (event) => {
            this.tutorialProvider?.setMask?.(event.target.value);
        });
        this.tutorialEditCamera?.addEventListener('click', () => {
            this.tutorialProvider?.toggleCameraEdit?.();
        });
        this.acamPinBtn?.addEventListener('click', (event) => {
            event.stopPropagation();
            this.applyACamPinned(!this.acamPinned);
        });
        this.monitorTabs.forEach((button) => {
            button.addEventListener('click', () => this.setMonitorTab(button.dataset.monitorTab));
        });

        window.addEventListener('resize', () => { this.lastSize = { width: 0, height: 0 }; });
    }

    setMonitorTab(tab) {
        this.monitorTab = tab === 'reference' ? 'reference' : 'acam';
        this.monitorTabs.forEach((button) => {
            const active = button.dataset.monitorTab === this.monitorTab;
            button.classList.toggle('active', active);
            button.setAttribute('aria-selected', String(active));
        });
        this.monitorPanes.forEach((pane) => {
            pane.classList.toggle('active', pane.id === `monitor-pane-${this.monitorTab}`);
        });
        this.lastSize = { width: 0, height: 0 };
        requestAnimationFrame(() => {
            if (this.tutorialActive) this.updateTutorialACam(true);
            else this.update();
        });
    }

    applyACamPinned(pinned, persist = true) {
        this.acamPinned = !!pinned;
        const section = this.acamSection;
        const button = this.acamPinBtn;

        if (section) {
            if (this.acamPinned) {
                if (section.parentElement !== document.body) {
                    this.acamOriginalParent = section.parentElement;
                    this.acamOriginalNext = section.nextElementSibling;
                    document.body.appendChild(section);
                }
                section.classList.add('acam-pinned');
                this.lastSize = { width: 0, height: 0 };
                requestAnimationFrame(() => this.update());
            } else {
                section.classList.remove('acam-pinned');
                if (this.acamOriginalParent && section.parentElement !== this.acamOriginalParent) {
                    if (this.acamOriginalNext?.parentElement === this.acamOriginalParent) {
                        this.acamOriginalParent.insertBefore(section, this.acamOriginalNext);
                    } else {
                        this.acamOriginalParent.appendChild(section);
                    }
                }
                this.lastSize = { width: 0, height: 0 };
            }
        }

        if (button) {
            button.classList.toggle('active', this.acamPinned);
            button.setAttribute('aria-pressed', String(this.acamPinned));
            button.title = this.acamPinned ? 'Unpin A-Cam' : 'Pin A-Cam so it stays visible';
        }

        if (persist) {
            try {
                localStorage.setItem('pixelstaging-acam-pinned', this.acamPinned ? '1' : '0');
            } catch (error) { /* storage unavailable */ }
        }
    }

    setReferenceCollapsed(collapsed) {
        this.referenceCollapsed = !!collapsed;
        this.applyReferenceCollapsed();
        try {
            localStorage.setItem('pixelstaging-reference-collapsed', this.referenceCollapsed ? '1' : '0');
        } catch (error) { /* storage unavailable */ }
    }

    applyReferenceCollapsed() {
        if (this.referenceSection) {
            this.referenceSection.classList.toggle('collapsed', this.referenceCollapsed);
        }
        if (this.referenceHeader) {
            this.referenceHeader.setAttribute('aria-expanded', String(!this.referenceCollapsed));
        }
    }

    setMeta(text) {
        if (this.metaEl) this.metaEl.textContent = text;
    }

    showEmpty() {
        if (this.emptyEl) this.emptyEl.style.display = 'block';
        if (this.stillEl) this.stillEl.style.display = 'none';
        if (this.videoEl) {
            this.videoEl.pause();
            this.videoEl.style.display = 'none';
            this.videoEl.removeAttribute('src');
        }
    }

    clear() {
        if (this.referenceObjectUrl) {
            URL.revokeObjectURL(this.referenceObjectUrl);
            this.referenceObjectUrl = null;
        }
        this.showEmpty();
        if (this.stillEl) this.stillEl.removeAttribute('src');
        if (this.urlInput) this.urlInput.value = '';
        this.setMeta('No reference loaded');
    }

    loadFile(file, kind) {
        const url = URL.createObjectURL(file);
        this.loadSource(url, kind, file.name, true);
    }

    loadUrl(url) {
        if (!url) return;
        const isVideo = /\.(mp4|webm|mov|m4v|ogv|ogg)(\?|#|$)/i.test(url);
        this.loadSource(url, isVideo ? 'video' : 'image', url.split('/').pop() || url, false);
    }

    loadSource(url, kind, label, isObjectUrl) {
        this.clear();
        if (isObjectUrl) this.referenceObjectUrl = url;

        if (kind === 'video' && this.videoEl) {
            if (this.emptyEl) this.emptyEl.style.display = 'none';
            if (this.stillEl) this.stillEl.style.display = 'none';
            this.videoEl.src = url;
            this.videoEl.style.display = 'block';
            this.videoEl.play?.().catch(() => {});
        } else if (this.stillEl) {
            if (this.emptyEl) this.emptyEl.style.display = 'none';
            if (this.videoEl) this.videoEl.style.display = 'none';
            this.stillEl.src = url;
            this.stillEl.style.display = 'block';
        }
        this.setMeta(`${kind === 'video' ? 'VIDEO' : 'STILL'} • ${label}`);
    }

    getACamState(width, height) {
        const cameras = this.app.staging?.cameras;
        const shotManager = this.app.staging?.shotManager;
        const active = shotManager?.getActiveShot?.();
        const shot = active?.shot || shotManager?.selectedShot || null;
        let rig = shot ? cameras?.get(shot.cameraId) : null;
        if (!rig) rig = cameras?.selectedRig || cameras?.defaultRig || cameras?.rigs?.[0] || null;
        if (!rig) return null;

        const camera = rig.camera.clone();
        if (shot && shotManager?.applyShotMove) {
            try {
                shotManager.applyShotMove(camera, rig, shot, 0, 0);
            } catch (error) {
                // Keep the rig camera if a partially authored shot cannot preview.
            }
        }
        camera.aspect = width / Math.max(1, height);
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld(true);

        return { camera, rig, shot };
    }

    enterTutorialMode(title = '', provider = null) {
        this.tutorialActive = true;
        this.tutorialProvider = provider;
        this.showEmpty();
        if (this.stillEl) this.stillEl.removeAttribute('src');
        if (this.acamTutorialCanvas) this.acamTutorialCanvas.style.display = 'none';
        if (this.acamTutorialFrame) {
            this.acamTutorialFrame.style.display = 'none';
            this.acamTutorialFrame.removeAttribute('src');
        }
        if (this.acamCanvas) this.acamCanvas.style.display = 'none';
        if (this.tutorialControls) this.tutorialControls.style.display = 'flex';
        this._tutorialDirectFrame = false;
        this.setMeta(title ? `Waiting for ${title} reference…` : 'Waiting for tutorial reference…');
        if (this.acamBadge) this.acamBadge.textContent = 'TUTORIAL';
        if (this.acamMeta) this.acamMeta.textContent = 'Waiting for tutorial A-Cam…';
    }

    exitTutorialMode() {
        this.tutorialActive = false;
        this.tutorialProvider = null;
        this.lastSize = { width: 0, height: 0 };
        this._tutorialDirectFrame = false;
        if (this.acamTutorialCanvas) this.acamTutorialCanvas.style.display = 'none';
        if (this.acamTutorialFrame) {
            this.acamTutorialFrame.style.display = 'none';
            this.acamTutorialFrame.removeAttribute('src');
        }
        if (this.acamCanvas) this.acamCanvas.style.display = 'block';
        if (this.tutorialControls) this.tutorialControls.style.display = 'none';
        this.clear();
    }

    showTutorialState(payload) {
        if (!this.tutorialActive || !payload) return;
        const reference = payload.reference || {};
        if (reference.image) {
            if (this.emptyEl) this.emptyEl.style.display = 'none';
            if (this.videoEl) {
                this.videoEl.pause?.();
                this.videoEl.style.display = 'none';
            }
            if (this.stillEl) {
                this.stillEl.src = reference.image;
                this.stillEl.style.display = 'block';
            }
            const label = reference.sourceLabel || 'REFERENCE';
            this.setMeta(`${label} • ${reference.caption || payload.cutName || 'Tutorial cut'}`);
        } else {
            this.showEmpty();
            this.setMeta(reference.caption || 'No tutorial reference');
        }

        const acam = payload.acam || {};
        if (this.acamBadge) {
            const lens = Math.round(Number(acam.lens) || 0);
            this.acamBadge.textContent = `${acam.label || 'CAM A'}${lens ? ` • ${lens}mm` : ''}`;
        }
        if (this.acamMeta) {
            this.acamMeta.textContent = acam.meta
                ? `${acam.meta} • tutorial A-Cam`
                : 'Tutorial A-Cam';
        }

        const controls = payload.controls;
        if (controls) {
            if (this.tutorialThirds) this.tutorialThirds.checked = !!controls.thirds;
            if (this.tutorialSafe) this.tutorialSafe.checked = !!controls.safe;
            if (this.tutorialMask && controls.mask) this.tutorialMask.value = controls.mask;
            this.tutorialEditCamera?.classList.toggle('active', !!controls.cameraEditMode);
        }
        this.updateTutorialACam(true);
    }

    updateTutorialACam(force = false) {
        if (!this.tutorialActive || !this.acamTutorialCanvas) return;
        const now = performance.now();
        if (!force && now - this._lastPreviewAt < 80) return;
        this._lastPreviewAt = now;

        // The tutorial canvas starts hidden in enterTutorialMode(), so make it
        // visible before measuring it or it will always report a zero rect.
        if (this.acamCanvas) this.acamCanvas.style.display = 'none';
        this.acamTutorialCanvas.style.display = 'block';

        const source = this.tutorialProvider?.getLensCanvas?.();
        if (!source || !source.width || !source.height) {
            this._tutorialDirectFrame = false;
            return;
        }
        this.tutorialProvider?.renderLens?.();

        const rect = this.acamTutorialCanvas.getBoundingClientRect();
        if (rect.width < 8 || rect.height < 8) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const width = Math.max(1, Math.floor(rect.width * dpr));
        const height = Math.max(1, Math.floor(rect.height * dpr));
        if (this.acamTutorialCanvas.width !== width || this.acamTutorialCanvas.height !== height) {
            this.acamTutorialCanvas.width = width;
            this.acamTutorialCanvas.height = height;
        }
        const ctx = this.acamTutorialCanvas.getContext('2d');
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        try {
            // drawImage fully covers the canvas, so only overwrite after the
            // source is ready. A failed copy keeps the previous A-Cam frame.
            ctx.drawImage(source, 0, 0, width, height);
        } catch (error) {
            return;
        }
        this._tutorialDirectFrame = true;
        if (this.acamTutorialFrame) this.acamTutorialFrame.style.display = 'none';
        this.acamTutorialCanvas.style.display = 'block';
    }

    /** Cross-origin iframe fallback: render the posted tutorial lens frame. */
    showTutorialFrame(payload) {
        if (!this.tutorialActive || !this.acamTutorialFrame || !payload?.image) return;
        if (this._tutorialDirectFrame) return;
        this.acamTutorialFrame.src = payload.image;
        this.acamTutorialFrame.style.display = 'block';
        if (this.acamTutorialCanvas) this.acamTutorialCanvas.style.display = 'none';
        if (this.acamCanvas) this.acamCanvas.style.display = 'none';
    }

    update() {
        if (this.tutorialActive) {
            this.updateTutorialACam();
            return;
        }
        const id = this.acamCanvas?.id;
        if (!id || (!this.acamPinned && this.monitorTab !== 'acam')) return;

        // Keep the secondary viewfinder cheap: ~12 fps is plenty for framing.
        const now = performance.now();
        if (now - this._lastPreviewAt < 80) return;
        this._lastPreviewAt = now;

        const rect = this.acamCanvas.getBoundingClientRect();
        if (rect.width < 8 || rect.height < 8) return;

        const width = Math.floor(rect.width);
        const height = Math.floor(rect.height);
        if (!this.previewRenderer) {
            this.previewRenderer = new THREE.WebGLRenderer({
                canvas: this.acamCanvas,
                antialias: true,
                alpha: false,
                powerPreference: 'low-power'
            });
            this.previewRenderer.setClearColor(0x05060a, 1);
        }

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        if (this.lastSize.width !== width || this.lastSize.height !== height) {
            this.previewRenderer.setPixelRatio(dpr);
            this.previewRenderer.setSize(width, height, false);
            this.lastSize = { width, height };
        }

        const state = this.getACamState(width, height);
        if (!state) return;

        const hidden = [];
        const hide = (object) => {
            if (object && object.visible) {
                hidden.push(object);
                object.visible = false;
            }
        };
        hide(this.app.selectionOutline);
        hide(this.app.axisPlane?.group);
        this.app.scene.traverse((object) => {
            if (object.isGridHelper || object.isAxesHelper) hide(object);
            if (object.isCamera) hide(object);
            if (object.userData?.type === 'camera') hide(object);
            if (object.userData?.type === 'staging' && object.userData?.staging?.kind === 'camera') hide(object);
            if (object.userData?.rigRef || object.userData?.rig) hide(object);
            if (object.userData?.isKeyframeGizmo) hide(object);
            if (object.name === '180 axis plane') hide(object);
        });

        try {
            this.previewRenderer.render(this.app.scene, state.camera);
        } finally {
            hidden.forEach((object) => { object.visible = true; });
        }

        if (this.acamBadge) {
            const lens = state.rig.lens?.focalLength ?? 35;
            this.acamBadge.textContent = `${state.rig.name || 'CAM A'} • ${Math.round(lens)}mm`;
        }
        if (this.acamMeta) {
            const shotName = state.shot?.name || state.shot?.label || 'Active camera';
            this.acamMeta.textContent = `${shotName} • live 3D camera preview`;
        }
    }
}
