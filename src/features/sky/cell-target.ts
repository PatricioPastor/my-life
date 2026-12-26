export interface CellTarget {
  /** Give the texture one texel per cell. */
  resize: (cols: number, rows: number) => void
  /** Draw into it from here on. */
  begin: () => void
  /** Make it readable by the next draw, on texture unit 0. */
  bind: () => void
  dispose: () => void
}

/**
 * The small texture the gas is drawn into, one texel per cell. RGBA32UI is always drawable in WebGL2, with no extension;
 * still, null when this driver disagrees, so the caller keeps the single pass.
 */
export function createCellTarget(ctx: WebGL2RenderingContext): CellTarget | null {
  const texture = ctx.createTexture()
  const framebuffer = ctx.createFramebuffer()
  let width = 0
  let height = 0

  const resize = (cols: number, rows: number) => {
    if (cols === width && rows === height) return
    width = cols
    height = rows
    ctx.bindTexture(ctx.TEXTURE_2D, texture)
    ctx.texImage2D(ctx.TEXTURE_2D, 0, ctx.RGBA32UI, cols, rows, 0, ctx.RGBA_INTEGER, ctx.UNSIGNED_INT, null)
  }
  const dispose = () => {
    ctx.deleteFramebuffer(framebuffer)
    ctx.deleteTexture(texture)
  }

  resize(1, 1)
  ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MIN_FILTER, ctx.NEAREST)
  ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MAG_FILTER, ctx.NEAREST)
  ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_S, ctx.CLAMP_TO_EDGE)
  ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_T, ctx.CLAMP_TO_EDGE)
  ctx.bindFramebuffer(ctx.FRAMEBUFFER, framebuffer)
  ctx.framebufferTexture2D(ctx.FRAMEBUFFER, ctx.COLOR_ATTACHMENT0, ctx.TEXTURE_2D, texture, 0)
  const complete = ctx.checkFramebufferStatus(ctx.FRAMEBUFFER) === ctx.FRAMEBUFFER_COMPLETE
  ctx.bindFramebuffer(ctx.FRAMEBUFFER, null)
  if (!complete) {
    dispose()
    return null
  }

  return {
    resize,
    begin: () => {
      ctx.bindFramebuffer(ctx.FRAMEBUFFER, framebuffer)
      ctx.viewport(0, 0, width, height)
    },
    bind: () => {
      ctx.activeTexture(ctx.TEXTURE0)
      ctx.bindTexture(ctx.TEXTURE_2D, texture)
    },
    dispose,
  }
}
