import * as THREE from 'three'

// The baked Overworld is in block coordinates. The top of the path lies at
// y = -0.5, flush with the lowest row of the moving mechanism.
export function setOverworld(scene, terrain, camera, controls, sun, fill) {
  terrain.traverse((node) => {
    if (node.isMesh && node.material.map) {
      node.receiveShadow = true
      node.material.map.anisotropy = 4
    }
  })
  scene.add(terrain)
  scene.fog = new THREE.Fog(0xD9A595, 17, 93)
  controls.target.set(0, 3, 3)
  camera.position.set(12.6, 4.9, 10.6)
  controls.maxDistance = 17
  controls.maxPolarAngle = Math.PI / 2
  controls.minPolarAngle = 0.12
  sun.color.set(0xFFCB91)
  sun.position.set(-9, 9, -10)
  sun.intensity = 2.9
  sun.shadow.normalBias = 0.025
  sun.target.position.set(0, 2, 3)
  scene.add(sun.target)
  fill.position.set(7, 7, 3)
  fill.intensity = 1.35

  // Keep the sun fixed in world space while the camera orbits the door.
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { haze: { value: scene.fog.color.clone().convertLinearToSRGB() } },
    vertexShader: `
      varying vec3 dir;
      void main() {
        dir = position;
        gl_Position = (projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0)).xyww;
      }`,
    fragmentShader: `
      uniform vec3 haze;
      varying vec3 dir;
      void main() {
        vec3 d = normalize(dir);
        vec3 sun = normalize(vec3(-0.56, 0.07, -0.83));
        float dist = distance(d, sun);
        vec3 sky = mix(vec3(.90, .56, .445), vec3(.26, .365, .65), smoothstep(.01, .30, d.y));
        sky += vec3(.46, .17, .025) * exp(-dist * 3.5);
        sky += vec3(.25, .22, .19) * exp(-dist * 12.);
        vec2 uv = vec2(dot(d, normalize(cross(sun, vec3(0, 1, 0)))), d.y - sun.y);
        if (dist < .1 && max(abs(uv.x), abs(uv.y)) < .038) sky = vec3(1., 1., .93);
        gl_FragColor = vec4(mix(haze, sky, smoothstep(-.06, .055, d.y)), 1.);
      }`,
  }))
  sky.frustumCulled = false
  sky.renderOrder = -1
  scene.add(sky)
  return sky
}
