import * as THREE from 'three';

/**
 * AxisPlaneGuide — a translucent vertical plane through the two actors who
 * define the scene's 180-degree line. The active selection, when it is an
 * actor, anchors one end of the line so the guide follows the blocking.
 */
export class AxisPlaneGuide {
    constructor(app) {
        this.app = app;
        this.visible = false;

        this.group = new THREE.Group();
        this.group.name = '180 axis plane';
        this.group.visible = false;
        this.group.renderOrder = 4;

        this.planeMaterial = new THREE.MeshBasicMaterial({
            color: 0x38bdf8,
            transparent: true,
            opacity: 0.14,
            side: THREE.DoubleSide,
            depthWrite: false
        });
        this.plane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.planeMaterial);
        this.plane.renderOrder = 4;

        this.edgeMaterial = new THREE.LineDashedMaterial({
            color: 0x38bdf8,
            dashSize: 0.28,
            gapSize: 0.18,
            transparent: true,
            opacity: 0.95
        });
        this.edge = new THREE.LineLoop(new THREE.BufferGeometry(), this.edgeMaterial);
        this.edge.renderOrder = 5;

        this.centerMaterial = new THREE.LineDashedMaterial({
            color: 0x38bdf8,
            dashSize: 0.24,
            gapSize: 0.16,
            transparent: true,
            opacity: 0.95
        });
        this.centerLine = new THREE.Line(new THREE.BufferGeometry(), this.centerMaterial);
        this.centerLine.renderOrder = 6;

        this.group.add(this.plane, this.edge, this.centerLine);
        this.app.scene.add(this.group);

        this._worldA = new THREE.Vector3();
        this._worldB = new THREE.Vector3();
        this._cameraWorld = new THREE.Vector3();
        this.validSide = null;
    }

    setVisible(visible) {
        this.visible = !!visible;
        this.group.visible = this.visible;
        if (this.visible) this.update();
    }

    _isActor(object) {
        if (!object?.userData) return false;
        const staging = object.userData.staging;
        return object.userData.type === 'character'
            || object.userData.type === 'figure'
            || (object.userData.type === 'staging' && staging?.kind === 'figure');
    }

    _getActors() {
        const actors = [];
        for (const object of this.app.objects || []) {
            if (this._isActor(object)) actors.push(object);
        }
        return actors;
    }

    _pickPair() {
        const actors = this._getActors();
        if (!actors.length) return null;

        const selected = this.app.selectedObject;
        let a = this._isActor(selected) ? selected : actors[0];

        a.getWorldPosition(this._worldA);
        let b = null;
        let best = Infinity;
        for (const actor of actors) {
            if (actor === a) continue;
            actor.getWorldPosition(this._worldB);
            const distance = this._worldA.distanceToSquared(this._worldB);
            if (distance < best) {
                best = distance;
                b = actor;
            }
        }

        // With a single actor, use their facing direction as the line of action
        // so the 180-degree plane remains useful while blocking.
        if (!b) return { a, b: null, single: true };
        return { a, b };
    }

    _setAxisColor(crossed) {
        const color = crossed ? 0xf43f5e : 0x38bdf8;
        this.planeMaterial.color.setHex(color);
        this.edgeMaterial.color.setHex(color);
        this.centerMaterial.color.setHex(color);
    }

    _getActiveCameraPosition() {
        const shotManager = this.app.staging?.shotManager;
        const cameras = this.app.staging?.cameras;
        const shot = shotManager?.selectedShot;
        const rig = shot ? cameras?.get(shot.cameraId) : (cameras?.selectedRig || cameras?.defaultRig);
        if (!rig) return null;

        const camera = rig.camera.clone();
        if (shot && shotManager?.applyShotMove) {
            try {
                shotManager.applyShotMove(camera, rig, shot, 0, 0);
            } catch (error) { /* use the rig camera position */ }
        }
        camera.updateMatrixWorld(true);
        return camera.getWorldPosition(this._cameraWorld);
    }

    update() {
        if (!this.visible) return;
        const pair = this._pickPair();
        if (!pair) {
            this.group.visible = false;
            return;
        }

        pair.a.getWorldPosition(this._worldA);
        if (pair.b) {
            pair.b.getWorldPosition(this._worldB);
        } else {
            const yaw = pair.a.rotation?.y || 0;
            this._worldB.set(
                this._worldA.x - Math.sin(yaw) * 3,
                this._worldA.y,
                this._worldA.z - Math.cos(yaw) * 3
            );
        }

        const dx = this._worldB.x - this._worldA.x;
        const dz = this._worldB.z - this._worldA.z;
        const actorDistance = Math.hypot(dx, dz);
        if (actorDistance < 0.05) {
            this.group.visible = false;
            return;
        }

        let crossed = false;
        if (pair.b) {
            const camera = this._getActiveCameraPosition();
            if (camera) {
                const cx = camera.x - this._worldA.x;
                const cz = camera.z - this._worldA.z;
                const cross = dx * cz - dz * cx;
                if (!this.validSide && Math.abs(cross) > 0.08) this.validSide = Math.sign(cross);
                crossed = !!this.validSide && Math.abs(cross) > 0.08 && Math.sign(cross) !== this.validSide;
            }
        }
        this._setAxisColor(crossed);

        // Match the tutorial axis plane: extend the line past both actors,
        // keep the plane at actor height, and use dashed cyan/rose edges.
        const height = 1.85;
        const length = actorDistance + 4.8;
        this.group.visible = true;
        this.group.position.set(
            (this._worldA.x + this._worldB.x) * 0.5,
            height * 0.5,
            (this._worldA.z + this._worldB.z) * 0.5
        );
        this.group.rotation.set(0, Math.atan2(-dz, dx), 0);

        this.plane.scale.set(length, height, 1);

        const halfLength = length * 0.5;
        const halfHeight = height * 0.5;
        const edgePoints = [
            new THREE.Vector3(-halfLength, -halfHeight, 0),
            new THREE.Vector3(halfLength, -halfHeight, 0),
            new THREE.Vector3(halfLength, halfHeight, 0),
            new THREE.Vector3(-halfLength, halfHeight, 0)
        ];
        this.edge.geometry.setFromPoints(edgePoints);
        this.edge.computeLineDistances();

        this.centerLine.geometry.setFromPoints([
            new THREE.Vector3(-halfLength, 0, 0),
            new THREE.Vector3(halfLength, 0, 0)
        ]);
        this.centerLine.computeLineDistances();
    }
}
