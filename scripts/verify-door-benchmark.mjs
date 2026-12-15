import fs from 'node:fs/promises'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'

const dataset = new URL('../public/door-benchmark-100/', import.meta.url)
const output = new URL('../output/door-benchmark-rerun/', import.meta.url)
if (!isMainThread) {
  const { initSync, RedstoneSim } = await import('../src/js/world/redstone-sim/pkg/redstone_wasm.js')
  const { simulatorFromWasm, runSwitchToRest } = await import('../src/js/world/redstone-sim/switch-animation.js')
  const { recordSwitchReplay } = await import('../src/js/world/redstone-sim/switch-recorder.js')
  initSync({
    module: await fs.readFile(new URL('../src/js/world/redstone-sim/pkg/redstone_wasm_bg.wasm', import.meta.url)),
  })
  const c = workerData
  const bytes = await fs.readFile(new URL(c.file, dataset))
  const results = []
  for (const entry of c.testedInputs) {
    const input = entry.input
    let native
    try {
      native = new RedstoneSim(bytes, c.format, false)
      const sim = simulatorFromWasm(native)
      const recording = recordSwitchReplay(sim, { position: input })
      const initial = native.fingerprint()
      const auxiliary = native.auxiliary_fingerprint()
      const mechanism = () =>
        JSON.stringify(
          JSON.parse(native.blocks())
            .map(([x, y, z, state]) => [
              x,
              y,
              z,
              input.type === 'note_block' && x === input.x && y === input.y && z === input.z
                ? state.replace(/([[,])note=\d+(?=[,\]])/, '$1note=0')
                : state,
            ])
            .sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]),
        )
      const originalMechanism = mechanism()
      const count = input.type === 'note_block' ? 50 : 20
      let passed = true
      for (let operation = 1; operation <= count; operation++) {
        passed = runSwitchToRest(sim, input, input.type, () => {}) && passed
        if (recording.control.mode === 'pulse' || operation % 2 === 0) {
          passed
            = (input.type === 'note_block'
              ? mechanism() === originalMechanism && native.auxiliary_fingerprint() === auxiliary
              : native.fingerprint() === initial) && passed
        }
      }
      passed = native.fingerprint() === initial && passed
      results.push({
        input,
        recorded: true,
        operations: count,
        passed,
        mode: recording.control.mode,
        fullDoorwayVerified: false,
      })
      if (passed)
        break
    }
    catch (error) {
      results.push({ input, recorded: false, code: error.code || 'simulation_error', message: error.message })
    }
    finally {
      native?.free()
    }
  }
  parentPort.postMessage({
    id: c.id,
    source: c.source,
    previousVerdict: c.verdict,
    results,
    fullDoorwayVerified: false,
  })
}
else {
  const selected = process.argv.slice(2)
  const cases = JSON.parse(await fs.readFile(new URL('results.json', dataset))).filter(
    c => !selected.length || selected.includes(c.id),
  )
  await fs.mkdir(output, { recursive: true })
  const results = []
  // A wall-clock limit bounds unknown internal inputs without calling a timeout a functional failure.
  for (const c of cases) {
    const result = await new Promise((resolve) => {
      const worker = new Worker(new URL(import.meta.url), { workerData: c })
      const timeout = setTimeout(() => {
        void worker.terminate()
        resolve({ id: c.id, status: 'timeout', functionalVerdict: 'unconfirmed', timeoutSeconds: 60 })
      }, 60000)
      worker.once('message', (value) => {
        clearTimeout(timeout)
        void worker.terminate()
        resolve(value)
      })
      worker.once('error', (error) => {
        clearTimeout(timeout)
        resolve({ id: c.id, status: 'worker_error', message: error.message })
      })
    })
    results.push(result)
    await fs.writeFile(new URL(`${c.id}.json`, output), `${JSON.stringify(result, null, 2)}\n`)
    console.log(c.id, result.status || (result.results.some(r => r.passed) ? 'cycle_pass' : 'not_confirmed'))
  }
  await fs.writeFile(new URL('summary.json', output), `${JSON.stringify(results, null, 2)}\n`)
  console.log(`Saved ${results.length} results in ${fileURLToPath(output)}`)
}
