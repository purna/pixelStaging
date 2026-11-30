import * as THREE from 'three';

/**
 * buildFrustumVisual(color) — colour-coded frustum cone lines for one camera
 * rig, built in the rig's local space (camera looks down -Z).
 * Call update(vFovDeg, aspect, depth) to rebuild for lens/aspect changes.
 */
export function buildFrustumVisual(color) {
    const geometry = new THREE.BufferGeometry();
    const material = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.9 });
    const lines = new THREE.LineSegments(geometry, material);

    // A translucent volume makes the POV cone readable from any angle while
    // the line frame keeps the frustum edges crisp.
    const volumeGeometry = new THREE.BufferGeometry();
    const volumeMaterial = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.09,
        side: THREE.DoubleSide,
        depthWrite: false
    });
    const volume = new THREE.Mesh(volumeGeometry, volumeMaterial);
    volume.renderOrder = 3;

    const group = new THREE.Group();
    group.name = 'frustum';
    group.add(volume, lines);

    function update(vFovDeg, aspect, depth = 2.5) {
        const vHalf = Math.tan(THREE.MathUtils.degToRad(vFovDeg) / 2) * depth;
        const hHalf = vHalf * aspect;
        const corners = [
            [-hHalf, -vHalf, -depth], [hHalf, -vHalf, -depth],
            [hHalf, vHalf, -depth], [-hHalf, vHalf, -depth]
        ];
        const verts = [];
        const volumeVerts = [];
        corners.forEach((p, i) => {
            const n = corners[(i + 1) % 4];
            verts.push(0, 0, 0, ...p);   // edge from camera origin
            verts.push(...p, ...n);      // edge along the far rect
            volumeVerts.push(0, 0, 0, ...p, ...n);
        });
        geometry.setFromPoints(verts.map(v => new THREE.Vector3(v[0], v[1], v[2])));
        volumeGeometry.setAttribute('position', new THREE.Float32BufferAttribute(volumeVerts, 3));
        volumeGeometry.computeVertexNormals();
    }

    function setVisible(v) { group.visible = v; }
    function setColor(hex) {
        material.color.setHex(hex);
        volumeMaterial.color.setHex(hex);
    }

    return { group, update, setVisible, setColor };
}
