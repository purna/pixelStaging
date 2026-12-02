const EXAMPLES = [
    {
        id: 'pulp_fiction_diner',
        title: 'Pulp Fiction — Diner Opening',
        subtitle: 'Shot-reverse-shot, eyelines and the 180° axis.',
        tags: ['Axis', 'OTS', '2.39:1']
    },
    {
        id: 'godfather_restaurant',
        title: 'The Godfather — Louis’ Restaurant',
        subtitle: 'Slow dolly push-in and escalating tension.',
        tags: ['Dolly', 'Lens', 'Tension']
    },
    {
        id: 'reservoir_dogs_table',
        title: 'Reservoir Dogs — Table Debate',
        subtitle: 'A continuous 360° orbital camera around six men.',
        tags: ['Orbit', 'Ensemble', '360°']
    },
    {
        id: 'citizen_kane_boarding',
        title: 'Citizen Kane — Boarding House',
        subtitle: 'Deep-focus Z-axis staging across three planes.',
        tags: ['Deep Focus', 'Z-Axis', '1.37:1']
    },
    {
        id: 'jurassic_park_trex',
        title: 'Jurassic Park — T-Rex Paddock',
        subtitle: 'Scale, sightlines and spatial geography.',
        tags: ['Scale', 'Low Angle', 'Night']
    },
    {
        id: 'twelve_angry_men_jury',
        title: '12 Angry Men — Jury Room',
        subtitle: 'The lens plot: widening from wide to telephoto.',
        tags: ['Lens Plot', 'Telephoto', '1.66:1']
    },
    {
        id: 'vertigo_bell_tower',
        title: 'Vertigo — Mission Bell Tower',
        subtitle: 'Contra-zoom / dolly-zoom in a stairwell.',
        tags: ['Dolly Zoom', 'Vertigo', 'Stairwell']
    },
    {
        id: 'shining_gold_room',
        title: 'The Shining — Gold Room',
        subtitle: 'One-point symmetry and an axis flip.',
        tags: ['Symmetry', 'Axis Flip', 'Wide']
    },
    {
        id: 'goodfellas_copacabana',
        title: 'Goodfellas — Copacabana',
        subtitle: 'A continuous Steadicam glide through the club.',
        tags: ['Steadicam', 'Tracking', 'Continuous']
    },
    {
        id: 'parasite_living_room',
        title: 'Parasite — Park House',
        subtitle: 'Vertical class blocking in a modern living room.',
        tags: ['Blocking', 'Vertical', 'Wide']
    }
];

export class TutorialExamples {
    constructor(app) {
        this.app = app;
        this.host = document.getElementById('tutorial-canvas-host');
        this.iframe = document.getElementById('tutorial-studio-iframe');
        this.backBtn = document.getElementById('tutorial-canvas-back');
        this.titleEl = document.getElementById('tutorial-canvas-title');
        this.list = document.getElementById('tutorial-examples-list');
        this.activeId = null;
        this._onKeyDown = this._onKeyDown.bind(this);
        this._onMessage = this._onMessage.bind(this);
        this.init();
    }

    init() {
        this.renderList();
        if (this.backBtn) this.backBtn.addEventListener('click', () => this.close());
        window.addEventListener('keydown', this._onKeyDown);
        window.addEventListener('message', this._onMessage);
    }

    renderList() {
        if (!this.list) return;
        this.list.innerHTML = EXAMPLES.map((example, index) => `
            <button type="button" class="tutorial-example-card" data-example-id="${example.id}">
                <span class="tutorial-example-index">${String(index + 1).padStart(2, '0')}</span>
                <span class="tutorial-example-copy">
                    <span class="tutorial-example-title">${example.title}</span>
                    <span class="tutorial-example-sub">${example.subtitle}</span>
                    <span class="tutorial-example-tags">
                        ${example.tags.map((tag) => `<span class="tutorial-example-tag">${tag}</span>`).join('')}
                    </span>
                </span>
            </button>
        `).join('');

        this.list.querySelectorAll('[data-example-id]').forEach((button) => {
            button.addEventListener('click', () => this.open(button.dataset.exampleId));
        });
    }

    urlFor(id, tab = 'ref') {
        // Bust the embedded tutorial page cache so fixes load immediately.
        return `Examples/examples.html?scene=${encodeURIComponent(id)}&tab=${tab}&embed=director&v=${Date.now()}`;
    }

    open(id) {
        const example = EXAMPLES.find((entry) => entry.id === id);
        if (!example || !this.host || !this.iframe) return;

        this.activeId = id;
        const url = this.urlFor(id, 'ref');
        this.iframe.src = url;
        if (this.titleEl) this.titleEl.textContent = example.title;

        // The A-Cam lives permanently above the right-panel tabs.
        this.app.referencePanels?.setMonitorTab('acam');
        const iframe = this.iframe;
        this.app.referencePanels?.enterTutorialMode(example.title, {
            renderLens: () => {
                try { iframe.contentWindow?.__pixelStagingTutorial?.renderLens?.(); } catch (error) { /* frame not ready */ }
            },
            getLensCanvas: () => {
                try { return iframe.contentWindow?.__pixelStagingTutorial?.getLensCanvas?.() || null; } catch (error) { return null; }
            },
            setThirds: (checked) => this._callTutorial('setThirds', checked),
            setSafe: (checked) => this._callTutorial('setSafe', checked),
            setMask: (mask) => this._callTutorial('setMask', mask),
            toggleCameraEdit: () => this._callTutorial('toggleCameraEdit')
        });

        this.host.classList.add('open');
        this.host.setAttribute('aria-hidden', 'false');
    }

    close() {
        if (!this.host) return;
        this.host.classList.remove('open');
        this.host.setAttribute('aria-hidden', 'true');
        this.activeId = null;
        // Stop any playing video/audio inside the tutorial frame.
        if (this.iframe) this.iframe.src = 'about:blank';
        this.app.referencePanels?.exitTutorialMode();
        this.app.ui?.clearTutorialShotProperties?.();
        if (this.titleEl) this.titleEl.textContent = "Tutorial Director's Stage";
    }

    _callTutorial(method, ...args) {
        // Commands travel by postMessage so they also work when the app is
        // opened from file:// and direct iframe access is blocked.
        try {
            this.iframe?.contentWindow?.postMessage({
                type: 'pixelstaging:tutorial-command',
                method,
                args
            }, '*');
            return true;
        } catch (error) {
            return null;
        }
    }

    setShotName(name) { this._callTutorial('setCutName', name); }
    setShotCamera(cameraId) { this._callTutorial('setCutCamera', cameraId); }
    setShotMovement(movement) { this._callTutorial('setCutMovement', movement); }
    setShotDuration(seconds) { this._callTutorial('setCutDuration', seconds); }
    setShotLens(lensMm) { this._callTutorial('setCutLens', lensMm); }
    setShotScene(sceneId) { this._callTutorial('setScene', sceneId); }
    setShotFilmType(aspect) { this._callTutorial('setFilmType', aspect); }
    selectTutorialCut(index) { this._callTutorial('selectCut', index); }
    selectTutorialActor(actorId) { this._callTutorial('selectActor', actorId); }
    selectTutorialCamera(cameraId) { this._callTutorial('selectCamera', cameraId); }
    editTutorialCamera() { this._callTutorial('toggleCameraEdit'); }

    /* Drive the embedded stage from the app's single Stage menu, so students
       never see duplicated stage controls (one toolbar, both scenes). */
    setStageView(view) {
        if (!this.activeId) return false;
        this._callTutorial('setOrbit', view);
        return true;
    }

    setStageOptions(options) {
        if (!this.activeId) return false;
        this._callTutorial('setStageOptions', options);
        return true;
    }
    saveTutorialExample() { this._callTutorial('saveSceneJson'); }
    saveAllTutorialExamples() { this._callTutorial('saveAllScenesJson'); }
    exportTutorialJson() { this._callTutorial('exportJson'); }
    importTutorialJson() { this._callTutorial('importJson'); }

    _onMessage(event) {
        if (!this.iframe || event.source !== this.iframe.contentWindow) return;
        const data = event.data;
        if (!data) return;
        if (data.type === 'pixelstaging:tutorial-frame') {
            this.app.referencePanels?.showTutorialFrame?.(data.payload);
            return;
        }
        if (data.type !== 'pixelstaging:tutorial-state') return;
        if (this.activeId && data.payload?.sceneId && data.payload.sceneId !== this.activeId) return;
        this.app.referencePanels?.showTutorialState(data.payload);
        this.app.ui?.showTutorialShotProperties?.(data.payload);
    }

    _onKeyDown(event) {
        if (event.key === 'Escape' && this.host && this.host.classList.contains('open')) {
            this.close();
        }
    }
}
