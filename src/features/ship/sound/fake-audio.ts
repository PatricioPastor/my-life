import { vi } from "vitest"

/** What a test needs of the Web Audio API: the graph that was built, and what was asked of every parameter. */
export class FakeParam {
  calls: { how: string; value: number; at: number }[] = []
  constructor(public value = 0) {}
  private note(how: string, value: number, at: number) {
    this.calls.push({ how, value, at })
    this.value = value
    return this
  }
  setValueAtTime = (value: number, at: number) => this.note("set", value, at)
  linearRampToValueAtTime = (value: number, at: number) => this.note("ramp", value, at)
  exponentialRampToValueAtTime = (value: number, at: number) => this.note("exponential", value, at)
  setTargetAtTime = (value: number, at: number) => this.note("target", value, at)
  cancelScheduledValues = () => this
}

export class FakeNode {
  gain = new FakeParam(1)
  frequency = new FakeParam(440)
  detune = new FakeParam(0)
  Q = new FakeParam(1)
  threshold = new FakeParam(-24)
  knee = new FakeParam(30)
  ratio = new FakeParam(12)
  attack = new FakeParam(0.003)
  release = new FakeParam(0.25)
  type = ""
  loop = false
  buffer: unknown = null
  onended: (() => void) | null = null
  to: FakeNode[] = []
  start = vi.fn()
  stop = vi.fn()
  disconnect = vi.fn(() => {
    this.to = []
  })
  constructor(public readonly kind: string) {}
  connect(next: FakeNode) {
    this.to.push(next)
    return next
  }
}

export class FakeContext {
  state: "suspended" | "running" | "closed" = "suspended"
  currentTime = 0
  sampleRate = 8000
  destination = new FakeNode("destination")
  nodes: FakeNode[] = []
  resume = vi.fn(async () => {
    this.state = "running"
  })
  suspend = vi.fn(async () => {
    this.state = "suspended"
  })
  close = vi.fn(async () => {
    this.state = "closed"
  })
  private add(kind: string) {
    const node = new FakeNode(kind)
    this.nodes.push(node)
    return node
  }
  createGain = () => this.add("gain")
  createOscillator = () => this.add("oscillator")
  createBiquadFilter = () => this.add("filter")
  createDynamicsCompressor = () => this.add("limiter")
  createBufferSource = () => this.add("noise")
  createBuffer = (_channels: number, length: number) => ({ getChannelData: () => new Float32Array(length) })
}
