// Recorded open/close sequences meet only at their endpoints. Finish the current
// sequence before honoring the latest requested state, preserving block continuity.
export function createDoorPlayback(playback) {
  let open = false
  let requestedOpen = false
  let active = false
  let track = playback.open
  let tick = 0
  let direction = 1

  function begin() {
    if (active || requestedOpen === open)
      return
    track = requestedOpen || !playback.closed ? playback.open : playback.closed
    direction = requestedOpen || playback.closed ? 1 : -1
    tick = direction === 1 ? 0 : track.totalTicks
    active = true
  }

  return {
    get track() { return track },
    get tick() { return tick },
    get frame() {
      // The first snapshot precedes the input edge, even when both are tick 0.
      if (!active && tick === 0)
        return track.frames[0]
      return track.frames.findLast(frame => frame.tick <= tick)
    },
    get moving() { return active },
    request(value) {
      requestedOpen = Boolean(value)
      begin()
    },
    advance(milliseconds) {
      let remaining = milliseconds / 50
      while (active) {
        const distance = direction === 1 ? track.totalTicks - tick : tick
        const step = Math.min(remaining, distance)
        tick += direction * step
        remaining -= step
        if (step < distance)
          break
        open = track === playback.closed ? false : direction === 1
        active = false
        begin()
        if (!remaining)
          break
      }
    },
  }
}
